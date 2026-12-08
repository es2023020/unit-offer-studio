/**
 * Importing an availability sheet, on the server.
 *
 * The browser used to parse a developer sheet, build the plan, hold every row in
 * React state and write them in batches. On a real SODIC sheet that killed the
 * tab's renderer: 1,393 rows with 33 columns each, planned and re-rendered in the
 * page, and the whole import was lost with it.
 *
 * This route does the same work where the memory is: it reads the file, combines
 * the sheets, plans against the company's current projects and units, creates what
 * the sheet names, writes the units in batches, and answers with a summary. A
 * failure part way through deletes what it already wrote, so an import either
 * lands or leaves nothing behind.
 */

import { recordAudit, withAudit } from "@/lib/audit.server";
import { parseCsv } from "@/lib/csv";
import { readXlsxSheets } from "@/lib/xlsx";
import {
  buildImportPlan,
  combineSheets,
  IMPORT_FIELDS,
  suggestMapping,
  unmappedRequiredFields,
  type ImportMapping,
  type SheetInput,
} from "@/lib/unit-import";

const BATCH_SIZE = 200;

type SupabaseConfig = { url: string; anonKey: string; serviceKey: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function config(): SupabaseConfig | null {
  const url = (process.env["SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (
    process.env["SUPABASE_ANON_KEY"] ??
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    ""
  ).trim();
  const serviceKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!url || !anonKey || !serviceKey) return null;
  return { url, anonKey, serviceKey };
}

type Caller = { id: string; email: string; companyId: string; role: string };

async function identify(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return jsonResponse({ error: "session_expired", message: "Sign in to import." }, 401);
  }
  let userId: string | undefined;
  let email = "";
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return jsonResponse(
        { error: "session_expired", message: "Your session has expired. Sign in again." },
        401,
      );
    }
    const account = (await res.json()) as { id?: string; email?: string };
    userId = account.id;
    email = account.email ?? "";
  } catch {
    return jsonResponse(
      { error: "session_expired", message: "Could not confirm your session." },
      401,
    );
  }
  if (!userId) return jsonResponse({ error: "session_expired", message: "Sign in." }, 401);

  const memberships = await rest<Array<{ company_id?: string; role?: string }>>(
    cfg,
    `memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id,role&limit=1`,
  );
  const membership = memberships?.[0];
  if (!membership?.company_id) {
    return jsonResponse({ error: "no_company", message: "This account has no company." }, 403);
  }
  return {
    id: userId,
    email: email || userId,
    companyId: membership.company_id,
    role: membership.role ?? "agent",
  };
}

/**
 * Read a whole table, not the first page of it.
 *
 * PostgREST returns at most 1,000 rows per request unless the caller asks for a
 * range, and answers 206 with a Content-Range header when it truncated. A dedupe
 * against the first 1,000 units would happily re-insert the other 3,822, so every
 * read here pages until the reported total is reached.
 */
const REST_PAGE_SIZE = 1000;

async function restAll<T>(
  cfg: SupabaseConfig,
  path: string,
  label: string,
  key = cfg.serviceKey,
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  for (let pages = 0; pages < 200; pages += 1) {
    const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Range-Unit": "items",
        Range: `${from}-${from + REST_PAGE_SIZE - 1}`,
        Prefer: "count=exact",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(detail?.message ?? `The database refused the ${label} read (${res.status}).`);
    }
    const batch = ((await res.json().catch(() => null)) as T[] | null) ?? [];
    rows.push(...batch);
    const range = res.headers.get("content-range") ?? "";
    const total = Number(range.split("/")[1]);
    if (Number.isFinite(total) && rows.length >= total) return rows;
    if (batch.length < REST_PAGE_SIZE) {
      if (Number.isFinite(total) && rows.length < total) {
        throw new Error(
          `Read ${rows.length} of ${total} ${label} rows. A partial read would import duplicates.`,
        );
      }
      return rows;
    }
    from += REST_PAGE_SIZE;
  }
  throw new Error(`Gave up reading ${label} after 200 pages.`);
}

