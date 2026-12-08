/**
 * How long an offer stands, and why.
 *
 * A unit with no "price valid until" gave every offer a silent 30 days: the date
 * was filled in for the operator, the screen did not say where it came from, and
 * changing the offer date left the old expiry behind. The default now comes from
 * the workspace setting, it follows the offer date, and the screen says so in
 * words the operator can act on.
 */
export const FALLBACK_VALIDITY_DAYS = 30;

export type OfferValidityInput = {
  offerDate: string;
  unitPriceValidUntil?: string | null;
  defaultDays?: number | null;
};

export function offerValidityDays(defaultDays?: number | null): number {
  const days = Number(defaultDays);
  return Number.isFinite(days) && days > 0 ? Math.round(days) : FALLBACK_VALIDITY_DAYS;
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate.slice(0, 10);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The date the field starts on: the unit's own price validity, else the default span. */
export function offerValidUntilDefault(input: OfferValidityInput): string {
  const cap = (input.unitPriceValidUntil ?? "").slice(0, 10);
  if (cap) return cap;
  return addDays(input.offerDate, offerValidityDays(input.defaultDays));
}

/** What the screen says beside the field, naming the date and where it came from. */
export function offerValidityHint(input: OfferValidityInput): string {
  const cap = (input.unitPriceValidUntil ?? "").slice(0, 10);
  if (cap) {
    return `This unit's price is only held until ${cap}, so the offer cannot run past it.`;
  }
  const days = offerValidityDays(input.defaultDays);
  const date = offerValidUntilDefault(input);
  return `This unit has no price valid until, so the offer is dated ${days} days after the offer date (${date}). Pick any date here; it moves with the offer date until you change it, and it can never run past the unit's price validity once the unit has one.`;
}
