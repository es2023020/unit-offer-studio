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

/**
 * The file types the project vault accepts.
 *
 * The bucket's own list lives in supabase/migrations/20261208020000_brochure_upload_size.sql
 * and this mirrors it, so the vault can refuse a file with a sentence instead of
 * letting storage answer 415 invalid_mime_type after the upload. Widen both
 * together, never one of them.
 */
export const VAULT_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
] as const;

/** What the vault card promises, in the same words the check enforces. */
export const VAULT_TYPE_HINT = `PDF, PNG, JPG, WEBP or SVG, up to ${MAX_UPLOAD_LABEL}`;

/** The names of the chosen files the bucket would refuse, in the order given. */
export function refusedByVaultType(files: Array<{ name: string; type: string }>): string[] {
  const allowed = new Set<string>(VAULT_MIME_TYPES);
  return files.filter((file) => !allowed.has(file.type)).map((file) => file.name);
}
