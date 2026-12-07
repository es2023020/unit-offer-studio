import { describe, expect, it } from "vitest";

import { extraCostsCaption, normaliseExtraCosts, totalExtraCosts } from "@/lib/offer-extra-costs";

describe("costs charged outside the unit price", () => {
  it("keeps a real club membership", () => {
    const costs = normaliseExtraCosts([
      { label: "Club membership", amount: 320_000, note: "On handover" },
    ]);
    expect(costs).toEqual([{ label: "Club membership", amount: 320_000, note: "On handover" }]);
    expect(totalExtraCosts(costs)).toBe(320_000);
  });

  it("drops an empty row rather than printing a zero charge", () => {
    const costs = normaliseExtraCosts([
      { label: "Parking", amount: 0 },
      { label: "", amount: 50_000 },
      { label: "Maintenance deposit", amount: "25000" },
    ]);
    expect(costs.map((cost) => cost.label)).toEqual(["Maintenance deposit"]);
    expect(costs[0]!.amount).toBe(25_000);
  });

  it("says plainly that these are not part of the unit price", () => {
    expect(extraCostsCaption()).toContain("Not included in the unit price");
  });

  it("has nothing to say when there are no such costs", () => {
    expect(normaliseExtraCosts(undefined)).toEqual([]);
    expect(totalExtraCosts([])).toBe(0);
  });
});
