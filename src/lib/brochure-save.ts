/**
 * Saving a project's brochure pages.
 *
 * The bug this replaces: the handler read the pages out of the store *after*
 * awaiting the session check, a refresh replaced the store in between, the read
 * came back empty, the delete ran anyway and the insert was skipped by an early
 * return. The upload reported success and the table stayed empty.
 *
 * So: the pages are passed in, captured before any await, and an empty list is an
 * error rather than a silent nothing-to-do.
 */
import { hasServerSession, replaceRowsForProject } from "@/lib/workspace-write";

export type BrochureSaveDeps = {
  hasSession: () => Promise<boolean>;
  replace: (
    table: string,
    projectId: string,
    rows: Array<Record<string, unknown>>,
    projectPatch?: Record<string, unknown>,
  ) => Promise<{ written: number }>;
};

const defaultDeps: BrochureSaveDeps = {
  hasSession: hasServerSession,
  replace: replaceRowsForProject,
};

export async function saveBrochurePages(
  projectId: string,
  pages: Array<Record<string, unknown>>,
  deps: BrochureSaveDeps = defaultDeps,
  projectFields?: Record<string, unknown>,
): Promise<{ saved: number }> {
  if (!projectId) throw new Error("Choose a project before uploading brochure pages.");
  if (!pages.length) {
    throw new Error("No brochure pages were prepared, so nothing was saved.");
  }
  if (!(await deps.hasSession())) return { saved: 0 };
  const result = await deps.replace("brochure_pages", projectId, pages, projectFields);
  if (result.written !== pages.length) {
    throw new Error(
      `The database kept ${result.written} of ${pages.length} brochure pages. Reload the project and check before uploading again.`,
    );
  }
  return { saved: result.written };
}
