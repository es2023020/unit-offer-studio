/**
 * The price as the developer splits it.
 *
 * Badya's price list states 12,489,000 base plus 3,882,217 finishing for this
 * unit, which is the 16,371,217 the offer quotes. A buyer comparing two offers
 * needs to know what part of the number is finishing, so the page prints the split
 * when the record holds one and the single figure when it does not. The split is
 * never computed from a percentage: if the two parts do not add up to the price on
 * the record, the page prints the price alone rather than two numbers that
 * contradict it.
 */

export type PriceSplit = { base: number; finishing: number; total: number };

export function priceBreakdown(unit: {
  listPrice?: number | null;
  basePrice?: number | null;
  finishingPrice?: number | null;
}): PriceSplit | null {
  const base = typeof unit.basePrice === "number" && unit.basePrice > 0 ? unit.basePrice : null;
  const finishing =
    typeof unit.finishingPrice === "number" && unit.finishingPrice > 0 ? unit.finishingPrice : null;
  const total = typeof unit.listPrice === "number" ? unit.listPrice : 0;
  if (base === null || finishing === null) return null;
  if (Math.abs(base + finishing - total) > 1) return null;
  return { base, finishing, total };
}
