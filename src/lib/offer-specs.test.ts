import { describe, expect, it } from "vitest";

import { describeFeature, specificationRows } from "@/lib/offer-specs";

describe("the specifications table on page 19", () => {
  it("shows the unit's own area, not the building type's standard figure", () => {
    // The export that came back from a real 31 West unit: a 118 m² unit listed at
    // 84 m², because only the type's rows were printed.
    const rows = specificationRows([{ floor: "Ground", area: 84, bedrooms: 2 }], {
      floor: "Ground",
      area: 118,
      bedrooms: 3,
    });
    expect(rows[0]).toEqual(["Ground", "118 m²", "3"]);
    // And the type's Ground row is not repeated underneath with a different area.
    expect(rows.filter((row) => row[0] === "Ground")).toHaveLength(1);
  });

  it("keeps the type's other floors as typical figures", () => {
    const rows = specificationRows(
      [
        { floor: "Ground", area: 84, bedrooms: 2 },
        { floor: "First", area: 96, bedrooms: 2 },
        { floor: "Second", area: 102, bedrooms: 3 },
      ],
      { floor: "Ground", area: 118, bedrooms: 3 },
    );
    expect(rows.map((row) => row[0])).toEqual(["Ground", "First", "Second"]);
    expect(rows[1]).toEqual(["First", "96 m²", "2"]);
  });

  it("still lists the type's rows when the unit has no area on file", () => {
    const rows = specificationRows([{ floor: "First", area: 96, bedrooms: 2 }], {
      floor: null,
      area: null,
      bedrooms: null,
    });
    expect(rows).toEqual([["First", "96 m²", "2"]]);
  });
});

describe("a cell that holds a boolean", () => {
  it("prints Yes, not true", () => {
    // The Dressing Room cell printed the raw column value.
    expect(describeFeature(true)).toBe("Yes");
    expect(describeFeature(false)).toBe("No");
    expect(describeFeature("true")).toBe("Yes");
    expect(describeFeature("false")).toBe("No");
  });

  it("prints nothing it does not know", () => {
    expect(describeFeature(null)).toBe("—");
    expect(describeFeature(undefined)).toBe("—");
    expect(describeFeature("")).toBe("—");
    expect(describeFeature("  ")).toBe("—");
  });

  it("passes real text and numbers through", () => {
    expect(describeFeature("Walk-in closet")).toBe("Walk-in closet");
    expect(describeFeature(3)).toBe("3");
  });
});

describe("no cap on published rows", () => {
  it("keeps every specification row instead of the first six", () => {
    const specs = Array.from({ length: 9 }, (_, i) => ({ floor: `0${i + 1}`, area: 100 + i }));
    const rows = specificationRows(specs, { floor: "02", area: 118, bedrooms: 3 });
    // The unit row first, then the type rows, with the unit's own floor dropped.
    expect(rows.length).toBe(9);
    expect(rows.length).toBeGreaterThan(6);
  });
});
