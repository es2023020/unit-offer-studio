import { describe, expect, it } from "vitest";

import { buildImportPlan, detectHeaderRow, normalizeRows, suggestMapping } from "@/lib/unit-import";
import type { Building, BuildingType, Unit } from "@/lib/workspace-store";

const building: Building = {
  id: "b1",
  project_id: "p1",
  code: "A",
  name: "Building A",
  created_at: "2026-01-01",
} as unknown as Building;
const type: BuildingType = {
  id: "t1",
  project_id: "p1",
  name: "Type 1",
  created_at: "2026-01-01",
} as unknown as BuildingType;

function unit(overrides: Partial<Unit>): Unit {
  return {
    id: "u",
    project_id: "p1",
    building_id: "b1",
    building_type_id: null,
    code: "A-01",
    floor: "1",
    unit_number: "01",
    area: 100,
    bedrooms: 2,
    finishing: "Turnkey",
    delivery_period: "Q4 2027",
    status: "available",
    list_price: 200000,
    garage_price: 0,
    price_valid_until: null,
    maintenance_percent: 5,
    maintenance_base: "list_plus_garage",
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...overrides,
  } as Unit;
}

describe("detectHeaderRow", () => {
  it("finds the header under a title and a date line", () => {
    const rows = [
      ["Marina Heights availability"],
      ["Updated 7 December 2026"],
      ["Unit code", "Building", "Area", "List price"],
      ["A-01", "A", "100", "200000"],
    ];
    expect(detectHeaderRow(rows)).toBe(2);
  });

  it("falls back to the first row when nothing looks like a header", () => {
    expect(detectHeaderRow([["a", "b"], ["c", "d"]])).toBe(0);
  });
});

describe("suggestMapping", () => {
  it("maps common sheet spellings", () => {
    const mapping = suggestMapping(["Unit No", "Block", "Sq.m", "Selling Price", "Status"]);
    expect(mapping.code).toBe("Unit No");
    expect(mapping.building).toBe("Block");
    expect(mapping.area).toBe("Sq.m");
    expect(mapping.list_price).toBe("Selling Price");
    expect(mapping.status).toBe("Status");
  });
});

describe("buildImportPlan", () => {
  const headers = ["Unit code", "Building", "Area", "List price", "Status"];
  const mapping = suggestMapping(headers);
  const existing = [
    unit({ id: "u1", code: "A-01", area: 100, list_price: 200000 }),
    unit({ id: "u2", code: "A-02", area: 120, list_price: 240000 }),
    unit({ id: "u3", code: "A-03", area: 90, list_price: 180000 }),
  ];

  it("splits a sheet into added, changed, unchanged and missing", () => {
    const rows = normalizeRows(
      [
        ["A-01", "A", "100", "200000", "available"], // unchanged
        ["A-02", "A", "120", "250000", "reserved"], // price and status changed
        ["A-04", "A", "150", "300000", "available"], // new
      ],
      5,
    );
    const plan = buildImportPlan({
      rows,
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: existing,
      headerRow: 2,
    });
    expect(plan.added.map((u) => u.code)).toEqual(["A-04"]);
    expect(plan.changed.map((c) => c.code)).toEqual(["A-02"]);
    expect(plan.changed[0]?.changes.map((c) => c.key).sort()).toEqual(["list_price", "status"]);
    expect(plan.unchanged).toBe(1);
    expect(plan.missing.map((u) => u.code)).toEqual(["A-03"]);
    expect(plan.issues).toEqual([]);
  });

  it("reports an unknown building instead of creating a unit without one", () => {
    const plan = buildImportPlan({
      rows: [["B-01", "Z", "80", "100000", "available"]],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added).toHaveLength(0);
    expect(plan.issues[0]).toContain("unknown building");
  });

  it("reports a duplicated code inside the sheet", () => {
    const plan = buildImportPlan({
      rows: [
        ["A-09", "A", "80", "100000", "available"],
        ["a-09", "A", "80", "100000", "available"],
      ],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added).toHaveLength(1);
    expect(plan.issues[0]).toContain("more than once");
  });
});
