/**
 * Client side of the workspace write path.
 *
 * Every call either returns what the server saved or throws. It never falls back
 * to writing locally: a change that did not reach the database must not be able
 * to look like one that did. An expired session is its own error so the screen
 * can offer a sign-in instead of a retry that cannot work.
 */
import { getSupabaseClient } from "@/lib/supabase";
import { isEmptyBranding, type CompanyBranding } from "@/lib/company-branding";
import { refreshWorkspace } from "@/lib/workspace-store";

/**
 * How many writes this tab has in flight.
 *
 * A refresh that replaces the store while a write is halfway through can throw
 * away state that has not been saved yet - that is how a brochure upload lost its
 * pages: the refresh landed between "pages in the store" and "pages in the
 * database". A refresh is skipped while a write is in flight rather than allowed
 * to overwrite it.
 */
let writesInFlight = 0;

export function beginWrite(): void {
  writesInFlight += 1;
}

export function endWrite(): void {
  writesInFlight = Math.max(0, writesInFlight - 1);
}

export function writesPending(): boolean {
  return writesInFlight > 0;
}

export class SessionExpiredError extends Error {
  constructor(message = "Your session has expired. Sign in again.") {
    super(message);
    this.name = "SessionExpiredError";
  }
}

export class ServerWriteError extends Error {
  readonly status: number;
  /**
   * The server's stable reason for the failure, such as "unknown_column".
   * Never shown to anyone: it exists so a caller can decide what to do when the
   * sentence it *can* show has been sanitised into something unreadable.
   */
  readonly code: string | undefined;
  /** The column a schema failure named, when the server knew it. */
  readonly column: string | undefined;
  constructor(
    message: string,
    status: number,
    failure?: { code?: string | undefined; column?: string | undefined },
  ) {
    super(message);
    this.name = "ServerWriteError";
    this.status = status;
    this.code = failure?.code;
    this.column = failure?.column;
  }
}

export type WorkspaceIdentity = { userId: string; companyId: string; role: "admin" | "agent" };

let identityCache: WorkspaceIdentity | null = null;

export async function accessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

// A verified session is good for a minute: every write asks, and a network round trip per
// keystroke-sized action would be slower than the thing it protects.
let verified: { token: string; until: number } | null = null;

/**
 * True when Supabase itself confirms this session, which is when writes must persist.
 * Reading the local session only proves the browser once held one; a revoked or expired
 * token would still look signed in, so the answer comes from the server.
 */
export async function hasServerSession(): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const token = await accessToken();
  if (!token) return false;
  if (verified && verified.token === token && verified.until > Date.now()) return true;
  const { data, error } = await client.auth.getUser();
  const ok = !error && Boolean(data.user?.id);
  verified = ok ? { token, until: Date.now() + 60_000 } : null;
  return ok;
}

async function request<T>(path: string, method: "GET" | "POST" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  const token = await accessToken();
  if (!token) throw new SessionExpiredError();

  let response: Response;
  beginWrite();
  try {
    response = await fetch(path, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    endWrite();
    throw new ServerWriteError("Could not reach the server. Nothing was saved.", 0);
  }

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; rows?: unknown; error?: string; message?: string; code?: string; column?: string }
    | null;

  endWrite();
  if (!response.ok) {
    if (response.status === 401 || payload?.error === "session_expired") {
      throw new SessionExpiredError(payload?.message ?? undefined);
    }
    throw new ServerWriteError(payload?.message ?? "That change was not saved.", response.status, {
      code: payload?.code,
      column: payload?.column,
    });
  }
  // A write the server could not confirm is not a save, even when it answers 2xx:
  // the rows may be in the database and the screen still must not claim they are.
  if (payload?.error === "unverified") {
    throw new ServerWriteError(
      payload.message ?? "That change could not be confirmed. Reload the page to check.",
      response.status,
    );
  }
  return (payload?.rows ?? payload) as T;
}

export async function fetchWorkspaceIdentity(): Promise<WorkspaceIdentity> {
  if (identityCache) return identityCache;
  const identity = await request<WorkspaceIdentity>("/api/workspace/identity", "GET");
  identityCache = identity;
  return identity;
}

export function clearWorkspaceIdentityCache(): void {
  identityCache = null;
}

export async function persistRow<T extends Record<string, unknown>>(table: string, row: T): Promise<T> {
  const rows = await request<T[] | T>("/api/workspace/write", "POST", { table, rows: [row] });
  return Array.isArray(rows) ? (rows[0] as T) : rows;
}

/**
 * Rows are sent in batches. A real availability sheet is thousands of units, and
 * one request carrying all of them is both slow and large enough to be refused;
 * a batch keeps every request small enough to succeed and still reports the
 * first failure instead of pretending the rest saved.
 */
