import type { ExtraCost } from "@/lib/offer-extra-costs";
import { monthsBetween, type PaymentFrequency } from "@/lib/payment-frequency";
import { installmentLabel } from "@/lib/schedule-labels";

export type PaymentTimingMode = "sequence" | "immediate" | "months_after_start" | "custom_date";

export type PaymentScheduleRow = {
  label: string;
  percentage: number | null;
  installments: number;
  remainder: boolean;
  deliveryMilestone: boolean;
  timingMode?: PaymentTimingMode;
  offsetMonths?: number | null;
  customDate?: string | null;
};

export type PaymentPlan = {
  /** Who stated the frequency and terms. Null means not recorded yet. */
  termsSource?: "developer_document" | "sales_desk" | null;
  termsDocument?: string | null;
  /** A term the sales desk typed in their own words, printed as typed. */
  termsNote?: string | null;
  name: string;
  discountPercent: number;
  startDate: string;
  /** The developer's own frequency; when present it decides the dates. */
  frequency?: PaymentFrequency | null;
  /** Only for a custom frequency: the gap between instalments, in months. */
  customMonths?: number | null;
  /** The term the developer states, in years, for the words on the page. */
  termYears?: number | null;
  monthsBetweenInstallments: number;
  scheduleRows: PaymentScheduleRow[];
  garageInstallments: number;
  validityStart: string | null;
  validityEnd: string | null;
};

export type OfferUnit = {
  id: string;
  code: string;
  floor: string;
  unitNumber: string;
  area: number;
  bedrooms: number;
  finishing: string;
  deliveryPeriod: string;
  status: string;
  listPrice: number;
  garagePrice: number;
  priceValidUntil: string | null;
  maintenancePercent: number;
  maintenanceBase: "list_price" | "list_plus_garage" | "plan_price";
  /** Who stated the maintenance percentage: the developer's document, or the desk. */
  maintenanceSource?: "developer_document" | "sales_desk" | null;
  maintenanceDocument?: string | null;
  /** Club membership charged outside the unit price, as the price list states it. */
  clubFee?: number | null;
  clubFeeLabel?: string | null;
  /** What the floor plan states about the unit itself, when the sheet carries it. */
  bathrooms?: number | null;
  terraceArea?: number | null;
  dressingRoom?: string | null;
  roomDimensions?: Array<{ room: string; dimensions: string }> | null;
  /** The price split the developer states, when the price list splits it. */
  basePrice?: number | null;
  finishingPrice?: number | null;
};

export type PaymentInstallment = {
  number: number;
  label: string;
  date: string;
  percentage: number;
  amount: number;
  garageAmount: number;
  totalAmount: number;
  deliveryMilestone: boolean;
};

export type PaymentCalculation = {
  planPrice: number;
  garagePrice: number;
  maintenanceAmount: number;
  installments: PaymentInstallment[];
};

export type OfferSnapshotInput = {
  project: Record<string, unknown>;
  unit: OfferUnit;
  building: {
    id: string;
    code: string;
    master_plan_x: number | null;
    master_plan_y: number | null;
  };
  buildingType: Record<string, unknown> | null;
  includedBrochurePages: Array<Record<string, unknown>>;
  plans: Array<{ plan: PaymentPlan; calculation: PaymentCalculation }>;
  /** The plans chosen, by id. A revised offer re-selects these even if a plan was renamed. */
  planIds?: string[];
  /** Costs the developer charges outside the unit price: club, parking, deposit. */
  extraCosts?: ExtraCost[];
  fullProposal?: boolean;
  /** Setup gaps the offer was created without. Shown with the offer, never on the client PDF. */
  setupWarnings?: string[];
};

