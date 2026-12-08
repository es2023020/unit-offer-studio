// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { projectReadiness } from "@/lib/project-readiness";

// Rows as the app stores them: a project row, building rows and floor-plan types.
const project = JSON.parse(
  JSON.stringify({
    id: "p-1",
    disclaimer: "",
    master_plan_path: "projects/p1/master.png",
    unnumbered_master_plan_path: "projects/p1/unnumbered.png",
  }),
);
const buildings = JSON.parse(
  JSON.stringify([
    { code: "A", master_plan_x: 10 },
    { code: "B", master_plan_x: null },
    { code: "C", master_plan_x: null },
  ]),
);
const types = JSON.parse(JSON.stringify([{ floor_plan_path: "t1.png" }, { floor_plan_path: null }]));

const pages = { accessPage: 6, unitPlanPage: 18, floorPlanPage: 19 };

describe("what a project still needs", () => {
  it("names the disclaimer as missing when the project has none", () => {
    const steps = projectReadiness({ project, buildings, types, ...pages });
    const disclaimer = steps.find((step) => step.key === "disclaimer")!;
    expect(disclaimer.done).toBe(false);
    expect(disclaimer.detail).toContain("legal text");
  });

  it("marks the disclaimer done once it is set", () => {
    const steps = projectReadiness({
      project: { ...project, disclaimer: "Prices exclude 5% maintenance." },
      buildings,
      types,
      ...pages,
    });
    expect(steps.find((step) => step.key === "disclaimer")!.done).toBe(true);
  });

  it("names the buildings that still have no pin", () => {
    const pins = projectReadiness({ project, buildings, types, ...pages }).find(
      (step) => step.key === "numbered_pins",
    )!;
    expect(pins.done).toBe(true);
    expect(pins.detail).toContain("1/3 numbered pins");
    expect(pins.detail).toContain("no pin on B, C");
  });

  it("counts the floor plans and keeps the page numbers in the labels", () => {
    const steps = projectReadiness({ project, buildings, types, ...pages });
    const floors = steps.find((step) => step.key === "floor_plans")!;
    expect(floors.detail).toBe("1/2 floor plans");
    expect(floors.label).toContain("Page 19");
    expect(steps.find((step) => step.key === "unnumbered_plan")!.label).toContain("Page 6");
  });

  it("is not done when nothing is pinned at all", () => {
    const steps = projectReadiness({
      project,
      buildings: [{ code: "A", master_plan_x: null }],
      types,
      ...pages,
    });
    expect(steps.find((step) => step.key === "numbered_pins")!.done).toBe(false);
  });

  it("is what the project page renders, including the disclaimer step", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/projects.tsx"),
      "utf8",
    );
    expect(source).toContain("projectReadiness({");
    expect(source).not.toContain("<ReadinessStep\n                detail={\n                  activeProject.unnumbered_master_plan_path");
  });
});
