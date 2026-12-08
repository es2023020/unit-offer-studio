import { describe, expect, it } from "vitest";

import {
  buildPaymentSchedule,
  calculateOfferFinancialSummary,
  createOfferSnapshot,
  recalculateSnapshot,
  evaluateDiscountApproval,
  offerSetupIssues,
  validatePaymentPlan,
  validateUnitForOffer,
  type OfferUnit,
  type PaymentPlan,
} from "@/lib/offer-engine";

function sampleUnit(overrides: Partial<OfferUnit> = {}): OfferUnit {
  return {
    id: "unit-1",
    code: "A-07-03",
    floor: "7",
    unitNumber: "03",
    area: 84,
    bedrooms: 2,
    finishing: "Turnkey",
    deliveryPeriod: "Q4 2027",
    status: "available",
    listPrice: 1000,
    garagePrice: 101,
    priceValidUntil: "2026-12-31",
    maintenancePercent: 5,
    maintenanceBase: "list_plus_garage",
    ...overrides,
  };
}

function samplePlan(overrides: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    name: "Build and handover",
    discountPercent: 0,
    startDate: "2026-01-31",
    monthsBetweenInstallments: 1,
    scheduleRows: [
      {
        label: "Reservation",
        percentage: 10,
        installments: 1,
        remainder: false,
        deliveryMilestone: false,
      },
      {
        label: "Handover",
        percentage: 20,
        installments: 1,
        remainder: false,
        deliveryMilestone: true,
      },
      {
        label: "Construction",
        percentage: null,
        installments: 2,
        remainder: true,
        deliveryMilestone: false,
      },
    ],
    garageInstallments: 2,
    validityStart: "2026-01-01",
    validityEnd: "2026-12-31",
    ...overrides,
  };
}