const BATCH_SIZE = 200;

export async function persistRows<T extends Record<string, unknown>>(
  table: string,
  rows: T[],
): Promise<T[]> {
  if (!rows.length) return [];
  const saved: T[] = [];
  for (let index = 0; index < rows.length; index += BATCH_SIZE) {
    const batch = rows.slice(index, index + BATCH_SIZE);
    const written = await request<T[]>("/api/workspace/write", "POST", { table, rows: batch });
    if (Array.isArray(written)) saved.push(...written);
  }
  return saved;
}

/**
 * Replace every row of a table for one project, in one request.
 *
 * Delete-then-insert from the browser is two calls that can interleave; the
 * server does both in order and reads the result back, so a half-finished
 * replace cannot exist.
 */
/**
 * How many rows a write actually saved.
 *
 * The route answers {ok, rows}. Reading `written` straight off that gave
 * undefined, and the toast told the person their save was uncertain when it was
 * not: "The database kept undefined of 3 brochure pages." The count is the rows
 * the server sent back; with neither a count nor rows there is nothing to
 * report, and that is a failure rather than a zero.
 */
export function savedCountFromResponse(
  result: { rows?: unknown; written?: unknown; ok?: unknown } | unknown[] | null,
): number {
  // request() already unwraps {ok, rows} to the rows array, so the common case
  // here is an array. Reading only `result.rows` off that found nothing, and the
  // toast told the person their save was uncertain when all three pages were in.
  if (Array.isArray(result)) return result.length;
  if (typeof result?.written === "number") return result.written;
  if (Array.isArray(result?.rows)) return result.rows.length;
  return Number.NaN;
}

export async function replaceRowsForProject<T extends Record<string, unknown>>(
  table: string,
  projectId: string,
  rows: T[],
  projectPatch?: Record<string, unknown>,
): Promise<{ rows: T[]; written: number }> {
  const result = await request<{ rows?: T[]; written?: number; ok?: boolean } | T[]>(
    "/api/workspace/write",
    "POST",
    projectPatch && Object.keys(projectPatch).length
      ? { table, rows, replaceProjectId: projectId, projectPatch }
      : { table, rows, replaceProjectId: projectId },
  );
  // The route answers {ok, rows}. Taking `written` on trust read as undefined,
  // and the toast then told the person their save was uncertain when it was not:
  // "The database kept undefined of 3 brochure pages." The count is the rows the
  // server sent back, and if there are none to count the save is not confirmed.
  const saved = Array.isArray(result)
    ? (result as T[])
    : Array.isArray((result as { rows?: T[] })?.rows)
      ? ((result as { rows?: T[] }).rows as T[])
      : [];
  const written = savedCountFromResponse((result ?? null) as never);
  if (!Number.isFinite(written)) {
    throw new ServerWriteError(
      "The database did not say how many rows it saved. Reload and check before retrying.",
      502,
    );
  }
  return { rows: saved, written };
}

export async function updateRow<T extends Record<string, unknown>>(
  table: string,
  id: string,
  fields: Partial<T>,
): Promise<T> {
  const rows = await request<T[] | T>("/api/workspace/write", "PATCH", { table, id, fields });
  if (Array.isArray(rows) && !rows.length) {
    // The server accepted the request and changed nothing: the row is not there
    // or the caller may not touch it. That must not look like a save.
    throw new ServerWriteError("That change was not saved: the row could not be updated.", 409);
  }
  return Array.isArray(rows) ? (rows[0] as T) : rows;
}

/**
 * Persist a row when a real session exists. With no session the app is on its
 * local path and this does nothing, which is the declared behaviour rather than
 * a hidden fallback: the caller decides, and a failure throws so the screen can
 * show that nothing was saved.
 */
export type PersistDeps = {
  hasSession: () => Promise<boolean>;
  persist: (table: string, row: Record<string, unknown>) => Promise<unknown>;
  refresh: (minIntervalMs?: number) => Promise<void>;
};

/**
 * Save a row the store already holds, then make the store the server's copy.
 *
 * The re-read is the fix for a project that saved and then was not on the page:
 * a create that lands while hydration is still in flight is written to the store
 * first and then overwritten by the hydration snapshot, which was read before the
 * write existed. The row is in the database, the page shows "no projects yet", and
 * nothing else fires to correct it until a reload. Re-reading after the write
 * settles - forced, not rate-limited - ends with the store holding what the server
 * holds.
 */
export async function persistIfSignedIn<T extends Record<string, unknown>>(
  table: string,
  row: T,
  deps: PersistDeps = {
    hasSession: hasServerSession,
    persist: persistRow,
    refresh: refreshWorkspace,
  },
): Promise<void> {
  if (!(await deps.hasSession())) return;
  await deps.persist(table, row);
  await deps.refresh(0);
}

