/**
 * A dossier holds only what the admin entered.
 *
 * The template that filled a new project's dossier carried invented claims: a
 * waterfront headline, a named hotel brand, four track-record numbers, a hotel
 * room count, gate names, a neighbouring park. Any page the admin did not
 * overwrite shipped that to a client as fact about their own project.
 *
 * So the template is treated as a shape, not as content: every string it carries
 * is blanked, every list emptied, every number zeroed - except the values that
 * come from the project record itself.
 */
export type DossierLike = Record<string, unknown>;

const FACT_KEYS = new Set(["hotline", "disclaimer"]);

export function withOnlyEnteredFacts<T extends DossierLike>(
  template: T,
  facts: Partial<Record<keyof T & string, unknown>> = {},
): T {
  const blanked: DossierLike = {};
  for (const [key, value] of Object.entries(template)) {
    if (key in facts) {
      blanked[key] = facts[key];
      continue;
    }
    if (FACT_KEYS.has(key)) {
      blanked[key] = value;
      continue;
    }
    if (typeof value === "string") blanked[key] = "";
    else if (Array.isArray(value)) blanked[key] = [];
    else if (typeof value === "number") blanked[key] = 0;
    else if (typeof value === "boolean") blanked[key] = false;
    else blanked[key] = value === undefined ? null : value;
  }
  return blanked as T;
}

/** Text the document can print for a field, or a stated gap. */
export function textOrGap(value: unknown, gap = "Not provided"): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text || gap;
}
