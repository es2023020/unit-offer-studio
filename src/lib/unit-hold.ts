/**
 * A hold on a unit, set by a person and cleared by a person.
 *
 * Nothing sets a hold automatically: creating an offer never writes to a unit row.
 * The hold is stored in the columns the units table already has - who it is held
 * for and the offer it came from in reservation_note, the date in reserved_until,
 * and the person who set it in reserved_by - so no unit that exists today changes
 * and no schema change is needed.
 *
 * The note is written in one shape so it can be read back:
 *   Held for Claire Bennett · offer BADY-2026-0012
 * with the offer part present only when there is an offer number to record.
 */
import type { Unit } from "@/lib/workspace-store";

export type UnitHold = {
  heldFor: string;
  offerNumber: string;
  until: string;
};

const OFFER_SEPARATOR = " · offer ";

export function formatHoldNote(hold: Pick<UnitHold, "heldFor" | "offerNumber">): string {
  const heldFor = hold.heldFor.trim();
  const offerNumber = hold.offerNumber.trim();
  return offerNumber ? `Held for ${heldFor}${OFFER_SEPARATOR}${offerNumber}` : `Held for ${heldFor}`;
}

export function parseHoldNote(note: string | null | undefined): {
  heldFor: string;
  offerNumber: string;
} {
  const text = (note ?? "").trim();
  if (!text) return { heldFor: "", offerNumber: "" };
  const withoutPrefix = text.startsWith("Held for ") ? text.slice("Held for ".length) : text;
  const split = withoutPrefix.indexOf(OFFER_SEPARATOR);
  if (split === -1) return { heldFor: withoutPrefix.trim(), offerNumber: "" };
  return {
    heldFor: withoutPrefix.slice(0, split).trim(),
    offerNumber: withoutPrefix.slice(split + OFFER_SEPARATOR.length).trim(),
  };
}

/** The hold on a unit, or null when it is not held. Every unit today reads null. */
export function readUnitHold(unit: Pick<Unit, "reservation_note" | "reserved_until">): UnitHold | null {
  const until = (unit.reserved_until ?? "").trim();
  const note = (unit.reservation_note ?? "").trim();
  if (!until && !note) return null;
  const parsed = parseHoldNote(note);
  return { heldFor: parsed.heldFor, offerNumber: parsed.offerNumber, until };
}

/** "Held for Claire Bennett until 7 Jan 2027", or null when the unit is not held. */
export function holdSummary(
  unit: Pick<Unit, "reservation_note" | "reserved_until">,
  format: (iso: string) => string = (iso) => iso,
): string | null {
  const hold = readUnitHold(unit);
  if (!hold) return null;
  const who = hold.heldFor || "a client";
  const offer = hold.offerNumber ? ` · offer ${hold.offerNumber}` : "";
  return hold.until ? `Held for ${who} until ${format(hold.until)}${offer}` : `Held for ${who}${offer}`;
}

/** What the offer builder says when it picks a held unit. It never blocks. */
export function offerBuilderHoldLine(
  unit: Pick<Unit, "reservation_note" | "reserved_until">,
  format: (iso: string) => string = (iso) => iso,
): string | null {
  const summary = holdSummary(unit, format);
  return summary ? `${summary}. You can still prepare this offer.` : null;
}
