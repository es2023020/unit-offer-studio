/**
 * A project holds its standard extra costs once, and a new offer starts with them.
 */
import { describe, expect, it } from "vitest";
import { standardExtraCosts } from "@/lib/standard-extra-costs";

const standard = [
  { label: "Club membership", amount: 120_000 },
  { label: "Parking", amount: 250_000, note: "per slot" },
];

describe("standard extra costs", () => {
  it("reads the project's standard costs", () => {
    expect(standardExtraCosts({ standard_extra_costs: standard })).toEqual([
      { label: "Club membership", amount: 120_000, note: "" },
      { label: "Parking", amount: 250_000, note: "per slot" },
    ]);
  });

  it("is empty for a project that has none", () => {
    expect(standardExtraCosts({})).toEqual([]);
    expect(standardExtraCosts(undefined)).toEqual([]);
    expect(standardExtraCosts(null)).toEqual([]);
  });

  it("drops rows with no label or no amount", () => {
    expect(
      standardExtraCosts({
        standard_extra_costs: [
          { label: "  ", amount: 1000 },
          { label: "Parking", amount: 0 },
          { label: "Club membership", amount: 120_000 },
        ],
      }),
    ).toEqual([{ label: "Club membership", amount: 120_000, note: "" }]);
  });
});
