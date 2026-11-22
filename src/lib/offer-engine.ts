export type PaymentScheduleRow = {
  label: string;
  percentage: number | null;
  installments: number;
  remainder: boolean;
  deliveryMilestone: boolean;
};

export type PaymentPlan = {
  name: string;
  discountPercent: number;
  startDate: string;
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
  maintenanceBase: "list_price" | "list_plus_garage";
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
};

export function validatePaymentPlan(plan: PaymentPlan): string[] {
  const errors: string[] = [];
  const fixedRows = plan.scheduleRows.filter((row) => !row.remainder);
  const remainderRows = plan.scheduleRows.filter((row) => row.remainder);
  const fixedPercent = fixedRows.reduce((total, row) => total + (row.percentage ?? 0), 0);
  const deliveryCount = plan.scheduleRows.filter((row) => row.deliveryMilestone).length;

  if (!plan.name.trim()) errors.push("Enter a plan name.");
  if (!Number.isFinite(plan.discountPercent) || plan.discountPercent < 0 || plan.discountPercent > 100) {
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
  if (fixedRows.some((row) => row.percentage === null || row.percentage < 0 || row.percentage > 100)) {
    errors.push("Each fixed payment row needs a percentage from 0% to 100%.");
  }
  if (plan.scheduleRows.some((row) => !Number.isInteger(row.installments) || row.installments < 1)) {
    errors.push("Every payment row needs at least one installment.");
  }
  if (plan.scheduleRows.some((row) => row.remainder && row.percentage !== null)) {
    errors.push("A remainder row uses the unallocated percentage, not a fixed percentage.");
  }
  if (deliveryCount !== 1) errors.push("Exactly one payment row must mark delivery.");
  if (plan.scheduleRows.some((row) => row.deliveryMilestone && row.installments !== 1)) {
    errors.push("The delivery milestone must be a single installment.");
  }

  return errors;
}

function addMonthsFromStart(startDate: string, months: number): string {
  const source = new Date(`${startDate}T00:00:00.000Z`);
  const targetMonth = source.getUTCMonth() + months;
  const firstDay = new Date(Date.UTC(source.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0)).getUTCDate();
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

  if (unit.listPrice <= 0) throw new Error("This unit needs a list price before an offer can be made.");
  if (unit.status !== "available") throw new Error("Only available units can be offered.");

  const fixedPercent = plan.scheduleRows
    .filter((row) => !row.remainder)
    .reduce((total, row) => total + (row.percentage ?? 0), 0);
  const planPrice = roundMoney(unit.listPrice * (1 - plan.discountPercent / 100));
  const rawInstallments = plan.scheduleRows.flatMap((row) => {
    const percentage = row.remainder ? 100 - fixedPercent : (row.percentage ?? 0);
    return Array.from({ length: row.installments }, (_, index) => ({
      label: row.installments > 1 ? `${row.label} ${index + 1}/${row.installments}` : row.label,
      percentage: percentage / row.installments,
      rawAmount: (planPrice * percentage) / row.installments / 100,
      deliveryMilestone: row.deliveryMilestone,
    }));
  });

  let paid = 0;
  const principal = rawInstallments.map((installment, index) => {
    const amount = index === rawInstallments.length - 1
      ? roundMoney(planPrice - paid)
      : Math.ceil(installment.rawAmount);
    if (amount < 0) {
      throw new Error("Rounding the earlier installments would exceed the plan price.");
    }
    paid = roundMoney(paid + amount);
    return amount;
  });

  const garage = splitWholeCurrency(unit.garagePrice, Math.min(plan.garageInstallments, rawInstallments.length));
  const maintenanceBase = unit.maintenanceBase === "list_price"
    ? unit.listPrice
    : unit.listPrice + unit.garagePrice;
  const maintenanceAmount = Math.ceil((maintenanceBase * unit.maintenancePercent) / 100);

  const installments = rawInstallments.map((installment, index) => {
    const garageAmount = garage[index] ?? 0;
    return {
      number: index + 1,
      label: installment.label,
      date: addMonthsFromStart(plan.startDate, index * plan.monthsBetweenInstallments),
      percentage: installment.percentage,
      amount: principal[index] ?? 0,
      garageAmount,
      totalAmount: roundMoney((principal[index] ?? 0) + garageAmount),
      deliveryMilestone: installment.deliveryMilestone,
    };
  });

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

export function createOfferSnapshot(input: OfferSnapshotInput): OfferSnapshotInput {
  if (input.building.master_plan_x === null || input.building.master_plan_y === null) {
    throw new Error("Set this building’s pin on the master plan before creating an offer.");
  }
  if (!input.project["master_plan_path"]) {
    throw new Error("Upload a master plan before creating an offer.");
  }
  return JSON.parse(JSON.stringify(input)) as OfferSnapshotInput;
}