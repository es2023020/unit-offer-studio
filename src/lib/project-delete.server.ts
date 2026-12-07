/**
 * Deleting a project, server side.
 *
 * Deleting used to run as the browser: a row delete through PostgREST that the
 * caller's policy could silently refuse, leaving the project and everything
 * under it in place while the screen said it was gone. This route does the whole
 * job as one operation and reports what it actually removed:
 *
 *   - the project's offers, payment plans, documents, brochure pages, units,
 *     buildings and building types, then the project itself;
 *   - every file under <company>/<project>/ in the storage bucket, through the
 *     Storage API, which is the only way objects can be removed (the storage
 *     tables refuse direct deletes);
 *   - any object left under the company prefix whose project no longer exists,
 *     so a delete also tidies the files earlier deletes left behind.
 *
 * The company always comes from the caller's own membership, never from the
 * request. The service role key stays here, on the server.
 */

const BUCKET = "unit-offer-assets";

/** Children first: offers point at units and projects, so they go before both. */
const CHILD_TABLES = [
  "offers",
  "payment_plans",
  "project_documents",
  "brochure_pages",
  "units",
  "buildings",
  "building_types",
] as const;

import { recordAudit } from "@/lib/audit.server";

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
    process.env["SUPABASE_ANON_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"] ?? ""
  ).trim();
  const serviceKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!url || !anonKey || !serviceKey) return null;
  return { url, anonKey, serviceKey };
}

type Caller = { id: string; token: string; email: string; companyId: string; role: string };

async function identify(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return jsonResponse({ error: "session_expired", message: "Sign in to continue." }, 401);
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
    const payload = (await res.json()) as { id?: string; email?: string };
    userId = payload.id;
    email = payload.email ?? "";
  } catch {
    return jsonResponse(
      { error: "session_expired", message: "Could not confirm your session. Sign in again." },
      401,
    );
  }
  if (!userId) {
    return jsonResponse({ error: "session_expired", message: "Sign in to continue." }, 401);
  }

  const memberships = await restJson<{ company_id?: string; role?: string }[]>(
    cfg,
    `memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id,role&limit=1`,
  );
  const membership = memberships?.[0];
  if (!membership?.company_id) {
    return jsonResponse(
      { error: "no_company", message: "This account is not a member of a company." },
      403,
    );
  }
  return {
    id: userId,
    token,
    email: email || userId,
    companyId: membership.company_id,
    role: membership.role ?? "agent",
  };
}

