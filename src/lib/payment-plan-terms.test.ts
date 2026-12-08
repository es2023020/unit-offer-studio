import { describe, expect, it } from "vitest";

import {
  buildPaymentSchedule,
  validatePaymentPlan,
  type OfferUnit,
  type PaymentPlan,
  type PaymentScheduleRow,
} from "@/lib/offer-engine";
import {
  cadenceFromMonths,
  derivedPlanName,
  importedPlanLabel,
  derivePlanTerms,
  entryFromExtraction,
  type DerivedPlanTerms,
} from "@/lib/payment-plan-terms";

// He states the down payment, the years and the cadence. The count, the dates, the
// amounts and the rounding come from here, and the schedule the preview shows is the
// same one the PDF prints, because both are built by the offer engine.
const unit: OfferUnit = {
  id: "unit-1",
  code: "A-101",
  floor: "1",
  unitNumber: "A-101",
  area: 120,
  bedrooms: 2,
  finishing: "Core and shell",
  deliveryPeriod: "Q4 2028",
  status: "available",
  listPrice: 5_000_000,
  garagePrice: 0,
  priceValidUntil: null,
  maintenancePercent: 8,
  maintenanceBase: "list_price",
};

function planFrom(terms: DerivedPlanTerms): PaymentPlan {
  return {
    name: derivedPlanName(terms),
    discountPercent: 0,
    startDate: "2026-12-15",
    monthsBetweenInstallments: terms.monthsBetween,
    scheduleRows: terms.rows,
    garageInstallments: 1,
    validityStart: null,
    validityEnd: null,
  };
}

function termsFrom(input: Partial<Parameters<typeof derivePlanTerms>[0]>) {
  const result = derivePlanTerms(
    {
      downPaymentPercent: "",
      downPaymentAmount: "",
      years: "",
      cadence: "",
      handoverYear: "",
      startDate: "2026-12-15",
      extra: "",
      ...input,
    },
    5_000_000,
  );
  if (!result.ok) throw new Error(result.problem);
  return result.terms;
}

