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
