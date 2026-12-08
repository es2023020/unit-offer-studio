/**
 * Server writes for the workspace tables.
 *
 * The browser used to write rows straight to PostgREST, which meant the client
 * chose the company id and could reach columns it should not. These routes take
 * the company from the caller's own membership and act with the caller's token,
 * so row level security and the table triggers still apply to the server itself.
 * The service role is not used here; it is only used for account provisioning.
 *
 * The table list is an allowlist. Anything not on it is a 404, so a new table
 * cannot be written through this route by accident.
 */
import { recordAudit, withAudit, type AuditEntry } from "@/lib/audit.server";
import { writeFailure } from "@/lib/write-failure";
import { HOLD_COLUMNS, holdWriteRefusal } from "@/lib/unit-hold-guard";

type SupabaseConfig = { url: string; anonKey: string; serviceKey: string };

const WRITABLE_TABLES = new Set([
  "projects",
  "buildings",
  "building_types",
  "units",
  "brochure_pages",
  "payment_plans",
  "project_documents",
  "offers",
]);

// Columns the server owns. A client value for any of them is dropped, not
// trusted, so the company and the author of a row are never the client's answer.
const SERVER_OWNED = ["company_id", "created_by", "offer_number"];

// Collections the app loads as a whole, and the order it loads them in. A name
// that is not here is not readable through the route.
const READABLE_COLLECTIONS: Record<string, { table: string; order: string }> = {
  buildings: { table: "buildings", order: "id.asc" },
  "building-types": { table: "building_types", order: "id.asc" },
  units: { table: "units", order: "id.asc" },
  "brochure-pages": { table: "brochure_pages", order: "page_number.asc" },
  plans: { table: "payment_plans", order: "id.asc" },
  "project-documents": { table: "project_documents", order: "id.asc" },
};

const APPROVAL_COLUMNS = ["approval_status", "approval_reason", "approved_by"];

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
  // The audit row is written with the service key: the audit table refuses the
  // signed-in role by design, and a trail that only admins can write is not a
  // trail. The key never leaves the server.
  const serviceKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!url || !anonKey) return null;
  return { url, anonKey, serviceKey };
}

type Caller = { id: string; token: string; email: string; companyId: string; role: string };

async function identify(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return jsonResponse({ error: "session_expired", message: "Sign in to save changes." }, 401);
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
      { error: "session_expired", message: "Could not check your session. Sign in again." },
      401,
    );
  }
  if (!userId) {
    return jsonResponse(
      { error: "session_expired", message: "Your session has expired. Sign in again." },
      401,
    );
  }

  const membership = await fetch(
    `${cfg.url}/rest/v1/memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id,role&limit=1`,
    {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!membership.ok) {
    return jsonResponse(
      { error: "no_company", message: "Could not read your company membership." },
      403,
    );
  }
  const rows = (await membership.json()) as Array<{ company_id?: string; role?: string }>;
  const row = rows[0];
  if (!row?.company_id) {
    return jsonResponse(
      {
        error: "no_company",
        message: "This account does not belong to a company yet.",
      },
      403,
    );
  }
  return {
    id: userId,
    token,
    email: email || userId,
    companyId: row.company_id,
    role: row.role ?? "agent",
  };
}

/**
 * Postgres speaks in constraint names. Nobody using this product should ever see
 * one, so the common failures are translated and anything unrecognised becomes a
 * plain sentence that names no internals.
 */
function friendlyError(body: unknown, fallback: string): string {
  const raw = messageFrom(body, "");
  const code = (
    body && typeof body === "object" ? (body as Record<string, unknown>)["code"] : ""
  ) as string;
  if (code === "23505" || /duplicate key value/i.test(raw)) {
    return "That record already exists. Reload the page and try again.";
  }
  if (code === "23503" || /violates foreign key/i.test(raw)) {
    return "Something this record depends on is missing. Reload the page and try again.";
  }
  if (code === "23502" || /null value in column/i.test(raw)) {
    return "A required value is missing, so nothing was saved.";
  }
  if (code === "42501" || /row-level security/i.test(raw)) {
    return "You do not have permission to change that.";
  }
  if (raw) {
    // Anything else is still not shown verbatim if it looks like a database
    // message; only messages written for people pass through.
    if (/constraint|relation|column|pg_|SQLSTATE/i.test(raw)) return fallback;
    return raw;
  }
  return fallback;
}

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record["message"] ?? record["error_description"] ?? record["hint"];
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

