import { describe, expect, it } from "vitest";

import {
  extraCostOwner,
  extraCostsCaption,
  normaliseExtraCosts,
  splitExtraCosts,
  totalExtraCosts,
} from "@/lib/offer-extra-costs";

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

describe("a club fee must not print twice", () => {
  it("drops an entered club charge when the unit already carries one", () => {
    const entered = normaliseExtraCosts([
      { label: "Club membership", amount: 320_000 },
      { label: "Parking", amount: 150_000 },
    ]);
    const kept = entered.filter((cost) => !/club/i.test(cost.label));
    expect(kept.map((cost) => cost.label)).toEqual(["Parking"]);
  });
});

describe("one owner for each charge on the page", () => {
  it("leaves the club membership and the maintenance deposit to the unit record", () => {
    const split = splitExtraCosts(
      [
        { label: "Club membership", amount: 320_000, note: "" },
        { label: "Maintenance deposit", amount: 1_309_698, note: "" },
        { label: "Parking", amount: 50_000, note: "" },
      ],
      { club: 320_000, maintenance: 1_309_698 },
    );
    expect(split.printed.map((cost) => cost.label)).toEqual(["Parking"]);
    expect(split.duplicated.map((cost) => cost.label)).toEqual([
      "Club membership",
      "Maintenance deposit",
    ]);
  });

  it("prints a typed club membership when the unit records none", () => {
    const split = splitExtraCosts([{ label: "Club membership", amount: 320_000, note: "" }], {
      club: 0,
      maintenance: 0,
    });
    expect(split.printed).toHaveLength(1);
    expect(split.duplicated).toEqual([]);
  });

  it("does not mistake a clubhouse for a club membership", () => {
    expect(extraCostOwner("Clubhouse access")).toBeNull();
    expect(extraCostOwner("Sports club")).toBe("club");
    expect(extraCostOwner("Maintenance deposit")).toBe("maintenance");
    expect(extraCostOwner("Parking")).toBeNull();
  });
});
