/**
 * Whether a brochure save that failed should be retried without the provenance.
 *
 * The page each value came from lives in a column that arrives with a migration.
 * If that migration has not been applied yet, the whole save used to fail with the
 * database's column error, which would have broken the import for a project he is
 * using right now. The pages and the copy must land either way; only the page
 * numbers wait for the database. So: retry exactly once, and only when the
 * failure names that column and there is provenance to drop.
 */
export function shouldRetryWithoutProvenance(message: string, hasProvenance: boolean): boolean {
  if (!hasProvenance) return false;
  return /field_sources/i.test(message);
}