describe("payment plan rules", () => {
  it("requires fixed percentages to total 100% when there is no remainder row", () => {
    const plan = samplePlan({
      scheduleRows: [
        {
          label: "Reservation",
          percentage: 40,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
        },
        {
          label: "Construction",
          percentage: 55,
          installments: 2,
          remainder: false,
          deliveryMilestone: false,
        },
      ],
    });

    expect(validatePaymentPlan(plan)).toContain("Payment percentages must total 100%.");
  });

  it("requires exactly one single-payment delivery milestone", () => {
    const plan = samplePlan({
      scheduleRows: [
        {
          label: "Reservation",
          percentage: 10,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
        },
        {
          label: "Handover",
          percentage: 20,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
        },
        {
          label: "Construction",
          percentage: null,
          installments: 2,
          remainder: true,
          deliveryMilestone: false,
        },
      ],
    });

    expect(validatePaymentPlan(plan)).toContain("Exactly one payment row must mark delivery.");
  });

  it("splits the remainder, rounds payments up, and makes the totals exact", () => {
    const result = buildPaymentSchedule(sampleUnit(), samplePlan());

    expect(result.planPrice).toBe(1000);
    expect(result.installments.map((item) => item.amount)).toEqual([100, 200, 350, 350]);
    expect(result.installments.reduce((sum, item) => sum + item.amount, 0)).toBe(result.planPrice);
    expect(result.installments.map((item) => item.garageAmount)).toEqual([51, 50, 0, 0]);
    expect(result.installments.reduce((sum, item) => sum + item.garageAmount, 0)).toBe(101);
  });

  it("steps dates from the original start date, keeping month ends aligned", () => {
    const result = buildPaymentSchedule(sampleUnit(), samplePlan());

    expect(result.installments.map((item) => item.date)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });

  it("calculates maintenance separately on the list price plus garage", () => {
    const result = buildPaymentSchedule(sampleUnit(), samplePlan());

    expect(result.maintenanceAmount).toBe(56);
  });

  it("rejects a unit whose price validity date has passed", () => {
    expect(
      validateUnitForOffer(sampleUnit({ priceValidUntil: "2026-01-01" }), "2026-01-02"),
    ).toContain("This unit’s price has expired. Update the price before creating an offer.");
  });

  it("names the setup gaps instead of refusing to create the offer", () => {
    const snapshot = createOfferSnapshot({
      project: { name: "Northline", master_plan_path: "northline/master.png" },
      unit: sampleUnit(),
      building: { id: "building-1", code: "A", master_plan_x: null, master_plan_y: 50 },
      buildingType: null,
      includedBrochurePages: [],
      plans: [],
    });
    expect(snapshot.unit.code).toBe(sampleUnit().code);

    expect(
      offerSetupIssues({
        disclaimer: "",
        masterPlanPath: null,
        building: { code: "A", master_plan_x: null, master_plan_y: 50 },
      }),
    ).toEqual([
      { key: "disclaimer", text: "The legal disclaimer line will be blank." },
      { key: "master_plan", text: "The site plan page will print without a plan." },
      { key: "building_pin", text: "The site plan page will print without a pin for A." },
    ]);

    expect(
      offerSetupIssues({
        disclaimer: "Prices subject to change.",
        masterPlanPath: "northline/master.png",
        building: { code: "A", master_plan_x: 20, master_plan_y: 30 },
      }),
    ).toEqual([]);
  });

  it("keeps an offer snapshot unchanged when the source project changes", () => {
    const input = {
      project: { name: "Northline", master_plan_path: "northline/master.png" },
      unit: sampleUnit(),
      building: { id: "building-1", code: "A", master_plan_x: 35, master_plan_y: 62 },
      buildingType: null,
      includedBrochurePages: [],
      plans: [],
    };
    const snapshot = createOfferSnapshot(input);

    input.project.name = "Renamed Northline";

    expect(snapshot.project["name"]).toBe("Northline");
  });

  it("supports immediate signing, month offsets, custom delivery dates, and plan-price maintenance", () => {
    const plan = samplePlan({
      discountPercent: 10,
      startDate: "2026-03-01",
      monthsBetweenInstallments: 3,
      scheduleRows: [
        {
          label: "Down payment",
          percentage: 15,
          installments: 1,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "immediate",
        },
        {
          label: "Quarterly",
          percentage: null,
          installments: 2,
          remainder: true,
          deliveryMilestone: false,
          timingMode: "sequence",
        },
        {
          label: "Handover",
          percentage: 25,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
          timingMode: "custom_date",
          customDate: "2028-06-30",
        },
      ],
    });

    const result = buildPaymentSchedule(sampleUnit({ maintenanceBase: "plan_price" }), plan);
    expect(result.planPrice).toBe(900);
    expect(result.maintenanceAmount).toBe(45);
    expect(result.installments.map((item) => item.date)).toEqual([
      "2026-03-01",
      "2026-06-01",
      "2026-09-01",
      "2028-06-30",
    ]);
  });

  it("computes enterprise taxes, gross total, NPV, and discount approval governance", () => {
    const calc = buildPaymentSchedule(sampleUnit(), samplePlan());
    const summary = calculateOfferFinancialSummary(
      calc,
      {
        vatPercent: 5,
        registrationFeePercent: 2,
        clubhouseFee: 100,
        annualDiscountRatePercent: 12,
      },
      "2026-01-31",
    );
    expect(summary.unitAndGarageTotal).toBe(1101);
    expect(summary.vatAmount).toBe(55.05);
    expect(summary.registrationFeeAmount).toBe(22.02);
    expect(summary.clubhouseFeeAmount).toBe(100);
    expect(summary.grossTotalWithFees).toBe(1334.07);
    expect(summary.netPresentValue).toBeLessThan(summary.unitAndGarageTotal);
    expect(summary.netPresentValue).toBeGreaterThan(1000);

    expect(evaluateDiscountApproval([{ name: "Standard", discountPercent: 5 }], 10).requiresApproval).toBe(false);
    const flagged = evaluateDiscountApproval([{ name: "Cash", discountPercent: 12 }], 10);
    expect(flagged.requiresApproval).toBe(true);
    expect(flagged.reason).toContain("10%");
  });
});

describe("the plan's own frequency decides the dates", () => {
  function datedPlan(overrides: Partial<PaymentPlan>) {
    return samplePlan({
      startDate: "2027-01-31",
      scheduleRows: [
        {
          label: "Down payment",
          percentage: 10,
          installments: 1,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "immediate",
        },
        {
          label: "Instalments",
          percentage: 70,
          installments: 4,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "sequence",
        },
        {
          label: "Handover",
          percentage: 20,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
          timingMode: "sequence",
        },
      ],
      ...overrides,
    });
  }

  it("renders monthly dates for a monthly plan", () => {
    const calculation = buildPaymentSchedule(
      sampleUnit(),
      datedPlan({ frequency: "monthly", monthsBetweenInstallments: 1 }),
    );
    const dates = calculation.installments.map((row) => row.date);
    expect(dates.slice(1, 5)).toEqual(["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  });

  it("renders quarterly dates for a quarterly plan, and never monthly ones", () => {
    const calculation = buildPaymentSchedule(
      sampleUnit(),
      datedPlan({ frequency: "quarterly", monthsBetweenInstallments: 3 }),
    );
    const dates = calculation.installments.map((row) => row.date);
    expect(dates.slice(1, 5)).toEqual(["2027-04-30", "2027-07-31", "2027-10-31", "2028-01-31"]);
  });

  it("lets the stated frequency win over a stale numeric gap", () => {
    const calculation = buildPaymentSchedule(
      sampleUnit(),
      datedPlan({ frequency: "monthly", monthsBetweenInstallments: 3 }),
    );
    const dates = calculation.installments.map((row) => row.date);
    expect(dates.slice(1, 3)).toEqual(["2027-02-28", "2027-03-31"]);
  });

  it("refuses to build a schedule for a plan that states no frequency", () => {
    expect(() =>
      buildPaymentSchedule(sampleUnit(), datedPlan({ frequency: "not_stated" })),
    ).toThrow("does not state how often");
  });
});

describe("the remainder and the display order", () => {
  it("gives the rounding remainder to the last instalment, not to the handover row", () => {
    // A 0% handover row sits last by date but is its own share. The remainder used
    // to land on it because it was last in display order, which broke the sum.
    const plan = samplePlan({
      startDate: "2027-01-15",
      monthsBetweenInstallments: 3,
      scheduleRows: [
        {
          label: "Down payment",
          percentage: 10,
          installments: 1,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "immediate",
        },
        {
          label: "Instalments",
          percentage: 90,
          installments: 3,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "sequence",
        },
        {
          label: "Handover",
          percentage: 0,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
          timingMode: "sequence",
        },
      ],
    });
    const calculation = buildPaymentSchedule(sampleUnit({ listPrice: 1_000_003 }), plan);
    const handover = calculation.installments.find((row) => row.deliveryMilestone);
    expect(handover?.amount).toBe(0);
    const sum = calculation.installments.reduce((total, row) => total + row.amount, 0);
    expect(sum).toBe(calculation.planPrice);
  });

  it("lists the schedule by date, whatever order the plan was written in", () => {
    const plan = samplePlan({
      startDate: "2027-01-15",
      monthsBetweenInstallments: 3,
      scheduleRows: [
        {
          label: "Handover",
          percentage: 20,
          installments: 1,
          remainder: false,
          deliveryMilestone: true,
          timingMode: "sequence",
        },
        {
          label: "Down payment",
          percentage: 10,
          installments: 1,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "immediate",
        },
        {
          label: "Instalments",
          percentage: 70,
          installments: 2,
          remainder: false,
          deliveryMilestone: false,
          timingMode: "sequence",
        },
      ],
    });
    const calculation = buildPaymentSchedule(sampleUnit(), plan);
    const dates = calculation.installments.map((row) => row.date);
    expect([...dates].sort()).toEqual(dates);
  });
});

describe("opening an offer saved before the schedule model changed", () => {
  it("recomputes the schedule from the plan the offer already holds", () => {
    const plan = samplePlan({ monthsBetweenInstallments: 3, frequency: "quarterly" });
    const snapshot = createOfferSnapshot({
      project: { name: "Badya", currency: "EGP" },
      unit: sampleUnit({ listPrice: 1_000_003 }),
      building: { id: "b1", code: "B1", master_plan_x: null, master_plan_y: null },
      buildingType: null,
      includedBrochurePages: [],
      plans: [{ plan, calculation: buildPaymentSchedule(sampleUnit({ listPrice: 1_000_003 }), plan) }],
    });
    // A stored schedule that no longer matches the plan - as an old offer's would.
    snapshot.plans[0]!.calculation = {
      ...snapshot.plans[0]!.calculation,
      installments: [],
    };
    const reopened = recalculateSnapshot(snapshot);
    expect(reopened.plans[0]!.calculation.installments.length).toBeGreaterThan(0);
    expect(reopened.plans[0]!.calculation.planPrice).toBe(snapshot.plans[0]!.calculation.planPrice);
  });
});
