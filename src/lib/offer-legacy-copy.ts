/**
 * The invented copy that is already saved in real projects.
 *
 * b4a3d97 stopped a new project's dossier from starting with invented claims, but
 * dossiers created before it still hold them in the database, and blanking the
 * template cannot reach stored rows. A live export printed "Vespera Grand Hotel &
 * Residences", "22+ years", "18,500+ homes", "98% on-schedule", hotline 19840 and
 * a placeholder website, all from a dossier saved weeks earlier.
 *
 * So the known inventions are stripped when the document is built, whatever the
 * database holds. This is a list of exact strings and numbers the old template
 * invented - not a general filter - so real content an admin typed is untouched.
 */

const INVENTED_STRINGS = [
  "vespera grand hotel & residences",
  "www.northline-developments.example",
  "www.developer.example",
  "signature hospitality partner",
  "master dressing suite",
  "78% landscaped open spaces, water features & shaded pedestrian walkways",
  "direct underground resident parking & dedicated service cores",
  "integrated mixed-use destination with hospitality, offices & dining",
  "international airport",
  "central business district",
  "harbor grand mall",
  "waterfront cultural promenade",
  "every residential cluster opens onto shaded courtyards, wellness loops, hospitality privileges, and daily convenience venues just steps from your lobby.",
  "adjacent to the west harbor civic park and marina boulevard linear gardens.",
  "gate 1 & gate 2 — direct access to harbor boulevard (north axis)",
  "gate 3 — east ring expressway residential arrival lane",
  "gate 4 — dedicated hospitality & retail service entry (south avenue)",
];

/**
 * Brand names, domains and numbers that only the old template produced. These are
 * matched anywhere in a string: a saved dossier held the brand inside a title
 * ("Vespera Grand Hotel & Residences Serviced Residences") and inside a sentence,
 * so exact matching let both through and page 22 kept printing an invented hotel.
 * Place names and whole sentences stay exact, because a real project may write
 * "Cairo International Airport" and that is the admin's own words.
 */
const INVENTED_SUBSTRINGS = [
  "vespera grand hotel & residences",
  "northline-developments.example",
  "developer.example",
];

const INVENTED_HOTLINES = new Set(["19840"]);
const INVENTED_HEADLINES = [/^elevated waterfront living in /i, /^crafted living at /i];

const INVENTED_TRACK_RECORD = [
  { metric: "22+", label: "Years of development track record" },
  { metric: "14", label: "Completed master-planned communities" },
  { metric: "18,500+", label: "Homes & commercial units delivered" },
  { metric: "98%", label: "On-schedule handover record" },
];

export function isInventedText(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  if (INVENTED_STRINGS.includes(lower)) return true;
  if (INVENTED_SUBSTRINGS.some((needle) => lower.includes(needle))) return true;
  if (INVENTED_HOTLINES.has(lower)) return true;
  return INVENTED_HEADLINES.some((pattern) => pattern.test(text));
}

/**
 * The dossier with the old template's inventions removed, and nothing else.
 *
 * Returns a copy: strings that match are blanked, lists lose their invented
 * entries, and the track record loses the four invented cards even when they have
 * been saved with different wording around them.
 */
export function stripInventedCopy<T extends Record<string, unknown>>(dossier: T): T {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(dossier)) {
    if (typeof value === "string") {
      clean[key] = isInventedText(value) ? "" : value;
      continue;
    }
    if (Array.isArray(value)) {
      clean[key] = value.filter((item) => {
        if (typeof item === "string") return !isInventedText(item);
        if (item && typeof item === "object") {
          const record = item as Record<string, unknown>;
          const metric = String(record["metric"] ?? "").trim();
          const label = String(record["label"] ?? "").trim();
          const invented = INVENTED_TRACK_RECORD.some(
            (entry) => entry.metric === metric && entry.label === label,
          );
          if (invented) return false;
          const name = String(record["name"] ?? "");
          if (name && isInventedText(name)) return false;
          return true;
        }
        return true;
      });
      continue;
    }
    clean[key] = value;
  }
  return clean as T;
}
