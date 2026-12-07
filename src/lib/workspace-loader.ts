/**
 * Read the workspace for a page loader, after the database has been read.
 *
 * Why this exists: the /app layout's loader hydrated, but the child page loaders
 * run in the same pass and read the store, so a page could snapshot the browser's
 * copy before hydration replaced it. That is how 16 imported projects existed in
 * the database and not on the Projects page: the page's loader ran first, captured
 * three projects, and the loader data was then cached for that navigation.
 *
 * Hydration is single-flight and once per session, so awaiting it here costs
 * nothing after the first call.
 */
import { ensureWorkspaceHydrated } from "@/lib/workspace-store";

export type WorkspaceLoaderDeps = {
  hydrate: () => Promise<void>;
  read: () => unknown;
};

export async function loadWorkspaceSlice<T>(
  read: () => T,
  deps: Partial<WorkspaceLoaderDeps> = {},
): Promise<T> {
  await (deps.hydrate ?? ensureWorkspaceHydrated)();
  return read();
}
