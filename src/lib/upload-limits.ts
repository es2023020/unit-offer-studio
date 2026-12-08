/**
 * How large an upload may be.
 *
 * A brochure is a print-ready PDF and they run to tens of megabytes, so the
 * old 50 MB ceiling in the browser refused real brochures before anything was
 * sent. The number here matches the bucket's own limit
 * (supabase/migrations/20261208020000_brochure_upload_size.sql): the browser
 * refuses what storage would refuse, and nothing larger.
 *
 * The project's global storage limit sits above the bucket. If it is lower than
 * this number, storage is the one that refuses, and its message is the one the
 * uploader sees.
 */
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export const MAX_UPLOAD_LABEL = "200 MB";

export function tooLarge(files: Array<{ size: number }>): boolean {
  return files.some((file) => file.size > MAX_UPLOAD_BYTES);
}
