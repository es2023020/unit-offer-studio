import { describe, expect, it } from "vitest";

// He writes the payment plans. A plan typed in the app is the sales desk's own, so it
// is marked as his and its rows are kept exactly as entered: nothing extracts one from
// a brochure, and nothing in the app treats his terms as still to be found.
import { createPaymentPlan, listPaymentPlans, updatePaymentPlan } from "@/lib/workspace-store";

function typedPlan() {
  return {
    project_id: "project-1",
    name: "10% down, 8% quarterly",
    discount_percent: 0,
    start_date: "2026-12-15",
    months_between_installments: 3,
    schedule_rows: [
      {
        label: "Down payment",
        percentage: 10,
        installments: 1,
        remainder: false,
        deliveryMilestone: false,
      },
      {
        label: "Quarterly",
        percentage: 8,
        installments: 10,
        remainder: false,
        deliveryMilestone: false,
      },
      {
        label: "On handover",
        percentage: 10,
        installments: 1,
        remainder: true,
        deliveryMilestone: true,
      },
    ],
    delivery_milestone: "On handover",
    garage_installments: 0,
    validity_start: null,
    validity_end: null,
    applies_to_unit_ids: [],
  };
}

function storedRow(id: string) {
  // The shape the app stores: the row through a JSON round trip, as the database
  // returns it.
  return JSON.parse(JSON.stringify(listPaymentPlans().find((plan) => plan.id === id)));
}

describe("a payment plan he types", () => {
  it("is marked as the sales desk's own", () => {
    const plan = createPaymentPlan(typedPlan());
    expect(storedRow(plan.id).terms_source).toBe("sales_desk");
  });

  it("keeps every number and label he entered", () => {
    const plan = createPaymentPlan(typedPlan());
    const rows = storedRow(plan.id).schedule_rows;
    expect(rows.map((row: { label: string }) => row.label)).toEqual([
      "Down payment",
      "Quarterly",
      "On handover",
    ]);
    expect(rows.map((row: { percentage: number }) => row.percentage)).toEqual([10, 8, 10]);
    expect(storedRow(plan.id).name).toBe("10% down, 8% quarterly");
  });

  it("stays his after an edit, with the edited rows as typed", () => {
    const plan = createPaymentPlan(typedPlan());
    const edited = typedPlan().schedule_rows.map((row, index) =>
      index === 1 ? { ...row, percentage: 6, installments: 12 } : row,
    );
    updatePaymentPlan(plan.id, { schedule_rows: edited });
    const stored = storedRow(plan.id);
    expect(stored.terms_source).toBe("sales_desk");
    expect(stored.schedule_rows[1].percentage).toBe(6);
    expect(stored.schedule_rows[1].installments).toBe(12);
  });
});
