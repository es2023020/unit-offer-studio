import {
  IMPORT_FIELDS,
  normalizeHeader,
  suggestMapping,
  type ImportMapping,
} from "@/lib/unit-import";

/**
 * The columns a person confirmed the last time they imported a sheet.
 *
 * Every import used to start from detection again, so a sales team that renamed
 * "Typology" to bedrooms once had to do it on every sheet, every month. The mapping
 * is kept on the project, in the proposal dossier's jsonb (no schema change), because
 * the columns are the developer's own price-list vocabulary and they do not change
 * between imports of the same project.
 *
 * It is a starting point, never a cage: a remembered column that is not in this
 * file falls back to detection for that field alone.
 */
export const IMPORT_MAPPING_DOSSIER_KEY = "import_mapping";

export function readRememberedImportMapping(dossier: unknown): ImportMapping | null {
  const raw =
    dossier && typeof dossier === "object"
      ? (dossier as Record<string, unknown>)[IMPORT_MAPPING_DOSSIER_KEY]
      : null;
  if (!raw || typeof raw !== "object") return null;
  const entries = raw as Record<string, unknown>;
  const mapping = {} as ImportMapping;
  let found = false;
  for (const field of IMPORT_FIELDS) {
    const header = entries[field.key];
    if (typeof header === "string" && header.trim()) {
      mapping[field.key] = header;
      found = true;
    } else {
      mapping[field.key] = "";
    }
  }
  return found ? mapping : null;
}

/** The remembered mapping where its columns exist in this file, detection for the rest. */
export function mappingForHeaders(
  remembered: ImportMapping | null,
  headers: string[],
): ImportMapping {
  const suggested = suggestMapping(headers);
  if (!remembered) return suggested;
  const present = new Set(headers.map(normalizeHeader));
  const merged: ImportMapping = { ...suggested };
  for (const field of IMPORT_FIELDS) {
    const header = remembered[field.key];
    if (header && present.has(normalizeHeader(header))) merged[field.key] = header;
  }
  return merged;
}

/** The dossier with this mapping kept, ready for `projects.proposal_dossier`. */
export function withRememberedImportMapping(
  dossier: unknown,
  mapping: ImportMapping,
): Record<string, unknown> {
  const base =
    dossier && typeof dossier === "object" ? (dossier as Record<string, unknown>) : {};
  const saved: Record<string, string> = {};
  for (const field of IMPORT_FIELDS) {
    const header = mapping[field.key]?.trim();
    if (header) saved[field.key] = header;
  }
  return { ...base, [IMPORT_MAPPING_DOSSIER_KEY]: saved };
}