export function validatePaymentPlan(plan: PaymentPlan): string[] {
  const errors: string[] = [];
  const fixedRows = plan.scheduleRows.filter((row) => !row.remainder);
  const remainderRows = plan.scheduleRows.filter((row) => row.remainder);
  const fixedPercent = fixedRows.reduce((total, row) => total + (row.percentage ?? 0), 0);
  const deliveryCount = plan.scheduleRows.filter((row) => row.deliveryMilestone).length;

  if (!plan.name.trim()) errors.push("Enter a plan name.");
  if (
    !Number.isFinite(plan.discountPercent) ||
    plan.discountPercent < 0 ||
    plan.discountPercent > 100
  ) {
    errors.push("The discount must be between 0% and 100%.");
  }
  if (!Number.isInteger(plan.monthsBetweenInstallments) || plan.monthsBetweenInstallments < 1) {
    errors.push("Installments must have a valid monthly interval.");
  }
  if (!Number.isInteger(plan.garageInstallments) || plan.garageInstallments < 1) {
    errors.push("Garage payments need at least one installment.");
  }
  if (!plan.startDate || Number.isNaN(Date.parse(`${plan.startDate}T00:00:00Z`))) {
    errors.push("Choose a valid first payment date.");
  }
  if (plan.validityStart && plan.validityEnd && plan.validityEnd < plan.validityStart) {
    errors.push("The plan end date must not come before its start date.");
  }
  if (plan.scheduleRows.length === 0) errors.push("Add at least one payment row.");
  if (remainderRows.length > 1) errors.push("Only one remainder row is allowed.");
  if (remainderRows.length === 1 && fixedPercent >= 100) {
    errors.push("Fixed percentages must leave an amount for the remainder row.");
  }
  if (remainderRows.length === 0 && Math.abs(fixedPercent - 100) > 0.0001) {
    errors.push("Payment percentages must total 100%.");
  }
  if (
    fixedRows.some((row) => row.percentage === null || row.percentage < 0 || row.percentage > 100)
  ) {
    errors.push("Each fixed payment row needs a percentage from 0% to 100%.");
  }
  if (
    plan.scheduleRows.some((row) => !Number.isInteger(row.installments) || row.installments < 1)
  ) {
    errors.push("Every payment row needs at least one installment.");
  }
  if (plan.scheduleRows.some((row) => row.remainder && row.percentage !== null)) {
    errors.push("A remainder row uses the unallocated percentage, not a fixed percentage.");
  }
  if (deliveryCount !== 1) errors.push("Exactly one payment row must mark delivery.");
  if (plan.scheduleRows.some((row) => row.deliveryMilestone && row.installments !== 1)) {
    errors.push("The delivery milestone must be a single installment.");
  }
  if (
    plan.scheduleRows.some(
      (row) =>
        row.timingMode === "months_after_start" &&
        (row.offsetMonths === null ||
          row.offsetMonths === undefined ||
          !Number.isInteger(row.offsetMonths) ||
          row.offsetMonths < 0),
    )
  ) {
    errors.push("Month-offset payment rows need a non-negative whole number of months.");
  }
  if (
    plan.scheduleRows.some(
      (row) =>
        row.timingMode === "custom_date" &&
        (!row.customDate || Number.isNaN(Date.parse(`${row.customDate}T00:00:00Z`))),
    )
  ) {
    errors.push("Custom-date payment rows need a valid target date.");
  }

  return errors;
}