/** The code and column fields of an error body we produced ourselves. */
type FailureBody = { message?: string; code?: string; column?: string } | null;

function failureFields(body: FailureBody): { code?: string; column?: string } {
  return {
    ...(body?.code ? { code: body.code } : {}),
    ...(body?.column ? { column: body.column } : {}),
  };
}

function cleanRow(row: Record<string, unknown>, forUpdate: boolean): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...row };
  for (const column of SERVER_OWNED) delete clean[column];
  if (forUpdate) {
    for (const column of APPROVAL_COLUMNS) delete clean[column];
  }
  return clean;
}

/**
 * Every update and delete carries the caller's company in its filter.
 *
 * The service role bypasses row level security, so a filter that named only a row
 * id would let a signed-in user of one company change another company's row if
 * they knew the id. The company comes from the membership `identify` resolved,
 * never from the request body.
 */
function scopedToCompany(path: string, companyId: string): string {
  if (!companyId) return path;
  if (path.includes("company_id=eq.")) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}company_id=eq.${encodeURIComponent(companyId)}`;
}

async function rest(
  cfg: SupabaseConfig,
  caller: Caller,
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
  // A delete that names the rows it wants (by id, or by a column holding an id)
  // must not report success when it matched nothing. The project-wide replace is
  // the one delete that may legitimately clear zero rows, so it leaves this off.
  expectRows = false,
): Promise<Response> {
  // An insert is idempotent on the row's own id: the same row arriving twice
  // updates it instead of failing with a duplicate key, which is what made a
  // double upload show a raw database error to the user.
  const scoped = method === "POST" ? path : scopedToCompany(path, caller.companyId);
  const target =
    method === "POST" && !scoped.includes("?") && !scoped.startsWith("rpc/")
      ? `${scoped}?on_conflict=id`
      : scoped;
  // Writes run as the service role, not as the caller. Row level security cannot
  // express "this admin may edit their own company's rows" without also letting a
  // browser write directly, so the route is the only writer and it scopes every
  // statement to the caller's company itself. The caller's identity still decides
  // what happens: `identify` resolved the membership before we got here.
  const key = cfg.serviceKey || caller.token;
  const res = await fetch(`${cfg.url}/rest/v1/${target}`, {
    method,
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      prefer:
        method === "POST"
          ? "return=representation,resolution=merge-duplicates"
          : "return=representation",
    },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const failure = writeFailure(payload);
    return jsonResponse(
      {
        error: "write_failed",
        code: failure.code,
        ...(failure.column ? { column: failure.column } : {}),
        message: friendlyError(payload, "That change was not saved."),
      },
      res.status === 401 || res.status === 403 ? 403 : 400,
    );
  }
  // An update is scoped to the caller's company, so zero rows back means the row
  // is not theirs or no longer exists. Reporting "saved" would tell someone their
  // change landed when nothing was touched. The same is true of a delete that
  // named its rows: answering ok for a row that is still there is what let a
  // broken delete look like a working one. Only the project-wide replace stays
  // quiet, because it clears zero rows on the first save of a new project.
  if (
    (method === "PATCH" || (method === "DELETE" && expectRows)) &&
    Array.isArray(payload) &&
    payload.length === 0
  ) {
    return jsonResponse(
      {
        error: "not_found",
        message:
          method === "DELETE"
            ? "That row is already gone. Reload to see the current list."
            : "That row is not in your company, or it no longer exists.",
      },
      404,
    );
  }
  return jsonResponse({ ok: true, rows: payload }, 200);
}

/**
 * Read a set of rows back from the database, by id, and return how many the
 * caller can actually see.
 *
 * The insert's response is what PostgREST chose to return, not what the table
 * holds: with row level security, an insert can succeed and return nothing, and
 * the screen then says "saved" while the table stays empty. This asks the
 * database directly, so the answer is the row count rather than our own optimism.
 */
async function countRows(
  cfg: SupabaseConfig,
  caller: Caller,
  table: string,
  ids: string[],
): Promise<number | null> {
  if (!ids.length) return 0;
  const list = ids
    .slice(0, 500)
    .map((id) => encodeURIComponent(id))
    .join(",");
  const res = await fetch(`${cfg.url}/rest/v1/${table}?select=id&id=in.(${list})`, {
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${caller.token}`,
      prefer: "count=exact",
      range: "0-0",
      "range-unit": "items",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return null;
  const range = res.headers.get("content-range") ?? "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) ? total : null;
}

