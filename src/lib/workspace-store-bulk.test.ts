import { describe, expect, it } from "vitest";

// Item 8: a bulk edit could only move a price by a percentage. A sales manager with
// a new price list has an absolute number, and working out the percentage for each
// row by hand is the thing the bulk bar exists to avoid.
import { bulkUpdateUnits, createUnits, listUnits, planBulkUnitEdit } from "@/lib/workspace-store";

function unit(code: string, price: number) {
  return {
    project_id: "project-1",
    building_id: "building-1",
    code,
    floor: "1",
    unit_number: code,
    area: 120,
    bedrooms: 2,
    finishing: "Core and shell",
    delivery_period: "Q4 2027",
    status: "available" as const,
    list_price: price,
    garage_price: 250_000,
    price_valid_until: null,
    maintenance_percent: 8,
    maintenance_base: "list_price" as const,
  };
}

describe("a bulk list price", () => {
  it("sets the same absolute price on every selected unit", () => {
    const rows = createUnits([unit("A-101", 4_000_000), unit("A-102", 6_500_000)]);
    const count = bulkUpdateUnits(
      rows.map((row) => row.id),
      { listPrice: 5_500_000 },
    );
    expect(count).toBe(2);
    const prices = listUnits()
      .filter((item) => rows.some((row) => row.id === item.id))
      .map((item) => item.list_price);
    expect(prices).toEqual([5_500_000, 5_500_000]);
  });

  it("still applies a percentage when no absolute price is given", () => {
    const [row] = createUnits([unit("B-201", 4_000_000)]);
    bulkUpdateUnits([row!.id], { priceAdjustmentPercent: 10 });
    expect(listUnits().find((item) => item.id === row!.id)?.list_price).toBe(4_400_000);
  });

  it("lets the absolute price win over a percentage", () => {
    const [row] = createUnits([unit("C-301", 4_000_000)]);
    const plan = planBulkUnitEdit([row!.id], {
      listPrice: 3_000_000,
      priceAdjustmentPercent: 50,
    });
    expect(plan[0]?.fields.list_price).toBe(3_000_000);
  });

  it("leaves the status alone when the bulk edit is about price", () => {
    const [row] = createUnits([unit("D-401", 4_000_000)]);
    const plan = planBulkUnitEdit([row!.id], { listPrice: 4_100_000 });
    expect(plan[0]?.fields.status).toBeUndefined();
  });
});
