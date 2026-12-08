/**
 * The developer's fees and the company's discount rate, kept on the project.
 *
 * VAT and registration belong to the developer, the clubhouse fee to the
 * development, the annual discount rate to whoever is selling, so all four live on
 * the project's dossier and none of them on a buyer or an offer.
 *
 * A rate that was never set stays unset. The screen then shows the total without
 * that line, because a project that has never mentioned VAT must not print a
 * confident "VAT 0.00" as if someone had decided it.
 */
import {
  calculateOfferFinancialSummary,
  type OfferFinancialPolicy,
  type OfferFinancialSummary,
  type PaymentCalculation,
} from "@/lib/offer-engine";

/** A rate as the project stores it: a number, or null when nobody has set it. */
export type FinancialRate = number | null;

export type FinancialPolicyFields = {
  vat_percent: FinancialRate;
  registration_fee_percent: FinancialRate;
  clubhouse_fee: FinancialRate;
  annual_discount_rate_percent: FinancialRate;
};

export const UNSET_FINANCIAL_POLICY: FinancialPolicyFields = {
  vat_percent: null,
  registration_fee_percent: null,
  clubhouse_fee: null,
  annual_discount_rate_percent: null,
};

function rateOrNull(value: unknown): FinancialRate {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  if (!Number.isFinite(number) || number <= 0) return null;
  return number;
}

/** The policy a project's dossier holds, with anything missing or nonsense left unset. */
export function readFinancialPolicy(dossier: unknown): FinancialPolicyFields {
  const raw = (dossier as { financial_policy?: unknown } | null | undefined)?.financial_policy;
  const record = (raw ?? {}) as Record<string, unknown>;
  return {
    vat_percent: rateOrNull(record["vat_percent"]),
    registration_fee_percent: rateOrNull(record["registration_fee_percent"]),
    clubhouse_fee: rateOrNull(record["clubhouse_fee"]),
    annual_discount_rate_percent: rateOrNull(record["annual_discount_rate_percent"]),
  };
}

/** The dossier with this policy written, as the jsonb row the app stores it in. */
export function withFinancialPolicy(
  dossier: unknown,
  fields: FinancialPolicyFields,
): Record<string, unknown> {
  return {
    ...((dossier ?? {}) as Record<string, unknown>),
    financial_policy: {
      vat_percent: fields.vat_percent,
      registration_fee_percent: fields.registration_fee_percent,
      clubhouse_fee: fields.clubhouse_fee,
      annual_discount_rate_percent: fields.annual_discount_rate_percent,
    },
  };
}

/** The same policy in the shape the pricing engine takes. */
export function enginePolicy(fields: FinancialPolicyFields): OfferFinancialPolicy {
  return {
    vatPercent: fields.vat_percent ?? 0,
    registrationFeePercent: fields.registration_fee_percent ?? 0,
    clubhouseFee: fields.clubhouse_fee ?? 0,
    annualDiscountRatePercent: fields.annual_discount_rate_percent ?? 0,
  };
}

export type FinancialLine = {
  key: "vat" | "registration" | "clubhouse" | "gross" | "npv";
  label: string;
  amount: number;
};

/**
 * The totals block, line by line, with the lines a project never set left out.
 *
 * The gross total is always shown; a fee line appears only when its rate is set;
 * the net present value appears only when there is an annual rate to discount by.
 */
export function financialSummaryLines(
  summary: OfferFinancialSummary,
  fields: FinancialPolicyFields,
): FinancialLine[] {
  const lines: FinancialLine[] = [];
  if (fields.vat_percent !== null) {
    lines.push({ key: "vat", label: `VAT (${fields.vat_percent}%)`, amount: summary.vatAmount });
  }
  if (fields.registration_fee_percent !== null) {
    lines.push({
      key: "registration",
      label: `Registration (${fields.registration_fee_percent}%)`,
      amount: summary.registrationFeeAmount,
    });
  }
  if (fields.clubhouse_fee !== null) {
    lines.push({ key: "clubhouse", label: "Clubhouse", amount: summary.clubhouseFeeAmount });
  }
  lines.push({ key: "gross", label: "Total with fees", amount: summary.grossTotalWithFees });
  if (fields.annual_discount_rate_percent !== null) {
    lines.push({
      key: "npv",
      label: `Net present value at ${fields.annual_discount_rate_percent}% a year`,
      amount: summary.netPresentValue,
    });
  }
  return lines;
}

/** What the offer screen shows for one plan: the engine's summary plus the lines to print. */
export function offerFinancials(
  calculation: PaymentCalculation,
  fields: FinancialPolicyFields,
  referenceDateIso?: string,
): { summary: OfferFinancialSummary; lines: FinancialLine[] } {
  const summary = calculateOfferFinancialSummary(
    calculation,
    enginePolicy(fields),
    referenceDateIso,
  );
  return { summary, lines: financialSummaryLines(summary, fields) };
}
