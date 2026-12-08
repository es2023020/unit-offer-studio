// @vitest-environment node
/**
 * The developer's fees and the company's discount rate.
 *
 * Read from the shape the app stores: a project's proposal_dossier is jsonb, so the
 * policy is read back out of a plain object and must survive that round trip. The
 * rule under test is that a rate nobody set stays unset, so no screen prints a
 * confident zero.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  enginePolicy,
  financialSummaryLines,
  offerFinancials,
  readFinancialPolicy,
  withFinancialPolicy,
} from "@/lib/offer-financial-policy";
import type { PaymentCalculation } from "@/lib/offer-engine";

const calculation = {
  planPrice: 16_000_000,
  garagePrice: 350_000,
  maintenanceAmount: 1_280_000,
  installments: [
    { date: "2026-12-08", totalAmount: 4_000_000 },
    { date: "2027-12-08", totalAmount: 4_000_000 },
  ],
} as unknown as PaymentCalculation;

describe("the policy a project stores", () => {
  it("reads back what the dossier holds, through the jsonb round trip", () => {
    const dossier = withFinancialPolicy(
      { hotline: "19840" },
      {
        vat_percent: 14,
        registration_fee_percent: 1,
        clubhouse_fee: 250_000,
        annual_discount_rate_percent: 12,
      },
    );
    const stored = JSON.parse(JSON.stringify(dossier)) as Record<string, unknown>;
    const policy = readFinancialPolicy(stored);
    expect(policy.vat_percent).toBe(14);
    expect(policy.registration_fee_percent).toBe(1);
    expect(policy.clubhouse_fee).toBe(250_000);
    expect(policy.annual_discount_rate_percent).toBe(12);
    expect(stored["hotline"]).toBe("19840");
  });

  it("leaves a rate unset when it is missing, blank, zero or nonsense", () => {
    const policy = readFinancialPolicy({
      financial_policy: {
        vat_percent: "",
        registration_fee_percent: -2,
        clubhouse_fee: "0",
        annual_discount_rate_percent: "twelve",
      },
    });
    expect(policy).toEqual({
      vat_percent: null,
      registration_fee_percent: null,
      clubhouse_fee: null,
      annual_discount_rate_percent: null,
    });
    expect(readFinancialPolicy({})).toEqual({
      vat_percent: null,
      registration_fee_percent: null,
      clubhouse_fee: null,
      annual_discount_rate_percent: null,
    });
  });

  it("accepts a number typed into the panel as text", () => {
    const policy = readFinancialPolicy({ financial_policy: { vat_percent: "14" } });
    expect(policy.vat_percent).toBe(14);
  });
});

describe("the totals block", () => {
  const all = {
    vat_percent: 14,
    registration_fee_percent: 1,
    clubhouse_fee: 250_000,
    annual_discount_rate_percent: 12,
  };

  it("adds VAT, registration and the clubhouse onto the unit price", () => {
    const { summary } = offerFinancials(calculation, all, "2026-12-08");
    const base = 16_000_000 + 350_000;
    expect(summary.unitAndGarageTotal).toBe(base);
    expect(summary.vatAmount).toBe(Math.round(base * 0.14));
    expect(summary.registrationFeeAmount).toBe(Math.round(base * 0.01));
    expect(summary.clubhouseFeeAmount).toBe(250_000);
    expect(summary.grossTotalWithFees).toBe(
      base + 1_280_000 + Math.round(base * 0.14) + Math.round(base * 0.01) + 250_000,
    );
  });

  it("discounts the installments back to today for the net present value", () => {
    const { summary } = offerFinancials(calculation, all, "2026-12-08");
    // The engine discounts by the years between the anchor date and each installment,
    // counted in 365.25-day years, so the second one is a hair under a full year.
    const years =
      (Date.parse("2027-12-08T00:00:00Z") - Date.parse("2026-12-08T00:00:00Z")) /
      (365.25 * 86_400_000);
    const discounted = 4_000_000 + 4_000_000 / Math.pow(1.12, years);
    expect(Math.abs(summary.netPresentValue - discounted)).toBeLessThan(2);
  });

  it("prints only the lines the project set", () => {
    const { lines } = offerFinancials(calculation, {
      vat_percent: null,
      registration_fee_percent: null,
      clubhouse_fee: null,
      annual_discount_rate_percent: null,
    });
    expect(lines.map((line) => line.key)).toEqual(["gross"]);
    expect(lines.some((line) => line.label.includes("VAT"))).toBe(false);
  });

  it("shows each line once its rate is set, and names the rate", () => {
    const { summary } = offerFinancials(calculation, all, "2026-12-08");
    const lines = financialSummaryLines(summary, all);
    expect(lines.map((line) => line.key)).toEqual([
      "vat",
      "registration",
      "clubhouse",
      "gross",
      "npv",
    ]);
    expect(lines.find((line) => line.key === "npv")?.label).toContain("12%");
  });

  it("sends the engine zeros for the unset rates, so the total still adds up", () => {
    expect(enginePolicy(readFinancialPolicy({}))).toEqual({
      vatPercent: 0,
      registrationFeePercent: 0,
      clubhouseFee: 0,
      annualDiscountRatePercent: 0,
    });
  });
});

describe("where the rates are set and read", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

  it("is on the project page and the offer screen, not a helper nothing calls", () => {
    const projects = read("src/routes/_authenticated/app/projects.tsx");
    expect(projects).toContain("<FinancialPolicyPanel");
    expect(projects).toContain("financial_policy: next");
    const offers = read("src/routes/_authenticated/app/offers.tsx");
    expect(offers).toContain("readFinancialPolicy(snapshot.project)");
    expect(offers).toContain("offerFinancials(");
  });
});
