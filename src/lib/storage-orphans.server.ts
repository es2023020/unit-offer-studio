/**
 * Finding the files nothing points at.
 *
 * Every failed or replaced upload leaves its objects behind: the probe counted
 * four orphans per brochure attempt, and a replaced master plan leaves the old
 * one forever. Deleting a project sweeps its own prefix, but an object under a
 * project that still exists and that no row references has nowhere to be cleaned
 * up from. This is that place: an admin-only route that lists the orphans and,
 * when asked, deletes exactly the ones it listed.
 *
 * It never guesses. A file is an orphan only if the database names it nowhere,
 * and a listing that fails is reported as a failure rather than as "nothing to
 * clean", which would be indistinguishable from a tidy bucket.
 */
import { recordAudit } from "@/lib/audit.server";

const BUCKET = "unit-offer-assets";
const PATH_PREFIX = "sb://";

type SupabaseConfig = { url: string; anonKey: string; serviceKey: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function config(): SupabaseConfig | null {
  const url = process.env["SUPABASE_URL"];
  const anonKey = process.env["SUPABASE_ANON_KEY"];
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !anonKey || !serviceKey) return null;
  return { url, anonKey, serviceKey };
}

async function identify(
  request: Request,
  cfg: SupabaseConfig,
): Promise<{ id: string; email: string; companyId: string; role: string } | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return jsonResponse({ error: "session_expired", message: "Sign in." }, 401);
  let userId = "";
  let email = "";
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("no session");
    const user = (await res.json()) as { id?: string; email?: string };
    userId = user.id ?? "";
    email = user.email ?? "";
  } catch {
    return jsonResponse({ error: "session_expired", message: "Could not confirm your session." }, 401);
  }
  if (!userId) return jsonResponse({ error: "session_expired", message: "Sign in." }, 401);
  const res = await fetch(
    `${cfg.url}/rest/v1/memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id,role&limit=1`,
    { headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` } },
  );
  const rows = (await res.json().catch(() => [])) as Array<{ company_id?: string; role?: string }>;
  const row = rows[0];
  if (!row?.company_id) {
    return jsonResponse({ error: "no_company", message: "This account has no company." }, 403);
  }
  return { id: userId, email: email || userId, companyId: row.company_id, role: row.role ?? "agent" };
}

async function restJson<T>(cfg: SupabaseConfig, path: string): Promise<T | null> {
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as T | null;
}

type StorageEntry = { name: string; id: string | null };

async function listFolder(
  cfg: SupabaseConfig,
  prefix: string,
  offset: number,
): Promise<StorageEntry[] | null> {
  const res = await fetch(`${cfg.url}/storage/v1/object/list/${BUCKET}`, {
    method: "POST",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as StorageEntry[] | null;
}

async function listObjects(cfg: SupabaseConfig, prefix: string): Promise<string[] | null> {
  const paths: string[] = [];
  let offset = 0;
  for (;;) {
    const entries = await listFolder(cfg, prefix, offset);
    if (!entries) return null;
    for (const entry of entries) {
      if (entry.id) paths.push(`${prefix}${entry.name}`);
      else {
        const nested = await listObjects(cfg, `${prefix}${entry.name}/`);
        if (!nested) return null;
        paths.push(...nested);
      }
    }
    if (entries.length < 100) break;
    offset += 100;
  }
  return paths;
}

/** Every path the database still names, as bare object paths. */
function collectPaths(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    if (value.startsWith(PATH_PREFIX)) into.add(value.slice(PATH_PREFIX.length));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPaths(item, into);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectPaths(item, into);
  }
}

export async function referencedPaths(
  cfg: SupabaseConfig,
  companyId: string,
): Promise<Set<string> | null> {
  const company = encodeURIComponent(companyId);
  const [projects, pages, documents, units, types] = await Promise.all([
    restJson<Array<Record<string, unknown>>>(
      cfg,
      `projects?company_id=eq.${company}&select=master_plan_path,unnumbered_master_plan_path,brochure_pdf_path,logo_path,project_logo_path,proposal_dossier`,
    ),
    restJson<Array<{ image_path?: string }>>(cfg, `brochure_pages?company_id=eq.${company}&select=image_path`),
    restJson<Array<{ file_path?: string }>>(cfg, `project_documents?company_id=eq.${company}&select=file_path`),
    restJson<Array<{ floor_plan_path?: string }>>(cfg, `units?company_id=eq.${company}&select=floor_plan_path`),
    restJson<Array<{ floor_plan_path?: string }>>(
      cfg,
      `building_types?company_id=eq.${company}&select=floor_plan_path`,
    ),
  ]);
  if (!projects || !pages || !documents || !units || !types) return null;
  const referenced = new Set<string>();
  collectPaths(projects, referenced);
  for (const row of [...pages, ...documents, ...units, ...types]) collectPaths(row, referenced);
  return referenced;
}

async function deleteObjects(cfg: SupabaseConfig, paths: string[]): Promise<number> {
  let removed = 0;
  for (let index = 0; index < paths.length; index += 100) {
    const batch = paths.slice(index, index + 100);
    const res = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ prefixes: batch }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      throw new Error(`${removed + batch.length} leftover files could not be removed.`);
    }
    removed += batch.length;
  }
  return removed;
}

export async function findOrphans(
  cfg: SupabaseConfig,
  companyId: string,
): Promise<{ orphans: string[]; scanned: number } | null> {
  const referenced = await referencedPaths(cfg, companyId);
  if (!referenced) return null;
  const objects = await listObjects(cfg, `${companyId}/`);
  if (!objects) return null;
  const orphans = objects.filter((path) => !referenced.has(path));
  return { orphans, scanned: objects.length };
}

export async function handleStorageOrphans(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed", message: "Use GET or POST." }, 405);
  }
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      { error: "not_configured", message: "Storage cleanup is not configured on this deployment." },
      503,
    );
  }
  const caller = await identify(request, cfg);
  if (caller instanceof Response) return caller;
  if (caller.role !== "admin") {
    return jsonResponse({ error: "forbidden", message: "Only an admin can clean up storage." }, 403);
  }

  const found = await findOrphans(cfg, caller.companyId);
  if (!found) {
    return jsonResponse(
      {
        error: "listing_failed",
        message:
          "The files could not be listed, so nothing was removed. Try again rather than assuming the bucket is clean.",
      },
      502,
    );
  }
  if (request.method === "GET") {
    return jsonResponse({
      orphans: found.orphans.length,
      scanned: found.scanned,
      sample: found.orphans.slice(0, 20),
    });
  }

  let removed = 0;
  try {
    removed = await deleteObjects(cfg, found.orphans);
  } catch (cause) {
    return jsonResponse(
      {
        error: "delete_failed",
        message: cause instanceof Error ? cause.message : "The leftover files could not be removed.",
      },
      400,
    );
  }
  const auditError = await recordAudit(
    { url: cfg.url, serviceKey: cfg.serviceKey },
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "storage.orphans_removed",
      entityType: "company",
      entityId: caller.companyId,
      summary: `Removed ${removed} unreferenced file${removed === 1 ? "" : "s"}`,
    },
  ).catch(() => "The cleanup was not recorded in the audit trail.");
  return jsonResponse({
    removed,
    scanned: found.scanned,
    auditError: typeof auditError === "string" ? auditError : null,
  });
}
