/**
 * Copy a project was seeded with, recognised at build time.
 *
 * Every project created before the template was blanked carries the sample copy in
 * its dossier: a hotel brand, 220 hotel rooms, a Technogym studio, a developer with
 * a 22+ year record. Blanking the template stopped new projects from starting with
 * it, but the rows already saved still hold it, and an offer snapshot freezes it.
 *
 * So the build compares each stored value against the template's own value for that
 * project and treats a match as unsourced. Nothing is deleted from anyone's data: the
 * moment an operator types real content over a field it stops matching and starts
 * printing.
 */
import { stripInventedCopy } from "@/lib/offer-legacy-copy";
import { templateDossierContent } from "@/lib/workspace-store";

export type DossierProject = {
  name: string;
  developer_name?: string;
  location?: string;
  developer_phone?: string;
  developer_email?: string;
  disclaimer?: string;
};

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) if (!sameValue(left[key], right[key])) return false;
    return true;
  }
  return false;
}

function blankLike(value: unknown): unknown {
  if (typeof value === "string") return "";
  if (Array.isArray(value)) return [];
  if (typeof value === "number") return 0;
  if (typeof value === "boolean") return false;
  return null;
}

/** The keys whose stored value is still exactly the template's invented copy. */
export function unsourcedDossierKeys(
  dossier: Record<string, unknown>,
  project: DossierProject,
): string[] {
  const template = templateDossierContent(project) as unknown as Record<string, unknown>;
  // A value the project record itself supplies is the operator's, even when the
  // template would have written the same thing.
  const fromRecord: Record<string, unknown> = {
    hotline: project.developer_phone?.trim() || null,
    access_disclaimer: project.disclaimer?.trim() || null,
  };
  return Object.keys(dossier).filter((key) => {
    const supplied = fromRecord[key];
    if (typeof supplied === "string" && supplied && dossier[key] === supplied) return false;
    if (!(key in template)) return false;
    const stored = dossier[key];
    if (stored === null || stored === undefined) return false;
    if (typeof stored === "string" && !stored.trim()) return false;
    if (Array.isArray(stored) && stored.length === 0) return false;
    if (typeof stored === "number" && stored === 0) return false;
    return sameValue(stored, template[key]);
  });
}

/**
 * Arrays are compared item by item, because an earlier strip may already have removed
 * one seeded item from a list: the remaining items are still the template's, and a
 * whole-array comparison would let them through.
 */
export function stripTemplateItems(value: unknown, templateValue: unknown): unknown {
  if (!Array.isArray(value) || !Array.isArray(templateValue)) return value;
  return value.filter(
    (item) => !templateValue.some((templateItem) => sameValue(item, templateItem)),
  );
}

/** The dossier with the seeded copy removed, and nothing else touched. */
export function stripTemplateCopy<T extends Record<string, unknown>>(
  dossier: T,
  project: DossierProject,
): T {
  const seeded = new Set(unsourcedDossierKeys(dossier, project));
  const template = templateDossierContent(project) as unknown as Record<string, unknown>;
  const clean: Record<string, unknown> = { ...dossier };
  for (const key of seeded) clean[key] = blankLike(clean[key]);
  // Arrays that were partly cleaned before: drop the template's own items and blank
  // the key only when nothing the operator wrote is left.
  for (const [key, value] of Object.entries(dossier)) {
    if (!Array.isArray(value) || !(key in template)) continue;
    const kept = stripTemplateItems(value, template[key]);
    if (Array.isArray(kept) && kept.length !== value.length) {
      clean[key] = kept.length ? kept : [];
    }
  }
  return clean as T;
}

/**
 * The dossier as it may be printed or shown: known inventions removed, then copy the
 * project was seeded with blanked. The PDF and the on-screen preview both read through
 * this, so a template value cannot survive in one of them and print in the other.
 */
export function printableDossier(project: Record<string, unknown>): Record<string, unknown> {
  const raw = project["proposal_dossier"];
  if (!raw || typeof raw !== "object") return {};
  const invented = stripInventedCopy(raw as Record<string, unknown>);
  return stripTemplateCopy(invented, project as never) as Record<string, unknown>;
}