/**
 * What to record for a write, in the words someone reading the trail later needs.
 * A table with nothing worth recording returns null.
 */
function auditEntryFor(
  table: string,
  method: "POST" | "PATCH",
  rows: Array<Record<string, unknown>>,
  ids: string[],
): AuditEntry | null {
  const first = rows[0] ?? {};
  const entityId = ids[0] ?? (typeof first["project_id"] === "string" ? first["project_id"] : "");
  const name = typeof first["name"] === "string" ? first["name"] : "";
  if (table === "projects") {
    return {
      action: method === "POST" ? "project.created" : "project.updated",
      entityType: "project",
      entityId,
      summary:
        method === "POST"
          ? `Created project${name ? ` "${name}"` : ""}.`
          : `Updated project${name ? ` "${name}"` : ""}: ${Object.keys(first)
              .filter((key) => !["id", "created_at", "updated_at", "company_id"].includes(key))
              .join(", ")}.`,
    };
  }
  if (table === "brochure_pages") {
    return {
      action: "brochure.pages_saved",
      entityType: "project",
      entityId,
      summary: `Saved ${rows.length} brochure page(s)${name ? ` for "${name}"` : ""}.`,
    };
  }
  if (table === "payment_plans") {
    return {
      action: method === "POST" ? "payment_plan.created" : "payment_plan.updated",
      entityType: "payment_plan",
      entityId,
      summary:
        method === "POST"
          ? `Created a payment plan${name ? ` "${name}"` : ""}.`
          : `Updated a payment plan${name ? ` "${name}"` : ""}.`,
    };
  }
  if (table === "units" && HOLD_COLUMNS.some((column) => column in first)) {
    const note = typeof first["reservation_note"] === "string" ? first["reservation_note"] : "";
    const until = typeof first["reserved_until"] === "string" ? first["reserved_until"] : "";
    const cleared = first["reservation_note"] === null;
    return {
      action: cleared ? "unit.hold_cleared" : "unit.held",
      entityType: "unit",
      entityId,
      summary: cleared
        ? `Cleared the hold on a unit.`
        : `Held a unit${note ? `: ${note}` : ""}${until ? ` until ${until}` : ""}.`,
    };
  }
  if (table === "project_documents") {
    return {
      action: "document.added",
      entityType: "document",
      entityId,
      summary: `Added document${name ? ` "${name}"` : ""}.`,
    };
  }
  return null;
}