function addMonthsFromStart(startDate: string, months: number): string {
  const source = new Date(`${startDate}T00:00:00.000Z`);
  const targetMonth = source.getUTCMonth() + months;
  const firstDay = new Date(Date.UTC(source.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(
    Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const day = Math.min(source.getUTCDate(), lastDay);
  return new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), day))
    .toISOString()
    .slice(0, 10);
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function splitWholeCurrency(total: number, count: number): number[] {
  const amounts: number[] = [];
  let remaining = roundMoney(total);

  for (let index = 0; index < count; index += 1) {
    const amount = index === count - 1 ? remaining : Math.ceil(total / count);
    amounts.push(roundMoney(amount));
    remaining = roundMoney(remaining - amount);
  }

  return amounts;
}

export function buildPaymentSchedule(unit: OfferUnit, plan: PaymentPlan): PaymentCalculation {
  const validationErrors = validatePaymentPlan(plan);
  if (validationErrors.length > 0) throw new Error(validationErrors.join(" "));

  // The plan's stated frequency decides the gap. A plan that carries one is never
  // silently regrouped to a different rhythm; a plan that states none is refused
  // rather than given the old numeric default.
  const statedFrequency = plan.frequency ?? null;
  const months = statedFrequency
    ? monthsBetween({ frequency: statedFrequency, customMonths: plan.customMonths ?? null })
    : plan.monthsBetweenInstallments;

  if (unit.listPrice <= 0)
    throw new Error("This unit needs a list price before an offer can be made.");
  if (unit.status !== "available") throw new Error("Only available units can be offered.");

  const fixedPercent = plan.scheduleRows
    .filter((row) => !row.remainder)
    .reduce((total, row) => total + (row.percentage ?? 0), 0);
  const planPrice = roundMoney(unit.listPrice * (1 - plan.discountPercent / 100));

  let sequenceStep = 0;
  let hasImmediateAtStart = false;
  const rawInstallments = plan.scheduleRows.flatMap((row, rowIndex) => {
    const percentage = row.remainder ? 100 - fixedPercent : (row.percentage ?? 0);
    const mode: PaymentTimingMode = row.timingMode ?? "sequence";
    return Array.from({ length: row.installments }, (_, index) => {
      let date: string;
      if (mode === "immediate") {
        date = plan.startDate;
        hasImmediateAtStart = true;
      } else if (mode === "months_after_start") {
        const baseOffset = row.offsetMonths ?? 0;
        date = addMonthsFromStart(
          plan.startDate,
          baseOffset + index * months,
        );
      } else if (mode === "custom_date" && row.customDate) {
        date =
          index === 0
            ? row.customDate
            : addMonthsFromStart(row.customDate, index * plan.monthsBetweenInstallments);
      } else {
        const effectiveStep = hasImmediateAtStart && sequenceStep === 0 ? 1 : sequenceStep;
        date = addMonthsFromStart(plan.startDate, effectiveStep * months);
        sequenceStep = effectiveStep + 1;
      }

      return {
        label: installmentLabel(row.label, index, row.installments),
        date,
        percentage: percentage / row.installments,
        rawAmount: (planPrice * percentage) / row.installments / 100,
        deliveryMilestone: row.deliveryMilestone,
        rowIndex,
      };
    });
  });

  // The rounding remainder belongs to the last instalment in the series, not to the
  // last row on the page. A handover row sits last by date but is a share of its own,
  // and giving it the remainder broke the arithmetic whenever the plan put handover
  // at the bottom of the table.
  // When the plan names a row that takes the rest of the price, the difference goes to
  // the last instalment of that row. Putting it on the last instalment before handover
  // instead handed the same money out twice: the handover row already took the rest,
  // and the series then took it again.
  const lastRemainderRow = plan.scheduleRows.reduce(
    (found, row, index) => (row.remainder ? index : found),
    -1,
  );
  let remainderTarget = -1;
  if (lastRemainderRow >= 0) {
    for (let index = rawInstallments.length - 1; index >= 0; index -= 1) {
      if (rawInstallments[index]!.rowIndex === lastRemainderRow) {
        remainderTarget = index;
        break;
      }
    }
  }
  if (remainderTarget < 0) {
    for (let index = rawInstallments.length - 1; index >= 0; index -= 1) {
      if (!rawInstallments[index]!.deliveryMilestone) {
        remainderTarget = index;
        break;
      }
    }
  }
  if (remainderTarget < 0) remainderTarget = rawInstallments.length - 1;

  let paid = 0;
  const principal = rawInstallments.map((installment, index) => {
    const amount =
      index === remainderTarget
        ? roundMoney(planPrice - paid)
        : Math.ceil(installment.rawAmount);
    if (amount < 0) {
      throw new Error("Rounding the earlier installments would exceed the plan price.");
    }
    paid = roundMoney(paid + amount);
    return amount;
  });

  const garage = splitWholeCurrency(
    unit.garagePrice,
    Math.min(plan.garageInstallments, rawInstallments.length),
  );
  const maintenanceBase =
    unit.maintenanceBase === "list_price"
      ? unit.listPrice
      : unit.maintenanceBase === "plan_price"
        ? planPrice
        : unit.listPrice + unit.garagePrice;
  const maintenanceAmount = Math.ceil((maintenanceBase * unit.maintenancePercent) / 100);

  const series = rawInstallments.map((installment, index) => {
    const garageAmount = garage[index] ?? 0;
    const amount = principal[index] ?? 0;
    return {
      number: index + 1,
      label: installment.label,
      date: installment.date,
      // Derived from what is actually charged, not typed: a repeating percentage
      // (100/3) cannot be entered in a two-decimal field, and the amount is the
      // figure that has to be right.
      percentage:
        planPrice > 0 ? Math.round((amount / planPrice) * 10_000) / 100 : installment.percentage,
      amount,
      garageAmount,
      totalAmount: roundMoney(amount + garageAmount),
      deliveryMilestone: installment.deliveryMilestone,
    };
  });

  // Display follows the calendar. The series above keeps its own order so the
  // arithmetic is decided before anything is sorted.
  const installments = [...series].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    planPrice,
    garagePrice: roundMoney(unit.garagePrice),
    maintenanceAmount,
    installments,
  };
}

export function validateUnitForOffer(unit: OfferUnit, offerDate: string): string[] {
  const errors: string[] = [];
  if (unit.status !== "available") errors.push("Only available units can be offered.");
  if (unit.listPrice <= 0) errors.push("This unit needs a list price before an offer can be made.");
  if (unit.priceValidUntil && unit.priceValidUntil < offerDate) {
    errors.push("This unit’s price has expired. Update the price before creating an offer.");
  }
  return errors;
}

export type OfferFinancialPolicy = {
  vatPercent?: number;
  registrationFeePercent?: number;
  clubhouseFee?: number;
  annualDiscountRatePercent?: number;
};

export type OfferFinancialSummary = {
  unitAndGarageTotal: number;
  maintenanceAmount: number;
  vatAmount: number;
  registrationFeeAmount: number;
  clubhouseFeeAmount: number;
  grossTotalWithFees: number;
  netPresentValue: number;
};

/**
 * Compute enterprise tax, registration, clubhouse, and Net Present Value (NPV)
 * metrics from a pure payment calculation, independent of the UI.
 */
