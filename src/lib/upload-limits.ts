/**
 * How large a single upload may be: 50 MB, which is his decision and the
 * project's storage limit. A brochure larger than this is never uploaded whole;
 * it is parsed in the browser and only the pieces it yields are uploaded, each
 * far below this ceiling. The number here matches the bucket's own limit
 * (supabase/migrations/20261208020000_brochure_upload_size.sql) so the browser
 * refuses exactly what storage would refuse.
 */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const MAX_UPLOAD_LABEL = "50 MB";

export function tooLarge(files: Array<{ size: number }>): boolean {
  return files.some((file) => file.size > MAX_UPLOAD_BYTES);
}