describe("a plan derived from his terms", () => {
  it("counts the instalments from the years and the cadence", () => {
    expect(termsFrom({ downPaymentPercent: "10", years: "6", cadence: "quarterly" }).installmentCount).toBe(24);
    expect(termsFrom({ downPaymentPercent: "10", years: "5", cadence: "monthly" }).installmentCount).toBe(60);
    expect(termsFrom({ downPaymentPercent: "10", years: "7", cadence: "yearly" }).installmentCount).toBe(7);
  });

  it("turns a down payment amount into the share of the price it is", () => {
    const terms = termsFrom({ downPaymentAmount: "1,500,000", years: "6", cadence: "quarterly" });
    expect(terms.downPaymentPercent).toBe(30);
    expect(terms.summary).toContain("30% of the price");
  });

  it("prints the schedule the engine builds, adding up to the price exactly", () => {
    const terms = termsFrom({ downPaymentPercent: "10", years: "6", cadence: "quarterly" });
    const calculation = buildPaymentSchedule(unit, planFrom(terms));

    expect(calculation.installments).toHaveLength(25);
    const total = calculation.installments.reduce((sum, row) => sum + row.totalAmount, 0);
    expect(total).toBe(5_000_000);
    // 10% down, then 24 quarterly payments of the rest.
    expect(calculation.installments[0]!.totalAmount).toBe(500_000);
    expect(calculation.installments[1]!.date).toBe("2027-03-15");
  });

  it("charges the same amount on every instalment, not one payment carrying the rest", () => {
    // The rows state a share of the price each; a series row that stated one
    // instalment's share left the remainder row holding every instalment after it.
    for (const handoverYear of ["", "2029"]) {
      const terms = termsFrom({
        downPaymentPercent: "10",
        years: "6",
        cadence: "quarterly",
        handoverYear,
      });
      const calculation = buildPaymentSchedule(unit, planFrom(terms));
      const instalments = calculation.installments.slice(1).map((row) => row.totalAmount);
      expect(Math.max(...instalments) - Math.min(...instalments)).toBeLessThanOrEqual(1);
      expect(calculation.installments.reduce((sum, row) => sum + row.totalAmount, 0)).toBe(5_000_000);
    }
  });

  it("carries the rounding difference on the last instalment, not the first", () => {
    // A price that does not divide by 24 leaves a remainder to place.
    const awkward = { ...unit, listPrice: 5_000_001 };
    const terms = termsFrom({ downPaymentPercent: "10", years: "6", cadence: "quarterly" });
    const calculation = buildPaymentSchedule(awkward, planFrom(terms));
    const amounts = calculation.installments.map((row) => row.totalAmount);
    expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBe(5_000_001);
    const middle = amounts.slice(1, -1);
    expect(new Set(middle).size).toBe(1);
    expect(amounts.at(-1)).not.toBe(middle[0]);
  });

  it("keeps an extra term exactly as he typed it", () => {
    const extra = "3% on delivery, maintenance 8% paid with the first instalment";
    const terms = termsFrom({
      downPaymentPercent: "10",
      years: "6",
      cadence: "quarterly",
      extra,
    });
    expect(terms.extra).toBe(extra);
  });

  it("refuses what cannot make a plan instead of inventing one", () => {
    const bad = (input: Partial<Parameters<typeof derivePlanTerms>[0]>, price: number | null = 5_000_000) =>
      derivePlanTerms(
        {
          downPaymentPercent: "",
          downPaymentAmount: "",
          years: "",
          cadence: "",
          handoverYear: "",
          startDate: "2026-12-15",
          extra: "",
          ...input,
        },
        price,
      );
    expect(bad({ years: "6", cadence: "quarterly" })).toEqual({
      ok: false,
      problem: "Enter the down payment as a percentage or an amount.",
    });
    expect(bad({ downPaymentPercent: "10", cadence: "quarterly" })).toEqual({
      ok: false,
      problem: "Enter how many years the instalments run for.",
    });
    expect(bad({ downPaymentPercent: "10", years: "6" })).toEqual({
      ok: false,
      problem: "Choose how often the instalments fall: monthly, quarterly or yearly.",
    });
    expect(bad({ downPaymentPercent: "10", downPaymentAmount: "500000", years: "6", cadence: "yearly" })).toEqual({
      ok: false,
      problem: "Enter the down payment once: a percentage, or an amount.",
    });
    expect(
      bad({ downPaymentAmount: "500000", years: "6", cadence: "yearly" }, null),
    ).toEqual({
      ok: false,
      problem: "Give the unit price to turn a down payment amount into a share of the price.",
    });
  });

  it("marks the instalment that falls in the handover year he gives", () => {
    const terms = termsFrom({
      downPaymentPercent: "10",
      years: "6",
      cadence: "quarterly",
      handoverYear: "2029",
    });
    expect(terms.handoverAssumed).toBe(false);
    // Quarterly from 2027: 2029-12 is the twelfth instalment, and the last one in 2029.
    expect(terms.handoverInstalment).toBe(12);

    const calculation = buildPaymentSchedule(unit, planFrom(terms));
    const handover = calculation.installments.find((row) => row.deliveryMilestone);
    expect(handover?.date).toBe("2029-12-15");
    expect(handover?.percentage).toBeCloseTo(3.75, 2);
    // The row only marks which payment is due at handover: it carries no money of
    // its own, and the plan still comes to the price exactly.
    expect(calculation.installments.reduce((sum, row) => sum + row.totalAmount, 0)).toBe(5_000_000);
    expect(calculation.installments.at(-1)!.totalAmount).toBeGreaterThan(0);
  });

  it("treats the last instalment as the handover one when he gives no year", () => {
    const terms = termsFrom({ downPaymentPercent: "10", years: "6", cadence: "quarterly" });
    expect(terms.handoverAssumed).toBe(true);
    expect(terms.handoverInstalment).toBe(24);
    const calculation = buildPaymentSchedule(unit, planFrom(terms));
    const handover = calculation.installments.find((row) => row.deliveryMilestone);
    expect(handover?.date).toBe("2032-12-15");
    expect(handover).toBe(calculation.installments.at(-1));
  });

  it("refuses a handover year outside the plan instead of guessing one", () => {
    const result = derivePlanTerms(
      {
        downPaymentPercent: "10",
        downPaymentAmount: "",
        years: "6",
        cadence: "quarterly",
        handoverYear: "2035",
        startDate: "2026-12-15",
        extra: "",
      },
      5_000_000,
    );
    expect(result).toEqual({
      ok: false,
      problem: "The handover year has to fall inside the plan: its instalments run from 2027 to 2032.",
    });
  });

  it("stores rows the plan rules accept and reads them back from the stored shape", () => {
    const terms = termsFrom({
      downPaymentPercent: "10",
      years: "6",
      cadence: "quarterly",
      handoverYear: "2029",
    });
    const plan = planFrom(terms);
    expect(validatePaymentPlan(plan)).toEqual([]);

    // The shape the database actually holds: snake_case, jsonb rows, and the note he
    // typed. Read back the way the offer screen reads a plan row.
    const stored = JSON.parse(
      JSON.stringify({
        name: plan.name,
        discount_percent: plan.discountPercent,
        start_date: plan.startDate,
        months_between_installments: plan.monthsBetweenInstallments,
        schedule_rows: plan.scheduleRows,
        garage_installments: plan.garageInstallments,
        validity_start: plan.validityStart,
        validity_end: plan.validityEnd,
        terms_note: terms.extra || null,
      }),
    ) as Record<string, unknown>;
    const reloaded = {
      name: stored["name"] as string,
      discountPercent: stored["discount_percent"] as number,
      startDate: stored["start_date"] as string,
      monthsBetweenInstallments: stored["months_between_installments"] as number,
      scheduleRows: stored["schedule_rows"] as PaymentScheduleRow[],
      garageInstallments: stored["garage_installments"] as number,
      validityStart: null,
      validityEnd: null,
    };
    const calculation = buildPaymentSchedule(unit, reloaded);
    expect(calculation.installments).toHaveLength(25);
    expect(calculation.installments.reduce((sum, row) => sum + row.totalAmount, 0)).toBe(5_000_000);
    expect(calculation.installments.find((row) => row.deliveryMilestone)?.date).toBe("2029-12-15");
    expect(stored["terms_note"]).toBeNull();
  });

  it("names the plan from the terms when he writes no name", () => {
    const terms = termsFrom({ downPaymentPercent: "10", years: "6", cadence: "quarterly" });
    expect(derivedPlanName(terms)).toBe("10% down · 24 quarterly");
  });
});

