/**
 * Whether a brochure save that failed should be retried without the provenance.
 *
 * The page each value came from lives in a column that arrives with a migration.
 * If that migration has not been applied, the whole save fails on that column and
 * the pages and the copy would be lost for a project he is using right now. The
 * pages and the copy must land either way; only the page numbers wait for the
 * database. So: retry exactly once, and only when the failure is that column and
 * there is provenance to drop.
 *
 * This used to read the failure's sentence and look for the column name in it.
 * That could never work: the server sanitises database messages before they leave
 * it, so the column name was replaced with "That change was not saved." and the
 * retry never fired. The decision now comes from the code the server sends beside
 * the sentence, which sanitising does not touch.
 */
export const PROVENANCE_COLUMN = "field_sources";
/** The brochure page's own words, added with its own migration. */
export const PAGE_TEXT_COLUMN = "text";

export type WriteFailureShape = { code?: string | undefined; column?: string | undefined };

/** The machine-readable part of a failed write, whatever threw it. */
export function writeFailureOf(cause: unknown): WriteFailureShape {
  if (!cause || typeof cause !== "object") return {};
  const record = cause as { code?: unknown; column?: unknown };
  return {
    code: typeof record.code === "string" ? record.code : undefined,
    column: typeof record.column === "string" ? record.column : undefined,
  };
}

export function shouldRetryWithoutProvenance(
  failure: WriteFailureShape,
  hasProvenance: boolean,
): boolean {
  if (!hasProvenance) return false;
  return failure.code === "unknown_column" && failure.column === PROVENANCE_COLUMN;
}

/**
 * The same guard for the page's text.
 *
 * The column arrives with a migration too, and a project imported before it was applied
 * must still save its pages: the images are the brochure. The text is what lets a spread
 * be filled from the developer's own words later, so it is worth keeping - but never at
 * the cost of the pages themselves.
 */
export function shouldRetryWithoutPageText(
  failure: WriteFailureShape,
  hasPageText: boolean,
): boolean {
  if (!hasPageText) return false;
  return failure.code === "unknown_column" && failure.column === PAGE_TEXT_COLUMN;
}
