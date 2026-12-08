// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { projectReadiness } from "@/lib/project-readiness";

// Rows as the app stores them: a project row and floor-plan types, through a JSON
// round trip, because that is what the database returns.
const project = JSON.parse(
  JSON.stringify({
    id: "p-1",
    disclaimer: "",
    master_plan_path: "projects/p1/master.png",
    unnumbered_master_plan_path: "projects/p1/unnumbered.png",
  }),
);
const types = JSON.parse(JSON.stringify([{ floor_plan_path: "t1.png" }, { floor_plan_path: null }]));

const pages = { accessPage: 6, unitPlanPage: 18, floorPlanPage: 19 };

describe("what a project still needs", () => {
  it("says nothing about the legal disclaimer or the building pins", () => {
    // His decision on Dec 8: the disclaimer is optional, and a pin only exists when he
    // sends a numbered plan, so neither can be a warning or a gate again.
    const steps = projectReadiness({ project, types, ...pages });
    expect(steps.map((step) => step.key)).toEqual(["unnumbered_plan", "floor_plans"]);
  });

  it("counts the floor plans and keeps the page numbers in the labels", () => {
    const steps = projectReadiness({ project, types, ...pages });
    const floors = steps.find((step) => step.key === "floor_plans")!;
    expect(floors.detail).toBe("1/2 floor plans");
    expect(floors.label).toContain("Page 19");
    expect(steps.find((step) => step.key === "unnumbered_plan")!.label).toContain("Page 6");
  });

  it("marks the unnumbered plan done only when the project has one", () => {
    expect(
      projectReadiness({ project, types, ...pages }).find(
        (step) => step.key === "unnumbered_plan",
      )!.done,
    ).toBe(true);
    expect(
      projectReadiness({
        project: { ...project, unnumbered_master_plan_path: null },
        types,
        ...pages,
      }).find((step) => step.key === "unnumbered_plan")!.done,
    ).toBe(false);
  });

  it("is what the project page renders", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/projects.tsx"),
      "utf8",
    );
    expect(source).toContain("projectReadiness({");
    // The page cannot hand the check building pins any more: there is no step for them.
    expect(source).not.toContain("buildings: projectBuildings,\n                types: projectTypes");
  });
});
