/**
 * Costs the developer charges that are not part of the unit price.
 *
 * A club membership of 320,000 EGP had nowhere to go: the document could only show
 * what was inside the payment schedule, so a real cost either vanished or looked
 * like it was included. These are carried separately and printed with a line that
 * says so, and they are never added to the schedule or the plan price.
 */

export type ExtraCost = {
  label: string;
  amount: number;
  /** Anything the developer says about when or how it is paid. */
  note?: string | null;
};

export const EXTRA_COST_PRESETS = ["Club membership", "Maintenance deposit", "Parking"] as const;

export function normaliseExtraCosts(input: unknown): ExtraCost[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((item) => {
      const record = (item ?? {}) as Record<string, unknown>;
      const label = typeof record["label"] === "string" ? record["label"].trim() : "";
      const raw = record["amount"];
      const amount = typeof raw === "number" ? raw : Number(raw);
      const note = typeof record["note"] === "string" ? record["note"].trim() : "";
      return { label, amount: Number.isFinite(amount) ? amount : 0, note };
    })
    .filter((cost) => cost.label && cost.amount > 0);
}

export function totalExtraCosts(costs: ExtraCost[]): number {
  return costs.reduce((total, cost) => total + cost.amount, 0);
}

/** The heading and the sentence that must sit beside the figures. */
export function extraCostsCaption(): string {
  return "Charged separately by the developer. Not included in the unit price or the payment schedule above.";
}

/** The computed lines that already own a number on the price page. */
export type ExtraCostOwners = { club: number; maintenance: number };

export type ExtraCostOwnerKey = keyof ExtraCostOwners;

/**
 * Which computed line a typed cost belongs to, if any.
 *
 * The club membership and the maintenance deposit are printed from the unit's own
 * record. A row typed under either name is the same charge said a second time, and
 * the page states each number once.
 */
export function extraCostOwner(label: string): ExtraCostOwnerKey | null {
  const text = (label ?? "").toLowerCase();
  if (/\bclub\b/.test(text)) return "club";
  if (/maintenance|deposit/.test(text)) return "maintenance";
  return null;
}

export type ExtraCostSplit = { printed: ExtraCost[]; duplicated: ExtraCost[] };

/**
 * The typed rows the page prints, and the ones a computed line already owns.
 *
 * A concept the page prints is owned by its computed line even when the amounts
 * differ: printing both would put two club memberships on one page with no way to
 * tell which is charged. The operator sees the difference on the offer screen,
 * where the row is flagged, and the document stays unambiguous.
 */
export function splitExtraCosts(costs: ExtraCost[], owners: ExtraCostOwners): ExtraCostSplit {
  const printed: ExtraCost[] = [];
  const duplicated: ExtraCost[] = [];
  for (const cost of costs) {
    const owner = extraCostOwner(cost.label);
    if (owner && owners[owner] > 0) duplicated.push(cost);
    else printed.push(cost);
  }
  return { printed, duplicated };
}
