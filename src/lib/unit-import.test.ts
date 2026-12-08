import { describe, expect, it } from "vitest";

import {
  buildImportPlan,
  detectHeaderRow,
  emptyMapping,
  normalizeRows,
  suggestMapping,
  unmappedRequiredFields,
} from "@/lib/unit-import";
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

  it("creates a building the sheet names and does not exist yet", () => {
    const plan = buildImportPlan({
      rows: [["B-01", "Z", "80", "100000", "available"]],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.issues).toEqual([]);
    expect(plan.added).toHaveLength(1);
    expect(plan.buildingsToCreate.map((b) => b.code)).toEqual(["Z"]);
    expect(plan.added[0]?.building_id).toBe("new-building:p1:Z");
  });

  it("uses an existing building instead of creating one", () => {
    const plan = buildImportPlan({
      rows: [["A-10", "A", "80", "100000", "available"]],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.buildingsToCreate).toEqual([]);
    expect(plan.added[0]?.building_id).toBe("b1");
  });

  it("skips subtotal, count and confidentiality rows", () => {
    const plan = buildImportPlan({
      rows: [
        ["A-11", "A", "80", "100000", "available"],
        ["Total", "", "80", "100000", ""],
        ["", "", "1,234", "9,876,543", ""],
        ["Confidential - for the recipient only", "", "", "", ""],
      ],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added.map((u) => u.code)).toEqual(["A-11"]);
    expect(plan.issues).toEqual([]);
  });

  it("refuses a unit whose area cell is empty rather than writing zero", () => {
    const plan = buildImportPlan({
      rows: [["A-12", "A", "", "100000", "available"]],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added).toHaveLength(0);
    expect(plan.issues[0]).toContain("area");
  });

  it("maps a project column and reports the projects it will create", () => {
    const withProject = ["Project", ...headers];
    const projectMapping = suggestMapping(withProject);
    const plan = buildImportPlan({
      rows: [
        ["Alpha", "A-20", "A", "90", "150000", "available"],
        ["Beta", "B-01", "B", "90", "150000", "available"],
      ],
      headers: withProject,
      mapping: projectMapping,
      projectId: "p1",
      projects: [{ id: "p1", name: "Alpha" }],
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.projectsToCreate).toEqual(["Beta"]);
    expect(plan.added.map((u) => u.project_id)).toEqual(["p1", "new-project:Beta"]);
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

describe("mapping a real sheet", () => {
  it("maps a column whose heading carries its unit", () => {
    const headers = ["Unit Code", "Area (m²)", "Price (EGP)", "Block"];
    expect(suggestMapping(headers)).toMatchObject({
      code: "Unit Code",
      area: "Area (m²)",
      list_price: "Price (EGP)",
      building: "Block",
    });
  });

  it("never maps a column the file does not have", () => {
    const headers = ["Unit Code", "Area", "Price", "Block"];
    const mapping = suggestMapping(headers);
    for (const value of Object.values(mapping)) {
      if (value) expect(headers).toContain(value);
    }
  });

  it("names the required fields that are still unmapped", () => {
    expect(unmappedRequiredFields(emptyMapping())).toEqual(["Unit code", "Area", "List price"]);
    expect(unmappedRequiredFields(emptyMapping(), ["Unit Code", "Block", "Area", "Price"])).toEqual(
      ["Unit code", "Building", "Area", "List price"],
    );
    expect(
      unmappedRequiredFields(
        {
          ...emptyMapping(),
          code: "Unit Code",
          area: "Area",
          list_price: "Price",
        },
        ["Unit Code", "Block", "Area", "Price"],
      ),
    ).toEqual(["Building"]);
  });
});

describe("maintenance is a percentage, not a fee", () => {
  // SODIC's sheet carries "Maintenance Fees per SQM" at 5,769,700. It matched the
  // maintenance aliases and went in as a percent, and the units table refused the
  // whole import: "numeric field overflow, precision 6 scale 3".
  const headers = [
    "Unit Name",
    "Parcel Commercial Name: Block Name",
    "Unit Gross Area",
    "Unit Price",
    "Maintenance Fees per SQM",
  ];

  it("does not map a per-square-metre fee to the maintenance percent", () => {
    const mapping = suggestMapping(headers);
    expect(mapping.maintenance_percent).toBe("");
  });

  it("leaves maintenance at 0 and says so when a fee column is mapped to it", () => {
    const mapping = { ...emptyMapping(), ...suggestMapping(headers) };
    mapping.maintenance_percent = "Maintenance Fees per SQM";
    const plan = buildImportPlan({
      rows: [["A-01", "B1", "167", "57697000", "5769700"]],
      headers,
      mapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added[0]?.maintenance_percent).toBe(0);
    expect(plan.issues.join(" ")).toContain("holds a fee, not a percentage");
  });
});

describe("a split price and a club membership on the sheet", () => {
  it("maps and reads the three columns", () => {
    const sheetHeaders = [
      "Unit code",
      "Building",
      "Area",
      "List price",
      "Base price",
      "Finishing price",
      "Club membership",
    ];
    const sheetMapping = suggestMapping(sheetHeaders);
    expect(sheetMapping.base_price).toBe("Base price");
    expect(sheetMapping.finishing_price).toBe("Finishing price");
    expect(sheetMapping.club_fee).toBe("Club membership");

    const plan = buildImportPlan({
      rows: [["A-09", "A", "100", "16371217", "12489000", "3882217", "320000"]],
      headers: sheetHeaders,
      mapping: sheetMapping,
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.issues).toEqual([]);
    expect(plan.added[0]).toMatchObject({
      list_price: 16_371_217,
      base_price: 12_489_000,
      finishing_price: 3_882_217,
      club_fee: 320_000,
    });
  });

  it("writes nothing when the sheet has no such columns", () => {
    const plainHeaders = ["Unit code", "Building", "Area", "List price", "Status"];
    const plan = buildImportPlan({
      rows: [["A-11", "A", "100", "200000", "available"]],
      headers: plainHeaders,
      mapping: suggestMapping(plainHeaders),
      projectId: "p1",
      buildings: [building],
      buildingTypes: [type],
      existingUnits: [],
    });
    expect(plan.added[0]).not.toHaveProperty("base_price");
    expect(plan.added[0]).not.toHaveProperty("club_fee");
  });
});
