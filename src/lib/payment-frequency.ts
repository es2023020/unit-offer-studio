/**
 * The developer's own payment frequency, carried as data.
 *
 * The app used to hold a single number - months between instalments - which is a
 * shape rather than a term. A plan that says "quarterly, 8 years" has to render
 * quarterly dates for eight years, and a plan whose source never states a
 * frequency must say so rather than have one chosen for it. Nothing here converts
 * one frequency into another.
 */

export type PaymentFrequency =
  | "monthly"
  | "quarterly"
  | "semi_annual"
  | "annual"
  | "custom"
  | "not_stated";

export const FREQUENCY_MONTHS: Record<Exclude<PaymentFrequency, "custom" | "not_stated">, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
};

export const FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  semi_annual: "Semi-annual",
  annual: "Annual",
  custom: "Custom",
  not_stated: "Not stated",
};

/** What a plan must carry for its schedule to be generated. */
export type FrequencyTerms = {
  frequency?: PaymentFrequency | null;
  /** Only for a custom frequency: the gap between instalments, in months. */
  customMonths?: number | null;
  /** Only for a custom frequency: the developer's own words for the term. */
  customLabel?: string | null;
};

/**
 * Months between instalments, or an error.
 *
 * A plan with no stated frequency is not quietly given the monthly default: the
 * schedule would then state dates the developer never agreed to.
 */
export function monthsBetween(terms: FrequencyTerms): number {
  const frequency = terms.frequency ?? "not_stated";
  if (frequency === "not_stated") {
    throw new Error(
      "This plan does not state how often instalments are due. Set the frequency before generating a schedule.",
    );
  }
  if (frequency === "custom") {
    const months = terms.customMonths ?? 0;
    if (!Number.isInteger(months) || months < 1) {
      throw new Error("A custom frequency needs the number of months between instalments.");
    }
    return months;
  }
  return FREQUENCY_MONTHS[frequency];
}

/** The terms in the developer's words, for the page beside the schedule. */
export function frequencyStatement(terms: FrequencyTerms & { termYears?: number | null }): string {
  const frequency = terms.frequency ?? "not_stated";
  if (frequency === "not_stated") return "Instalment frequency: not stated";
  const label =
    frequency === "custom"
      ? terms.customLabel?.trim() || `Every ${terms.customMonths ?? "?"} months`
      : FREQUENCY_LABELS[frequency];
  const term =
    typeof terms.termYears === "number" && terms.termYears > 0
      ? ` over ${terms.termYears} ${terms.termYears === 1 ? "year" : "years"}`
      : "";
  return `${label} instalments${term}`;
}

/**
 * The date of instalment `index` (0 = the first), counted from the contract date.
 *
 * Days clamp to the end of the target month: a contract on 31 January with
 * quarterly terms has its second instalment on 30 April, not 3 May and not an
 * invalid 31 April.
 */
export function installmentDate(contractDate: string, index: number, months: number): string {
  const base = new Date(`${contractDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) throw new Error("The contract date is not a valid date.");
  if (!Number.isInteger(index) || index < 0) throw new Error("Instalment index must be zero or more.");
  if (!Number.isInteger(months) || months < 1) throw new Error("The gap between instalments must be at least one month.");
  const targetMonth = base.getUTCMonth() + index * months;
  const year = base.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(base.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}
