/**
 * How a unit's size and bedroom count are printed.
 *
 * A sheet that gives no bedroom count for a villa, townhouse, office or family home
 * is not saying "0 bedrooms": it is saying nothing. 794 of the 2,103 Palm Hills units
 * have no count, so printing "0 bed" would put a wrong fact on a client's offer.
 */
export function bedroomsValue(bedrooms: number | null | undefined): string {
  return typeof bedrooms === "number" && bedrooms > 0 ? String(bedrooms) : "";
}

/** "145 m² · 3 bed", or just "145 m²" when the count is not stated. */
export function layoutFact(area: number | string, bedrooms: number | null | undefined): string {
  const beds = bedroomsValue(bedrooms);
  return beds ? `${area} m² · ${beds} bed` : `${area} m²`;
}

/** The units list wording: "145 m² · 3 bd", or just "145 m²". */
export function unitListFact(area: number | string, bedrooms: number | null | undefined): string {
  const beds = bedroomsValue(bedrooms);
  return beds ? `${area} m² · ${beds} bd` : `${area} m²`;
}
