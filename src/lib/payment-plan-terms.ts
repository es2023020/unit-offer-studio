import type { PaymentScheduleRow } from "@/lib/offer-engine";

/**
 * The payment plan as he states it: down payment, years, cadence, and any other term
 * in his own words. Everything else - how many instalments, when each falls, how the
 * money splits and how rounding lands - is worked out here.
 *
 * Nothing is invented. An empty field stays empty, a term he types is carried through
 * as typed, and a set of terms that cannot produce a plan is refused with one plain
 * sentence instead of a made-up schedule.
 */
export type PlanCadence = "monthly" | "quarterly" | "yearly";

export const CADENCE_MONTHS: Record<PlanCadence, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

export const CADENCE_LABEL: Record<PlanCadence, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export type PlanTermsInput = {
  /** Down payment as a percentage of the price, exactly as typed. */
  downPaymentPercent: string;
  /** Down payment as an amount of money, exactly as typed. */
  downPaymentAmount: string;
  /** How many years the instalments run for, exactly as typed. */
  years: string;
  cadence: PlanCadence | "";
  /**
   * The year the unit is handed over, when he states one. It marks which instalment
   * falls at handover; it never carries money of its own.
   */
  handoverYear: string;
  /** The first payment date, which the handover year is measured from. */
  startDate: string;
  /** Any other term, printed as he typed it. */
  extra: string;
};

export type DerivedPlanTerms = {
  downPaymentPercent: number;
  installmentCount: number;
  monthsBetween: number;
  cadence: PlanCadence;
  /**
   * The rows the store keeps: the down payment, the instalments before handover, the
   * handover payment itself, and the instalments after it. Whichever row comes last
   * takes the rounding, so the column adds up to the price.
   */
  rows: PaymentScheduleRow[];
  /** Which instalment falls at handover, counting from the first one after the down payment. */
  handoverInstalment: number;
  /** True when he named no handover year and the last instalment is the handover one. */
  handoverAssumed: boolean;
  /** His own words, unchanged. */
  extra: string;
  /** One line saying what was derived, for the preview and the plan's name. */
  summary: string;
};

export type PlanTermsResult =
  | { ok: true; terms: DerivedPlanTerms }
  | { ok: false; problem: string };