export async function deleteRow(table: string, id: string): Promise<void> {
  await request("/api/workspace/write", "DELETE", { table, id });
}

/** Delete every row of a table matching one column value. */
export async function deleteWhere(
  table: string,
  filter: Record<string, string>,
): Promise<void> {
  await request("/api/workspace/write", "DELETE", { table, filter });
}

/**
 * Delete many rows in one request. Used to undo a batch write that failed, so a
 * half-finished import leaves nothing behind.
 */
/**
 * Delete many rows in one request. Used to undo a batch write that failed, so a
 * half-finished import leaves nothing behind.
 *
 * `missingIsFine` is for that undo: the server now answers 404 when a delete
 * matches no rows, and during a rollback the rows already being gone is the
 * outcome the caller wanted, not a second failure to report.
 */
export async function deleteRows(
  table: string,
  ids: string[],
  options: { missingIsFine?: boolean } = {},
): Promise<void> {
  if (!ids.length) return;
  for (let index = 0; index < ids.length; index += 400) {
    try {
      await request("/api/workspace/write", "DELETE", { table, ids: ids.slice(index, index + 400) });
    } catch (cause) {
      if (options.missingIsFine && cause instanceof ServerWriteError && cause.status === 404) continue;
      throw cause;
    }
  }
}

/**
 * Delete a project and everything under it: its rows, its files, and any files
 * earlier deletes left behind. The server owns the whole operation, so a project
 * only disappears locally once the database and the bucket agree it is gone.
 */
export async function deleteProjectCascade(projectId: string): Promise<{
  projectId: string;
  projectName: string;
  objectsRemoved: number;
  orphansRemoved: number;
  storageError: string | null;
}> {
  return await request("/api/projects/delete", "POST", { projectId });
}

export type ImportSummary = {
  added: number;
  changed: number;
  removed: number;
  unchanged: number;
  issues: string[];
  issueCount: number;
  projectsCreated: number;
  buildingsCreated: number;
  typesCreated: number;
  buildingStrategyNote: string;
  written: number;
  sheets: string[];
  headerRow: number;
};

/**
 * Import a sheet on the server.
 *
 * The browser used to plan and write the whole sheet itself, and on a real SODIC
 * file that killed the tab: the file goes up, the server plans and writes it, and
 * only a summary comes back. A failure comes back as an error, with nothing left
 * behind.
 */
export async function importUnitsFromSheet(
  file: File,
  options: { projectId: string; mapping: unknown; removeMissing: boolean },
): Promise<ImportSummary> {
  const token = await accessToken();
  if (!token) throw new SessionExpiredError();

  const form = new FormData();
  form.append("file", file);
  form.append("projectId", options.projectId);
  form.append("mapping", JSON.stringify(options.mapping));
  form.append("removeMissing", String(options.removeMissing));

  let response: Response;
  try {
    response = await fetch("/api/units/import", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new ServerWriteError("Could not reach the server. Nothing was saved.", 0);
  }
  const payload = (await response.json().catch(() => null)) as
    | (Partial<ImportSummary> & { error?: string; message?: string })
    | null;
  if (!response.ok) {
    if (response.status === 401 || payload?.error === "session_expired") {
      throw new SessionExpiredError(payload?.message ?? undefined);
    }
    throw new ServerWriteError(payload?.message ?? "The sheet was not imported.", response.status);
  }
  return payload as ImportSummary;
}

/**
 * Save the company's settings on the server.
 *
 * The store updates the browser copy first so the screen answers at once, but the
 * company's settings live in `companies.settings`, shared by everyone in the
 * company, and the route is where "only an administrator writes them" is enforced.
 * Per-user interface preferences - the theme - are not company settings and stay in
 * the browser.
 */
export async function saveCompanySettings(settings: Record<string, unknown>): Promise<void> {
  await request("/api/workspace/settings", "PATCH", { settings });
}

/**
 * The part of the settings that belongs to the company.
 *
 * The theme and anything else personal stay in the browser: two people in one
 * company should not change each other's dark mode by saving the AI model.
 */
export function companySettingsPayload(settings: {
  companyName?: string;
  defaultOfferValidityDays?: number;
  aiModel?: string;
  aiLanguage?: string;
  branding?: CompanyBranding;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    companyName: settings.companyName,
    defaultOfferValidityDays: settings.defaultOfferValidityDays,
    aiModel: settings.aiModel,
    aiLanguage: settings.aiLanguage,
  };
  // Branding goes up only when the company has actually set some. The write replaces
  // the whole settings object, so leaving the key out is also how a company clears
  // its branding: no key, no branding, and the documents go back to what they were.
  if (settings.branding && !isEmptyBranding(settings.branding)) {
    payload["branding"] = settings.branding;
  }
  return payload;
}
