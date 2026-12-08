// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { planAvailability } from "@/lib/plan-availability";

// The picker used to offer every plan in the project, let one be ticked, and then
// refuse the whole offer at submit. These are the rules the picker now applies
// when the plan is chosen, fed the shape the app stores (a payment plan row).
const unitA = { id: "u-a", code: "A-07-03" };
const unitB = { id: "u-b", code: "B-01-01" };

function storedPlan(overrides: Record<string, unknown> = {}) {
  return JSON.parse(
    JSON.stringify({
      name: "Accelerated cash",
      applies_to_unit_ids: [],
      validity_start: "2026-01-01",
      validity_end: "2026-12-31",
      ...overrides,
    }),
  );
}

describe("which plans the picker offers", () => {
  it("offers an unrestricted plan that is inside its window", () => {
    expect(planAvailability(storedPlan(), unitA, "2026-12-08")).toEqual({
      selectable: true,
      reason: null,
    });
  });

  it("does not offer a plan that is restricted to other units", () => {
    const plan = storedPlan({ applies_to_unit_ids: [unitB.id] });
    expect(planAvailability(plan, unitA, "2026-12-08")).toEqual({
      selectable: false,
      reason: "does not apply to unit A-07-03",
    });
  });

  it("offers a restricted plan on the unit it names", () => {
    const plan = storedPlan({ applies_to_unit_ids: [unitB.id] });
    expect(planAvailability(plan, unitB, "2026-12-08").selectable).toBe(true);
  });

  it("does not offer a plan whose window has ended", () => {
    const plan = storedPlan({ validity_start: "2026-01-01", validity_end: "2026-06-30" });
    expect(planAvailability(plan, unitA, "2026-12-08")).toEqual({
      selectable: false,
      reason: "ended on 2026-06-30",
    });
  });

  it("does not offer a plan that has not started", () => {
    const plan = storedPlan({ validity_start: "2027-01-01", validity_end: "2027-12-31" });
    expect(planAvailability(plan, unitA, "2026-12-08")).toEqual({
      selectable: false,
      reason: "not valid until 2027-01-01",
    });
  });

  it("offers nothing restricted until a unit is chosen", () => {
    const plan = storedPlan({ applies_to_unit_ids: [unitB.id] });
    expect(planAvailability(plan, null, "2026-12-08").selectable).toBe(false);
  });

  it("is what the offer screen lists, not a rule kept for submit", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).toContain("planAvailability(plan, selectedUnit, offerDate)");
    expect(source).toContain("{selectablePlans.map(({ plan }) => {");
  });
});