function toNumber(value: string): number | null {
  const trimmed = value.trim().replace(/,/g, "");
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Work out the plan from his four inputs.
 *
 * `unitPrice` is only needed when he states the down payment as an amount: the plan
 * itself stores a share of the price, because one project plan is used for units at
 * different prices, and an amount typed against one unit would be wrong on the next.
 * The derived percentage is shown to him, so what is stored is never a surprise.
 */
export function derivePlanTerms(
  input: PlanTermsInput,
  unitPrice: number | null,
): PlanTermsResult {
  const percentTyped = input.downPaymentPercent.trim();
  const amountTyped = input.downPaymentAmount.trim();
  if (percentTyped && amountTyped) {
    return {
      ok: false,
      problem: "Enter the down payment once: a percentage, or an amount.",
    };
  }

  let downPaymentPercent: number | null = null;
  if (percentTyped) {
    const percent = toNumber(percentTyped);
    if (percent === null || percent <= 0 || percent >= 100) {
      return { ok: false, problem: "The down payment percentage has to be above 0 and below 100." };
    }
    downPaymentPercent = roundPercent(percent);
  } else if (amountTyped) {
    const amount = toNumber(amountTyped);
    if (amount === null || amount <= 0) {
      return { ok: false, problem: "The down payment amount has to be above zero." };
    }
    if (unitPrice === null || unitPrice <= 0) {
      return {
        ok: false,
        problem: "Give the unit price to turn a down payment amount into a share of the price.",
      };
    }
    if (amount >= unitPrice) {
      return { ok: false, problem: "The down payment amount has to be below the unit price." };
    }
    downPaymentPercent = roundPercent((amount / unitPrice) * 100);
  }

  if (downPaymentPercent === null) {
    return { ok: false, problem: "Enter the down payment as a percentage or an amount." };
  }
  if (!input.cadence) {
    return { ok: false, problem: "Choose how often the instalments fall: monthly, quarterly or yearly." };
  }
  const cadence: PlanCadence = input.cadence;
  const years = toNumber(input.years);
  if (years === null || years <= 0) {
    return { ok: false, problem: "Enter how many years the instalments run for." };
  }
  const perYear = 12 / CADENCE_MONTHS[cadence];
  const installmentCount = Math.round(years * perYear);
  if (installmentCount < 1) {
    return { ok: false, problem: "Those terms come to less than one instalment." };
  }
  if (installmentCount > 240) {
    return { ok: false, problem: "Those terms come to more than 240 instalments; check the years." };
  }

  // The instalments are all the same size; the one that falls at handover is marked
  // as the delivery payment and carries no extra money of its own. Whatever rounding
  // is left goes on the last instalment of the plan, so the column adds up exactly.
  // Which instalment falls at handover. He gives a year, so the handover payment is
  // the last instalment that falls inside it; with no year given the last instalment
  // is the handover one, and the preview says so rather than leaving him to infer it.
  const handoverYearText = input.handoverYear.trim();
  let handoverInstalment = installmentCount;
  let handoverAssumed = true;
  if (handoverYearText) {
    const handoverYear = toNumber(handoverYearText);
    if (handoverYear === null || !Number.isInteger(handoverYear)) {
      return { ok: false, problem: "Enter the handover year as a whole year, such as 2029." };
    }
    const start = new Date(`${input.startDate}T00:00:00Z`);
    if (Number.isNaN(start.getTime())) {
      return { ok: false, problem: "Choose a valid first payment date before the handover year." };
    }
    const dates = Array.from({ length: installmentCount }, (_, index) =>
      addMonths(start, (index + 1) * CADENCE_MONTHS[cadence]),
    );
    const inYear = dates.reduce(
      (last, date, index) => (date.getUTCFullYear() === handoverYear ? index + 1 : last),
      0,
    );
    if (!inYear) {
      const firstYear = dates[0]!.getUTCFullYear();
      const lastYear = dates[dates.length - 1]!.getUTCFullYear();
      return {
        ok: false,
        problem: `The handover year has to fall inside the plan: its instalments run from ${firstYear} to ${lastYear}.`,
      };
    }
    handoverInstalment = inYear;
    handoverAssumed = false;
  }

  const perInstalment = roundPercent((100 - downPaymentPercent) / installmentCount);
  if (perInstalment <= 0) {
    return { ok: false, problem: "The down payment leaves nothing for the instalments." };
  }
  const beforeHandover = handoverInstalment - 1;
  const afterHandover = installmentCount - handoverInstalment;
  const seriesLabel = `${CADENCE_LABEL[input.cadence]} instalments`;
  const rows: PaymentScheduleRow[] = [
    {
      label: "Down payment",
      percentage: downPaymentPercent,
      installments: 1,
      remainder: false,
      deliveryMilestone: false,
      timingMode: "immediate",
    },
  ];
  if (beforeHandover > 0) {
    rows.push({
      label: seriesLabel,
      // A row states its own share of the price, not one instalment's share: the
      // engine divides it by the row's count. Writing one instalment's share here
      // left the remainder row holding eleven instalments' money in one payment.
      percentage: roundPercent(perInstalment * beforeHandover),
      installments: beforeHandover,
      remainder: false,
      deliveryMilestone: false,
    });
  }
  if (afterHandover === 0) {
    // The handover payment is the last one: it takes whatever the fixed shares left.
    rows.push({
      label: "On handover",
      percentage: null,
      installments: 1,
      remainder: true,
      deliveryMilestone: true,
    });
  } else {
    rows.push({
      label: "On handover",
      percentage: perInstalment,
      installments: 1,
      remainder: false,
      deliveryMilestone: true,
    });
    rows.push({
      label: seriesLabel,
      percentage: null,
      installments: afterHandover,
      remainder: true,
      deliveryMilestone: false,
    });
  }

  const yearsLabel = `${years}`;
  const down =
    amountTyped && unitPrice !== null
      ? `${amountTyped.trim()} (${downPaymentPercent}% of the price)`
      : `${downPaymentPercent}%`;

  return {
    ok: true,
    terms: {
      downPaymentPercent,
      installmentCount,
      monthsBetween: CADENCE_MONTHS[cadence],
      cadence,
      rows,
      handoverInstalment,
      handoverAssumed,
      extra: input.extra,
      // Which payment falls at handover is said in its own sentence, counted in the
      // same payments the schedule lists, rather than twice in two different counts.
      summary: `${down} down, then ${installmentCount} ${cadence} instalment${
        installmentCount === 1 ? "" : "s"
      } over ${yearsLabel} year${yearsLabel === "1" ? "" : "s"}`,
    },
  };
}

/** The cadence a gap between instalments means, when it is one of the three. */
export function cadenceFromMonths(months: number | undefined): PlanCadence | "" {
  if (months === 1) return "monthly";
  if (months === 3) return "quarterly";
  if (months === 12) return "yearly";
  return "";
}

/**
 * The terms a document states, ready for the form.
 *
 * When an import reads a down payment, a term in years and a cadence, the form is
 * filled the way he would fill it by hand and the schedule comes from the same
 * derivation. A document that only gives staged rows (10% on signing, 10% after
 * three months) has no such terms, and there the rows it states are used as they
 * are. Nothing is invented in either case.
 */
export function entryFromExtraction(
  extracted: {
    downPaymentPercent?: number | undefined;
    years?: number | undefined;
    monthsBetweenInstallments?: number | undefined;
    handoverYear?: number | undefined;
    extraTerm?: string | undefined;
  },
  unitPrice: number | null,
  startDate: string,
): { input: PlanTermsInput; terms: DerivedPlanTerms } | null {
  const cadence = cadenceFromMonths(extracted.monthsBetweenInstallments);
  if (
    typeof extracted.downPaymentPercent !== "number" ||
    typeof extracted.years !== "number" ||
    !cadence
  ) {
    return null;
  }
  const input: PlanTermsInput = {
    downPaymentPercent: String(extracted.downPaymentPercent),
    downPaymentAmount: "",
    years: String(extracted.years),
    cadence,
    handoverYear:
      typeof extracted.handoverYear === "number" ? String(extracted.handoverYear) : "",
    startDate,
    extra: extracted.extraTerm ?? "",
  };
  const result = derivePlanTerms(input, unitPrice);
  return result.ok ? { input, terms: result.terms } : null;
}

/** How an imported alternative is offered: its terms when it states them, else its name. */
export function importedPlanLabel(plan: {
  name?: string | undefined;
  downPaymentPercent?: number | undefined;
  years?: number | undefined;
  monthsBetweenInstallments?: number | undefined;
}): string {
  if (typeof plan.downPaymentPercent === "number" && typeof plan.years === "number") {
    const cadence = cadenceFromMonths(plan.monthsBetweenInstallments);
    return `${plan.downPaymentPercent}% down · ${plan.years} year${
      plan.years === 1 ? "" : "s"
    }${cadence ? ` ${cadence}` : ""}`;
  }
  return plan.name?.trim() || "Plan";
}

/** The plan's name when he has not written one: what the terms say, in one line. */
export function derivedPlanName(terms: DerivedPlanTerms): string {
  return `${terms.downPaymentPercent}% down · ${terms.installmentCount} ${terms.cadence}`;
}

/**
 * How rounding lands, in the words the preview and the offer use.
 *
 * The engine rounds each instalment to whole money and gives the difference to the
 * last instalment of the series, so the plan adds up to the price exactly. Saying so
 * on the page is what stops a buyer adding the column up and finding a penny missing.
 */
export function roundingNote(currency: string): string {
  return `Each instalment is rounded to the nearest ${currency}, and the last one carries the difference, so the schedule adds up to the price exactly.`;
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}
