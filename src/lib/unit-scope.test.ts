import { describe, expect, it } from "vitest";
import { ALL_PROJECTS, unitsInScope } from "@/lib/unit-scope";

const UNITS = [
  { id: "1", project_id: "p1", code: "A-1" },
  { id: "2", project_id: "p1", code: "A-2" },
  { id: "3", project_id: "p2", code: "B-1" },
];

describe("the units a screen is showing", () => {
  it("counts every project's units for All projects", () => {
    expect(unitsInScope(UNITS, ALL_PROJECTS)).toHaveLength(3);
  });

  it("still narrows to one project when one is chosen", () => {
    expect(unitsInScope(UNITS, "p1").map((unit) => unit.code)).toEqual(["A-1", "A-2"]);
  });

  it("returns nothing for a project with no units rather than everything", () => {
    // The failure this guards: treating an empty selection as "all".
    expect(unitsInScope(UNITS, "p3")).toHaveLength(0);
  });
});