/** A REST call as the service role: bypasses RLS, never leaves the server. */
async function serviceFetch(
  cfg: SupabaseConfig,
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<Response> {
  return fetch(`${cfg.url}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
      ...(init.prefer ? { prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? null : JSON.stringify(init.body),
    signal: AbortSignal.timeout(20_000),
  });
}

async function restJson<T>(cfg: SupabaseConfig, path: string): Promise<T | null> {
  const res = await serviceFetch(cfg, path);
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as T | null;
}

type StorageEntry = { name: string; id: string | null };

async function listFolder(
  cfg: SupabaseConfig,
  prefix: string,
  offset = 0,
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

/**
 * Every object path under a prefix.
 *
 * The list endpoint returns one folder at a time: entries with an id are files,
 * entries without one are folders to descend into. A null result means the
 * listing failed, which the caller reports instead of claiming a clean prefix.
 */
async function listObjects(cfg: SupabaseConfig, prefix: string): Promise<string[] | null> {
  const paths: string[] = [];
  let offset = 0;
  for (;;) {
    const entries = await listFolder(cfg, prefix, offset);
    if (!entries) return null;
    for (const entry of entries) {
      if (entry.id) {
        paths.push(`${prefix}${entry.name}`);
      } else {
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
      throw new Error(
        `The project was deleted but ${batch.length} of its files could not be removed.`,
      );
    }
    removed += batch.length;
  }
  return removed;
}

/** Delete rows of one table for a project and report how many went. */
async function deleteRows(cfg: SupabaseConfig, table: string, projectId: string): Promise<number> {
  const res = await serviceFetch(
    cfg,
    `${table}?project_id=eq.${encodeURIComponent(projectId)}&select=id`,
    { method: "DELETE", prefer: "return=representation" },
  );
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(
      `Could not delete this project's ${table.replace(/_/g, " ")}${
        detail?.message ? `: ${detail.message}` : "."
      }`,
    );
  }
  const rows = (await res.json().catch(() => [])) as unknown[];
  return Array.isArray(rows) ? rows.length : 0;
}

export async function handleProjectDelete(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed", message: "Use POST." }, 405);
  }
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      { error: "not_configured", message: "Deleting projects is not configured on this deployment." },
      503,
    );
  }
  const caller = await identify(request, cfg);
  if (caller instanceof Response) return caller;
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "forbidden", message: "Only an admin can delete a project." },
      403,
    );
  }

  const body = (await request.json().catch(() => null)) as { projectId?: unknown } | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  if (!projectId) {
    return jsonResponse({ error: "bad_request", message: "No project was named." }, 400);
  }

  const owned = await restJson<{ id: string; name?: string }[]>(
    cfg,
    `projects?id=eq.${encodeURIComponent(projectId)}&company_id=eq.${encodeURIComponent(
      caller.companyId,
    )}&select=id,name`,
  );
  if (!owned?.length) {
    return jsonResponse(
      { error: "not_found", message: "That project is not in your company." },
      404,
    );
  }

  const rows: Record<string, number> = {};
  try {
    for (const table of CHILD_TABLES) {
      rows[table] = await deleteRows(cfg, table, projectId);
    }
    const projectRes = await serviceFetch(
      cfg,
      `projects?id=eq.${encodeURIComponent(projectId)}&company_id=eq.${encodeURIComponent(
        caller.companyId,
      )}&select=id`,
      { method: "DELETE", prefer: "return=representation" },
    );
    if (!projectRes.ok) {
      throw new Error("The project row could not be deleted.");
    }
    const deletedProjects = (await projectRes.json().catch(() => [])) as unknown[];
    rows["projects"] = Array.isArray(deletedProjects) ? deletedProjects.length : 0;
  } catch (cause) {
    return jsonResponse(
      {
        error: "delete_failed",
        message: cause instanceof Error ? cause.message : "That project was not deleted.",
      },
      400,
    );
  }

  // Files: the project's own prefix, then anything left under the company whose
  // project is gone. A failed listing is reported, not swallowed.
  let objectsRemoved = 0;
  let orphansRemoved = 0;
  let storageError: string | null = null;
  try {
    const projectObjects = await listObjects(cfg, `${caller.companyId}/${projectId}/`);
    if (projectObjects === null) {
      storageError = "The project's files could not be listed, so they were left in place.";
    } else {
      objectsRemoved = await deleteObjects(cfg, projectObjects);
    }

    const companyObjects = await listObjects(cfg, `${caller.companyId}/`);
    if (companyObjects === null) {
      storageError = storageError ?? "Leftover files could not be listed.";
    } else {
      const liveProjects = await restJson<{ id: string }[]>(
        cfg,
        `projects?company_id=eq.${encodeURIComponent(caller.companyId)}&select=id`,
      );
      const live = new Set((liveProjects ?? []).map((project) => project.id));
      const deletedPrefix = `${caller.companyId}/${projectId}/`;
      const orphans = companyObjects.filter((path) => {
        if (path.startsWith(deletedPrefix)) return false;
        const segment = path.slice(caller.companyId.length + 1).split("/")[0] ?? "";
        return segment !== "" && !live.has(segment);
      });
      orphansRemoved = await deleteObjects(cfg, orphans);
    }
  } catch (cause) {
    storageError = cause instanceof Error ? cause.message : "Files could not be removed.";
  }

  const auditError = await recordAudit(
    { url: cfg.url, serviceKey: cfg.serviceKey },
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "project.deleted",
      entityType: "project",
      entityId: projectId,
      summary: `Deleted project "${owned[0]?.name ?? projectId}" with ${objectsRemoved} file(s) and ${orphansRemoved} leftover file(s).`,
    },
  );

  return jsonResponse({
    ok: true,
    ...(auditError ? { auditError } : {}),
    projectId,
    // The name is returned so the screen can say which project it deleted. A
    // delete that removes a different project than the one on screen is the kind
    // of mistake that must be visible in the toast, not inferred from a list.
    projectName: owned[0]?.name ?? "",
    rows,
    objectsRemoved,
    orphansRemoved,
    storageError,
  });
}
