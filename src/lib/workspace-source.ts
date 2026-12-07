/**
 * Where the workspace data comes from.
 *
 * "local", the default: localStorage is the source of truth, exactly as it was
 * before this file existed. Nothing about the local path changes.
 *
 * "server": the rows fetched from Supabase are the source of truth for this
 * session, and localStorage is only the fallback, used when the server is not
 * configured, nobody is signed in, or the fetch fails.
 *
 * The mode is resolved from the first of these that is set:
 *   1. the ?workspaceSource=local|server query parameter
 *   2. the localStorage key unit-offer-studio:source:v1
 *   3. the VITE_WORKSPACE_SOURCE build variable
 * Anything else, including a typo or an empty value, means "local". An
 * unrecognised value must never move a workspace onto the server path by
 * accident.
 */
import type { WorkspaceData } from "@/lib/workspace-store";

export type WorkspaceSourceMode = "local" | "server";

const STORAGE_KEY = "unit-offer-studio:source:v1";
const QUERY_PARAM = "workspaceSource";

function normalize(value: string | null | undefined): WorkspaceSourceMode | null {
  const candidate = value?.trim().toLowerCase();
  if (candidate === "server") return "server";
  if (candidate === "local") return "local";
  return null;
}

function fromEnv(): WorkspaceSourceMode | null {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const fromBuild = normalize(env?.["VITE_WORKSPACE_SOURCE"]);
    if (fromBuild) return fromBuild;
  } catch {
    // no build-time environment here
  }
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    return normalize(proc?.env?.["VITE_WORKSPACE_SOURCE"]);
  } catch {
    return null;
  }
}

export function workspaceSourceMode(): WorkspaceSourceMode {
  if (typeof window !== "undefined") {
    try {
      const fromQuery = normalize(
        new URLSearchParams(window.location.search).get(QUERY_PARAM),
      );
      if (fromQuery) return fromQuery;
      const stored = normalize(window.localStorage.getItem(STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // fall through to the build variable
    }
  }
  return fromEnv() ?? "local";
}

let serverPayload: WorkspaceData | null = null;

/** The server rows currently backing the workspace, or null while none are loaded. */
export function getServerWorkspacePayload(): WorkspaceData | null {
  return serverPayload;
}

export function setServerWorkspacePayload(payload: WorkspaceData | null): void {
  serverPayload = payload;
}

/** True once server rows are actually serving the workspace, not merely requested. */
export function isServingFromServer(): boolean {
  return serverPayload !== null;
}

/**
 * The mode for a session that is already signed in.
 *
 * An explicit choice always wins: the query parameter, a stored value, or the
 * build variable. When none of them says anything, a signed-in session reads the
 * server, because that is where the company's data actually is, and a signed-out
 * browser keeps using the local copy.
 */
export function workspaceSourceModeFor(signedIn: boolean): WorkspaceSourceMode {
  const explicit = workspaceSourceMode();
  if (explicit === "server") return "server";
  if (typeof window !== "undefined") {
    try {
      if (normalize(new URLSearchParams(window.location.search).get(QUERY_PARAM))) return explicit;
      if (normalize(window.localStorage.getItem(STORAGE_KEY))) return explicit;
    } catch {
      // fall through
    }
  }
  if (fromEnv()) return explicit;
  return signedIn ? "server" : "local";
}
