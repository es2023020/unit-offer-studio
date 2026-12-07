/**
 * Whether the page should still be showing a project.
 *
 * The loader data a page renders from lags the store: after a project is deleted,
 * the row is gone from the store immediately and the route's copy of the list only
 * catches up when the router re-runs the loader. In that window the page still held
 * the deleted project's brochure pages and asked the server to sign three images
 * that no longer existed - three 400s in the console on a path an admin uses.
 *
 * So the page asks the store, which is updated by the delete itself, before it
 * signs anything.
 */
export function stillExists(
  id: string | null | undefined,
  knownIds: ReadonlySet<string>,
): boolean {
  if (!id) return false;
  return knownIds.has(id);
}

/** Brochure pages worth signing: the project's own, and only while it exists. */
export function brochurePagesToSign<T extends { project_id?: string | null; image_path?: string | null }>(
  pages: T[],
  projectId: string | null | undefined,
  knownIds: ReadonlySet<string>,
): T[] {
  if (!stillExists(projectId, knownIds)) return [];
  return pages.filter((page) => page.project_id === projectId && Boolean(page.image_path));
}