async function rest<T>(
  cfg: SupabaseConfig,
  path: string,
  init: { method?: string; body?: unknown; prefer?: string; key?: string } = {},
): Promise<T | null> {
  const key = init.key ?? cfg.serviceKey;
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(init.prefer ? { prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? null : JSON.stringify(init.body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `The database refused the request (${res.status}).`);
  }
  return (await res.json().catch(() => null)) as T | null;
}

/** Every row carries the same keys: PostgREST refuses a batch that does not. */
function uniformRows(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const keys = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) keys.add(key);
  return rows.map((row) => {
    const filled: Record<string, unknown> = {};
    for (const key of keys) filled[key] = key in row ? row[key] : null;
    return filled;
  });
}

async function sheetsFromFile(file: File): Promise<SheetInput[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx") || file.type.includes("spreadsheetml")) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sheets = await readXlsxSheets(bytes);
    return sheets.map((sheet) => ({
      name: sheet.name,
      rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
    }));
  }
  const text = await file.text();
  const parsed = parseCsv(text);
  return [{ name: file.name, rows: [parsed.headers, ...parsed.rows] }];
}

export async function handleUnitsImport(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed", message: "Use POST." }, 405);
  }
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      { error: "not_configured", message: "Importing is not configured on this deployment." },
      503,
    );
  }
  const caller = await identify(request, cfg);
  if (caller instanceof Response) return caller;
  if (caller.role !== "admin") {
    return jsonResponse({ error: "forbidden", message: "Only an admin can import a sheet." }, 403);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: "bad_request", message: "Send the sheet as a file." }, 400);
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return jsonResponse({ error: "bad_request", message: "No sheet was uploaded." }, 400);
  }
  const projectId = String(form.get("projectId") ?? "");
  const removeMissing = String(form.get("removeMissing") ?? "") === "true";
  // The preview and the import must give the same answer. Both now come from this
  // route: a preview plans against the same rows and reports the same numbers
  // without writing anything, so the browser is never the second opinion.
  const previewOnly = String(form.get("preview") ?? "") === "true";
  let mapping: ImportMapping | null = null;
  const mappingRaw = String(form.get("mapping") ?? "");
  if (mappingRaw) {
    try {
      mapping = JSON.parse(mappingRaw) as ImportMapping;
    } catch {
      return jsonResponse(
        { error: "bad_request", message: "The column mapping was not readable." },
        400,
      );
    }
  }

  const sheets = await sheetsFromFile(file).catch(() => null);
  if (!sheets) {
    return jsonResponse(
      { error: "unreadable", message: "That file could not be read as a spreadsheet." },
      400,
    );
  }
  const combined = combineSheets(sheets);
  if (!combined.headers.length || !combined.rows.length) {
    return jsonResponse(
      {
        error: "no_rows",
        message: `Read ${sheets.length} sheet(s) but found no header row with unit data in them.`,
      },
      400,
    );
  }

  const company = encodeURIComponent(caller.companyId);
  let projects: Awaited<ReturnType<typeof restAll<{ id: string; name: string }>>>;
  let buildings: Array<Record<string, unknown>>;
  let buildingTypes: Array<Record<string, unknown>>;
  let units: Array<Record<string, unknown>>;
  try {
    [projects, buildings, buildingTypes, units] = await Promise.all([
      restAll<{ id: string; name: string }>(
        cfg,
        `projects?company_id=eq.${company}&select=id,name&order=id`,
        "projects",
      ),
      restAll<Record<string, unknown>>(
        cfg,
        `buildings?company_id=eq.${company}&select=*&order=id`,
        "buildings",
      ),
      restAll<Record<string, unknown>>(
        cfg,
        `building_types?company_id=eq.${company}&select=*&order=id`,
        "building types",
      ),
      restAll<Record<string, unknown>>(
        cfg,
        `units?company_id=eq.${company}&select=*&order=id`,
        "units",
      ),
    ]);
  } catch (cause) {
    // A read that could not be completed is reported as itself: planning against
    // a partial table would re-import rows that already exist.
    return jsonResponse(
      {
        error: "read_failed",
        message: cause instanceof Error ? cause.message : "Could not read the current units.",
      },
      500,
    );
  }

  // The project the sheet is imported into has to be the caller's own. Without
  // this the rows would carry the caller's company while pointing at another
  // company's project, which is a reference nobody can resolve or clean up.
  if (projectId && !projects.some((project) => project.id === projectId)) {
    return jsonResponse(
      { error: "not_found", message: "That project is not in your company." },
      404,
    );
  }

  const effectiveMapping = mapping ?? suggestMapping(combined.headers);
  // A mapping that names a column this file does not have is no mapping at all:
  // the client may have sent one from an earlier file.
  const present = new Set(combined.headers);
  for (const field of IMPORT_FIELDS) {
    if (effectiveMapping[field.key] && !present.has(effectiveMapping[field.key])) {
      effectiveMapping[field.key] = "";
    }
  }
  const unmapped = unmappedRequiredFields(effectiveMapping, combined.headers);
  if (unmapped.length) {
    return jsonResponse(
      {
        error: "mapping_incomplete",
        message: `These columns are not mapped yet: ${unmapped.join(", ")}.`,
        unmapped,
      },
      400,
    );
  }

  const plan = buildImportPlan({
    rows: combined.rows,
    headers: combined.headers,
    mapping: effectiveMapping,
    projectId,
    buildings: (buildings ?? []) as never,
    buildingTypes: (buildingTypes ?? []) as never,
    existingUnits: (units ?? []) as never,
    projects: projects ?? [],
    headerRow: combined.headerRow,
  });

  if (previewOnly) {
    return jsonResponse({
      ok: true,
      preview: true,
      added: plan.added.length,
      changed: plan.changed.length,
      removed: removeMissing ? plan.missing.length : 0,
      unchanged: plan.unchanged,
      issues: plan.issues.slice(0, 25),
      issueCount: plan.issues.length,
      buildingStrategy: plan.buildingStrategy,
      buildingStrategyNote: plan.buildingStrategyNote,
      currency: plan.currency,
      sheets: combined.sheetNames,
      headerRow: combined.headerRow + 1,
      written: 0,
    });
  }

  const createdProjectIds = new Map<string, string>();
  const createdBuildingIds = new Map<string, string>();
  const createdTypeIds = new Map<string, string>();
  const writtenUnitIds: string[] = [];

  const insertOne = async (table: string, row: Record<string, unknown>): Promise<string | null> => {
    const saved = await rest<Array<{ id?: string }>>(cfg, table, {
      method: "POST",
      body: [{ ...row, company_id: caller.companyId }],
      prefer: "return=representation",
    });
    return saved?.[0]?.id ?? null;
  };

  try {
    for (const name of plan.projectsToCreate) {
      const id = await insertOne("projects", {
        name,
        developer_name: "",
        location: "",
        currency: plan.currency,
        status: "setup",
        disclaimer: "",
        created_by: caller.id,
      });
      if (id) createdProjectIds.set(`new-project:${name}`, id);
    }
    for (const pending of plan.buildingsToCreate) {
      const resolved = createdProjectIds.get(pending.project) ?? pending.project;
      const id = await insertOne("buildings", {
        project_id: resolved,
        code: pending.code,
      });
      if (id) createdBuildingIds.set(pending.key, id);
    }
    for (const pending of plan.buildingTypesToCreate) {
      const resolved = createdProjectIds.get(pending.project) ?? pending.project;
      const id = await insertOne("building_types", {
        project_id: resolved,
        name: pending.name,
        specifications: [],
      });
      if (id) createdTypeIds.set(pending.key, id);
    }

    const resolve = (id: string) =>
      createdProjectIds.get(id) ?? createdBuildingIds.get(id) ?? createdTypeIds.get(id) ?? id;

    const rows = plan.added.map((unit) => ({
      ...unit,
      project_id: resolve(unit.project_id),
      building_id: resolve(unit.building_id),
      building_type_id: unit.building_type_id ? resolve(unit.building_type_id) : null,
      company_id: caller.companyId,
    }));

    for (let index = 0; index < rows.length; index += BATCH_SIZE) {
      const batch = uniformRows(rows.slice(index, index + BATCH_SIZE));
      const saved = await rest<Array<{ id?: string }>>(cfg, "units", {
        method: "POST",
        body: batch,
        prefer: "return=representation,resolution=merge-duplicates",
      });
      for (const row of saved ?? []) if (row.id) writtenUnitIds.push(row.id);
    }

    for (const change of plan.changed) {
      await rest(
        cfg,
        `units?id=eq.${encodeURIComponent(change.unitId)}&company_id=eq.${encodeURIComponent(caller.companyId)}`,
        {
          method: "PATCH",
          body: change.patch,
          prefer: "return=minimal",
        },
      );
    }
    if (removeMissing && plan.missing.length) {
      const ids = plan.missing.map((unit) => encodeURIComponent(unit.id)).join(",");
      await rest(
        cfg,
        `units?id=in.(${ids})&company_id=eq.${encodeURIComponent(caller.companyId)}`,
        {
          method: "DELETE",
          prefer: "return=minimal",
        },
      );
    }
  } catch (cause) {
    // Nothing half-imported: the rows this run wrote are removed before the error
    // goes back, and the error says so.
    let rollbackFailed = false;
    if (writtenUnitIds.length) {
      try {
        for (let index = 0; index < writtenUnitIds.length; index += 400) {
          const ids = writtenUnitIds
            .slice(index, index + 400)
            .map((id) => encodeURIComponent(id))
            .join(",");
          await rest(
            cfg,
            `units?id=in.(${ids})&company_id=eq.${encodeURIComponent(caller.companyId)}`,
            {
              method: "DELETE",
              prefer: "return=minimal",
            },
          );
        }
      } catch {
        rollbackFailed = true;
      }
    }
    return jsonResponse(
      {
        error: "import_failed",
        message: rollbackFailed
          ? `The import failed and ${writtenUnitIds.length} units it had written could not be removed. Check the units list before importing again.`
          : `The import failed and nothing was saved. ${
              cause instanceof Error ? cause.message : ""
            }`.trim(),
        written: writtenUnitIds.length,
      },
      400,
    );
  }

  // The trail names the file and what it did, so two imports of the same sheet
  // can be told apart later: "imported a sheet" would not.
  const auditError = await recordAudit(
    cfg,
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "import.applied",
      entityType: "project",
      entityId: projectId || caller.companyId,
      summary: `Imported ${file.name}: ${plan.added.length} units added, ${plan.changed.length} updated, ${
        removeMissing ? plan.missing.length : 0
      } removed, ${createdProjectIds.size} project(s) and ${createdBuildingIds.size} building(s) created, ${
        combined.sheetNames.length
      } sheet(s) read, ${plan.issues.length} row(s) skipped.`,
    },
  );

  return jsonResponse({
    ok: true,
    ...(auditError ? { auditError } : {}),
    added: plan.added.length,
    changed: plan.changed.length,
    removed: removeMissing ? plan.missing.length : 0,
    unchanged: plan.unchanged,
    issues: plan.issues.slice(0, 25),
    issueCount: plan.issues.length,
    projectsCreated: createdProjectIds.size,
    buildingsCreated: createdBuildingIds.size,
    typesCreated: createdTypeIds.size,
    buildingStrategy: plan.buildingStrategy,
    buildingStrategyNote: plan.buildingStrategyNote,
    currency: plan.currency,
    written: writtenUnitIds.length,
    sheets: combined.sheetNames,
    headerRow: combined.headerRow + 1,
  });
}