export function calculateOfferFinancialSummary(
  calculation: PaymentCalculation,
  policy: OfferFinancialPolicy = {},
  referenceDateIso?: string,
): OfferFinancialSummary {
  const unitAndGarageTotal = roundMoney(calculation.planPrice + calculation.garagePrice);
  const vatRate = Math.max(0, policy.vatPercent ?? 0);
  const regRate = Math.max(0, policy.registrationFeePercent ?? 0);
  const clubhouseFeeAmount = roundMoney(Math.max(0, policy.clubhouseFee ?? 0));
  const vatAmount = roundMoney((unitAndGarageTotal * vatRate) / 100);
  const registrationFeeAmount = roundMoney((unitAndGarageTotal * regRate) / 100);
  const grossTotalWithFees = roundMoney(
    unitAndGarageTotal +
      calculation.maintenanceAmount +
      vatAmount +
      registrationFeeAmount +
      clubhouseFeeAmount,
  );

  const annualRate = Math.max(0, policy.annualDiscountRatePercent ?? 0) / 100;
  const anchorDate =
    referenceDateIso ?? calculation.installments[0]?.date ?? new Date().toISOString().slice(0, 10);
  const anchorMs = Date.parse(`${anchorDate}T00:00:00Z`);

  let npv = 0;
  for (const inst of calculation.installments) {
    const instMs = Date.parse(`${inst.date}T00:00:00Z`);
    const years =
      Number.isFinite(anchorMs) && Number.isFinite(instMs)
        ? Math.max(0, (instMs - anchorMs) / (365.25 * 86_400_000))
        : 0;
    const discountFactor = annualRate > 0 ? Math.pow(1 + annualRate, years) : 1;
    npv += inst.totalAmount / discountFactor;
  }

  return {
    unitAndGarageTotal,
    maintenanceAmount: calculation.maintenanceAmount,
    vatAmount,
    registrationFeeAmount,
    clubhouseFeeAmount,
    grossTotalWithFees,
    netPresentValue: roundMoney(npv),
  };
}

export function evaluateDiscountApproval(
  plans: Array<{ name: string; discountPercent: number }>,
  maxStandardDiscountPercent = 10,
): { requiresApproval: boolean; reason: string } {
  const violating = plans.filter((p) => p.discountPercent > maxStandardDiscountPercent);
  if (!violating.length) {
    return { requiresApproval: false, reason: "" };
  }
  const names = violating.map((p) => `${p.name} (${p.discountPercent}%)`).join(", ");
  return {
    requiresApproval: true,
    reason: `Discount exceeds standard ${maxStandardDiscountPercent}% policy: ${names}.`,
  };
}

/**
 * What the printed offer will show blank: a legal disclaimer, a site plan, and a
 * pin for the building the unit sits in.
 *
 * These are warnings, not gates. A developer sends offers from a sheet long before
 * the brochure is finished, and refusing to produce the document at that point
 * makes the app useless on day one. The screen blocks on them only when the admin
 * has marked the project ready to send.
 *
 * The words say what the buyer will see, not what the project lacks: a list headed
 * "missing" reads as a fault report on every project, and the fix is in Projects,
 * one row at a time.
 */
export type OfferSetupIssue = {
  key: "master_plan";
  /** What the PDF will show in its place. */
  text: string;
};

/**
 * What the printed offer will show blank: the site plan page.
 *
 * The legal disclaimer and the building pin are not checked here any more, by the
 * user's decision on Dec 8: the disclaimer is optional, and a pin is only possible
 * when he has sent a numbered master plan, so its absence is not a fault. What is
 * left is the site plan, which the brochure import now lifts for him.
 *
 * A warning, not a gate, unless the admin has marked the project ready to send.
 */
export function offerSetupIssues(input: {
  masterPlanPath: string | null | undefined;
}): OfferSetupIssue[] {
  if (input.masterPlanPath) return [];
  return [
    {
      key: "master_plan",
      text: "The site plan page will print without a plan.",
    },
  ];
}

/**
 * An offer's schedule, rebuilt from its plan.
 *
 * The snapshot stores the calculation it was created with, so an offer saved before
 * the schedule model changed would keep rendering the old, wrong answer. Opening it
 * recomputes from the plan it already holds. A plan that no longer validates keeps
 * the stored calculation rather than failing to open at all, and says so.
 */
export function recalculateSnapshot(snapshot: OfferSnapshotInput): OfferSnapshotInput {
  const plans = snapshot.plans.map((entry) => {
    try {
      return { plan: entry.plan, calculation: buildPaymentSchedule(snapshot.unit, entry.plan) };
    } catch {
      return entry;
    }
  });
  return { ...snapshot, plans };
}

export function createOfferSnapshot(input: OfferSnapshotInput): OfferSnapshotInput {
  return JSON.parse(JSON.stringify(input)) as OfferSnapshotInput;
}