describe("what an imported document gives the form", () => {
  it("fills the same inputs he types when the document states them", () => {
    const entry = entryFromExtraction(
      {
        downPaymentPercent: 5,
        years: 8,
        monthsBetweenInstallments: 3,
        handoverYear: 2030,
        extraTerm: "Interest-free, 5% after three months",
      },
      4_000_000,
      "2026-12-15",
    );
    expect(entry).not.toBeNull();
    expect(entry!.input.downPaymentPercent).toBe("5");
    expect(entry!.input.years).toBe("8");
    expect(entry!.input.cadence).toBe("quarterly");
    expect(entry!.input.handoverYear).toBe("2030");
    expect(entry!.input.extra).toBe("Interest-free, 5% after three months");
    // 8 years quarterly: 32 instalments from 2027-03. The last one that falls in 2030
    // is 2030-12, the sixteenth.
    expect(entry!.terms.installmentCount).toBe(32);
    expect(entry!.terms.handoverInstalment).toBe(16);
    const calculation = buildPaymentSchedule(unit, planFrom(entry!.terms));
    expect(calculation.installments.find((row) => row.deliveryMilestone)?.date).toBe("2030-12-15");
  });

  it("leaves the builder empty for a document that only gives staged rows", () => {
    expect(
      entryFromExtraction({ monthsBetweenInstallments: 3 }, 4_000_000, "2026-12-15"),
    ).toBeNull();
    expect(
      entryFromExtraction({ downPaymentPercent: 20, years: 3 }, 4_000_000, "2026-12-15"),
    ).toBeNull();
  });

  it("reads a cadence only where the gap is one of the three", () => {
    expect(cadenceFromMonths(1)).toBe("monthly");
    expect(cadenceFromMonths(3)).toBe("quarterly");
    expect(cadenceFromMonths(12)).toBe("yearly");
    expect(cadenceFromMonths(6)).toBe("");
    expect(cadenceFromMonths(undefined)).toBe("");
  });
});

describe("how an imported alternative is offered", () => {
  it("names it by its terms when the document states them", () => {
    expect(
      importedPlanLabel({
        name: "Plan B",
        downPaymentPercent: 30,
        years: 4,
        monthsBetweenInstallments: 3,
      }),
    ).toBe("30% down · 4 years quarterly");
    expect(importedPlanLabel({ downPaymentPercent: 20, years: 3 })).toBe("20% down · 3 years");
  });

  it("falls back to the document's own name when there are no terms to show", () => {
    expect(importedPlanLabel({ name: "Staged handover plan" })).toBe("Staged handover plan");
    expect(importedPlanLabel({})).toBe("Plan");
  });
});