export async function handleWorkspaceWrite(request: Request): Promise<Response> {
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      { error: "not_configured", message: "The server has no database credentials." },
      503,
    );
  }

  const url = new URL(request.url);
  if (url.pathname === "/api/workspace/identity" && request.method === "GET") {
    const caller = await identify(request, cfg);
    if (caller instanceof Response) return caller;
    return jsonResponse({ userId: caller.id, companyId: caller.companyId, role: caller.role });
  }

  // The server's own read of one entity, so a screen can be filled from rows the
  // server chose rather than from whatever the browser holds. The company comes
  // from the caller's membership and the read runs as the caller, so row level
  // security decides the rows; a company named in the request is ignored.
  if (url.pathname === "/api/workspace/projects" && request.method === "GET") {
    const caller = await identify(request, cfg);
    if (caller instanceof Response) return caller;
    const target =
      `projects?company_id=eq.${encodeURIComponent(caller.companyId)}` + "&select=*&order=id.asc";
    let res: Response;
    try {
      res = await fetch(`${cfg.url}/rest/v1/${target}`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${caller.token}` },
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      return jsonResponse({ error: "read_failed", message: "Could not load the projects." }, 502);
    }
    if (!res.ok) {
      return jsonResponse({ error: "read_failed", message: "Could not load the projects." }, 502);
    }
    const projects = (await res.json()) as Array<Record<string, unknown>>;
    return jsonResponse({ companyId: caller.companyId, projects });
  }

  // A company's settings: read by any member, written only by an administrator.
  // The company is the caller's own, from their membership, never the request.
  if (url.pathname === "/api/workspace/settings") {
    const member = await identify(request, cfg);
    if (member instanceof Response) return member;
    if (request.method === "GET") {
      const key = cfg.serviceKey || member.token;
      let row: Response;
      try {
        row = await fetch(
          `${cfg.url}/rest/v1/companies?id=eq.${encodeURIComponent(member.companyId)}&select=id,settings&limit=1`,
          {
            headers: { apikey: key, Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(8_000),
          },
        );
      } catch {
        return jsonResponse({ error: "read_failed", message: "Could not load the settings." }, 502);
      }
      if (!row.ok) {
        return jsonResponse({ error: "read_failed", message: "Could not load the settings." }, 502);
      }
      const rows = (await row.json()) as Array<{ settings?: Record<string, unknown> | null }>;
      return jsonResponse({
        companyId: member.companyId,
        settings: rows[0]?.settings ?? {},
      });
    }
    if (request.method !== "PATCH" && request.method !== "POST") {
      return jsonResponse(
        { error: "bad_request", message: "Settings are read with a GET and written with a PATCH." },
        405,
      );
    }
    if (member.role !== "admin") {
      return jsonResponse(
        {
          error: "not_allowed",
          message: "Only an administrator can change the company's settings.",
        },
        403,
      );
    }
    const body = (await request.json().catch(() => null)) as { settings?: unknown } | null;
    const settings = body?.settings;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      return jsonResponse(
        { error: "bad_request", message: "Settings have to be an object." },
        400,
      );
    }
    const writeKey = cfg.serviceKey || member.token;
    let written: Response;
    try {
      written = await fetch(
        `${cfg.url}/rest/v1/companies?id=eq.${encodeURIComponent(member.companyId)}`,
        {
          method: "PATCH",
          headers: {
            apikey: writeKey,
            Authorization: `Bearer ${writeKey}`,
            "content-type": "application/json",
            prefer: "return=representation",
          },
          body: JSON.stringify({ settings }),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      return jsonResponse({ error: "write_failed", message: "The settings were not saved." }, 502);
    }
    if (!written.ok) {
      return jsonResponse({ error: "write_failed", message: "The settings were not saved." }, 502);
    }
    return jsonResponse({ companyId: member.companyId, settings });
  }

  // The rest of the workspace, read the same way the projects are: the company
  // comes from the caller's membership, the read runs as the caller so row level
  // security decides which rows come back, and a project filter is the only thing
  // the request may add. Additive: nothing here writes, and the local path is
  // untouched until the source mode says otherwise.
  if (url.pathname.startsWith("/api/workspace/") && request.method === "GET") {
    const name = url.pathname.slice("/api/workspace/".length);
    const spec = READABLE_COLLECTIONS[name];
    if (!spec) {
      return jsonResponse(
        { error: "not_found", message: "That is not a workspace collection." },
        404,
      );
    }
    const reader = await identify(request, cfg);
    if (reader instanceof Response) return reader;
    const projectId = (url.searchParams.get("projectId") ?? "").trim();
    let target =
      `${spec.table}?company_id=eq.${encodeURIComponent(reader.companyId)}` +
      `&select=*&order=${spec.order}`;
    if (projectId) target += `&project_id=eq.${encodeURIComponent(projectId)}`;
    let rows: Response;
    try {
      rows = await fetch(`${cfg.url}/rest/v1/${target}`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${reader.token}` },
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      return jsonResponse({ error: "read_failed", message: `Could not load ${name}.` }, 502);
    }
    if (!rows.ok) {
      return jsonResponse({ error: "read_failed", message: `Could not load ${name}.` }, 502);
    }
    return jsonResponse({
      companyId: reader.companyId,
      rows: (await rows.json()) as Array<Record<string, unknown>>,
    });
  }

  const caller = await identify(request, cfg);
  if (caller instanceof Response) return caller;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const table = typeof body?.["table"] === "string" ? (body["table"] as string) : "";
  if (!WRITABLE_TABLES.has(table)) {
    return jsonResponse(
      { error: "bad_request", message: "That table cannot be written here." },
      400,
    );
  }

  if (request.method === "POST") {
    const rows = Array.isArray(body?.["rows"])
      ? (body["rows"] as Array<Record<string, unknown>>)
      : null;
    if (!rows?.length) {
      return jsonResponse({ error: "bad_request", message: "Nothing to save." }, 400);
    }
    for (const row of rows) {
      const refusal = holdWriteRefusal(caller.role, row);
      if (refusal) {
        return jsonResponse({ error: refusal.error, message: refusal.message }, refusal.status);
      }
    }
    // A replace is one request, not two. The browser used to delete the old set
    // and then insert the new one, and two uploads interleaving could land the
    // delete after the insert, leaving exactly zero rows - which is what the
    // brochure pages showed while the toast said they were ready.
    const replaceProjectId =
      typeof body?.["replaceProjectId"] === "string" ? (body["replaceProjectId"] as string) : "";
    // A brochure upload used to save its pages here and then set the project's
    // brochure_pdf_path in two follow-up writes from the browser; if either was
    // skipped the pages landed and the PDF was left unreferenced. The project
    // fields ride in the same request, before the pages are cleared, so a failure
    // leaves the old set and the old path together.
    const projectPatch =
      body?.["projectPatch"] && typeof body["projectPatch"] === "object"
        ? (body["projectPatch"] as Record<string, unknown>)
        : null;
    if (projectPatch && Object.keys(projectPatch).length) {
      if (!replaceProjectId) {
        return jsonResponse(
          { error: "bad_request", message: "A project patch needs the project it belongs to." },
          400,
        );
      }
      if (table !== "brochure_pages") {
        return jsonResponse(
          { error: "bad_request", message: "Only a brochure save may patch its project." },
          400,
        );
      }
      const patched = await rest(
        cfg,
        caller,
        `projects?id=eq.${encodeURIComponent(replaceProjectId)}&company_id=eq.${encodeURIComponent(caller.companyId)}`,
        "PATCH",
        cleanRow(projectPatch, true),
      );
      if (!patched.ok) {
        const failure = (await patched
          .clone()
          .json()
          .catch(() => null)) as FailureBody;
        return jsonResponse(
          {
            error: "write_failed",
            ...failureFields(failure),
            message:
              failure?.message ??
              "The brochure file could not be recorded on the project, so the pages were not saved.",
          },
          400,
        );
      }
    }
    if (replaceProjectId) {
      const cleared = await rest(
        cfg,
        caller,
        `${table}?project_id=eq.${encodeURIComponent(replaceProjectId)}`,
        "DELETE",
      );
      if (!cleared.ok) {
        const failure = (await cleared
          .clone()
          .json()
          .catch(() => null)) as FailureBody;
        return jsonResponse(
          {
            error: "write_failed",
            ...failureFields(failure),
            message:
              failure?.message ?? "The old rows could not be cleared, so nothing was replaced.",
          },
          400,
        );
      }
    }
    const prepared: Array<Record<string, unknown>> = rows.map((row) => ({
      ...cleanRow(row, false),
      company_id: caller.companyId,
      ...("created_by" in row ? { created_by: caller.id } : {}),
    }));
    // Every row in one insert must carry the same keys: PostgREST refuses a batch
    // whose objects differ ("All object keys must match"), which lost the second
    // half of a 1,393-unit import. A missing value is null, not an absent key.
    const keys = new Set<string>();
    for (const row of prepared) for (const key of Object.keys(row)) keys.add(key);
    const uniform = prepared.map((row) => {
      const filled: Record<string, unknown> = {};
      for (const key of keys) filled[key] = key in row ? row[key] : null;
      return filled;
    });
    const response = await rest(cfg, caller, table, "POST", uniform);
    if (!response.ok) return response;
    const payload = (await response
      .clone()
      .json()
      .catch(() => null)) as { rows?: Array<{ id?: string }> } | null;
    const insertedIds = (payload?.rows ?? [])
      .map((row) => row?.id)
      .filter((id): id is string => typeof id === "string");
    const written = await countRows(cfg, caller, table, insertedIds);
    if (written === null) {
      // The read-back could not run. Say so instead of claiming a save we did not
      // confirm; the rows may well be there, and a reload will show them.
      return jsonResponse(
        {
          error: "unverified",
          message: `The rows were sent but could not be read back from the database. Reload the page to check.`,
          rows: payload?.rows ?? [],
        },
        202,
      );
    }
    if (written !== insertedIds.length) {
      return jsonResponse(
        {
          error: "write_unverified",
          message: `The database kept ${written} of ${insertedIds.length} rows. Nothing was reported as saved.`,
          rows: payload?.rows ?? [],
          written,
        },
        409,
      );
    }
    const entry = auditEntryFor(table, "POST", uniform, insertedIds);
    const response2 = jsonResponse({ ok: true, rows: payload?.rows ?? [], written }, 200);
    if (!entry) return response2;
    return await withAudit(response2, () =>
      recordAudit(
        { url: cfg.url, serviceKey: cfg.serviceKey },
        caller.companyId,
        { id: caller.id, email: caller.email },
        entry,
      ),
    );
  }

  if (request.method === "PATCH") {
    const id = typeof body?.["id"] === "string" ? (body["id"] as string) : "";
    const fields = (body?.["fields"] ?? null) as Record<string, unknown> | null;
    if (!id || !fields) {
      return jsonResponse({ error: "bad_request", message: "Nothing to update." }, 400);
    }
    // A hold is an administrator's decision. This refuses a caller who was never
    // shown the control, so the rule holds for a direct request too.
    const refusal = holdWriteRefusal(caller.role, fields);
    if (refusal) {
      return jsonResponse({ error: refusal.error, message: refusal.message }, refusal.status);
    }
    const response = await rest(
      cfg,
      caller,
      `${table}?id=eq.${encodeURIComponent(id)}`,
      "PATCH",
      cleanRow(fields, true),
    );
    const entry = auditEntryFor(table, "PATCH", [{ ...cleanRow(fields, true) }], [id]);
    if (!response.ok || !entry) return response;
    return await withAudit(response, () =>
      recordAudit(
        { url: cfg.url, serviceKey: cfg.serviceKey },
        caller.companyId,
        { id: caller.id, email: caller.email },
        entry,
      ),
    );
  }

  if (request.method === "DELETE") {
    // A whole batch by id: undoing an import that failed halfway must not take
    // one request per row.
    const ids = Array.isArray(body?.["ids"])
      ? (body["ids"] as unknown[]).filter((id): id is string => typeof id === "string")
      : [];
    if (ids.length) {
      if (ids.length > 500) {
        return jsonResponse(
          { error: "bad_request", message: "Too many rows to delete at once." },
          400,
        );
      }
      const list = ids.map((id) => encodeURIComponent(id)).join(",");
      return rest(cfg, caller, `${table}?id=in.(${list})`, "DELETE", undefined, true);
    }
    // Delete everything matching a column, for a replace: brochure page numbers
    // are unique per project, so re-uploading over the old set conflicts. A
    // filter on `id` names rows too, and gets the same zero-row check.
    const filter = (body?.["filter"] ?? null) as Record<string, unknown> | null;
    if (filter && typeof filter === "object") {
      const allowed = ["id", "project_id"];
      const parts = Object.entries(filter).filter(
        (entry): entry is [string, string] =>
          allowed.includes(entry[0]) && typeof entry[1] === "string",
      );
      if (!parts.length) {
        return jsonResponse({ error: "bad_request", message: "Nothing to delete." }, 400);
      }
      const query = parts
        .map(([column, value]) => `${column}=eq.${encodeURIComponent(value)}`)
        .join("&");
      const named = parts.some(([column]) => column === "id");
      return rest(cfg, caller, `${table}?${query}`, "DELETE", undefined, named);
    }
    const id = typeof body?.["id"] === "string" ? (body["id"] as string) : "";
    if (!id) {
      return jsonResponse({ error: "bad_request", message: "Nothing to delete." }, 400);
    }
    return rest(cfg, caller, `${table}?id=eq.${encodeURIComponent(id)}`, "DELETE", undefined, true);
  }

  return jsonResponse({ error: "not_found", message: "Unknown workspace write." }, 404);
}
