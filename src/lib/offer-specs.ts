/**
 * What page 19 is allowed to print about a unit.
 *
 * Two defects came out of a real export. The typical-specifications table showed
 * the building type's standard area - 84 m² - beside a unit that is 118 m², because
 * the table listed the type's rows and never the unit's own. And the Dressing Room
 * cell printed the raw column value, so a boolean column rendered as "true".
 *
 * Both are formatting decisions about facts the data already holds, so they live
 * here, where they can be tested without a PDF.
 */

/** A column value as a person reads it: true is Yes, not "true". */
export function describeFeature(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "—";
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return "—";
    if (/^true$/i.test(text)) return "Yes";
    if (/^false$/i.test(text)) return "No";
    return text;
  }
  return "—";
}

export type SpecRow = [floor: string, area: string, beds: string];

/**
 * The specifications table: the unit's own row first, then the type's typical rows.
 *
 * The unit's row is what the client is being offered, so it is never a typical
 * figure from another floor. Rows for the unit's own floor are dropped from the
 * typical list rather than printed twice with two different areas.
 */
export function specificationRows(
  specs: Array<Record<string, unknown>>,
  unit: { floor?: string | null; area?: number | null; bedrooms?: number | null },
): SpecRow[] {
  const rows: SpecRow[] = [];
  const unitArea = typeof unit.area === "number" && unit.area > 0 ? unit.area : null;
  if (unitArea !== null) {
    rows.push([
      unit.floor?.trim() || "This unit",
      `${unitArea} m²`,
      unit.bedrooms !== null && unit.bedrooms !== undefined ? String(unit.bedrooms) : "—",
    ]);
  }
  const unitFloor = (unit.floor ?? "").trim().toLowerCase();
  for (const spec of specs) {
    const floor = String(spec["floor"] ?? "").trim();
    if (unitFloor && floor.toLowerCase() === unitFloor) continue;
    rows.push([
      floor || "Typical",
      spec["area"] !== undefined && spec["area"] !== null ? `${spec["area"]} m²` : "—",
      spec["bedrooms"] !== undefined && spec["bedrooms"] !== null ? String(spec["bedrooms"]) : "—",
    ]);
  }
  // No cap: the page breaks to a continuation instead of dropping published rows.
  return rows;
}
