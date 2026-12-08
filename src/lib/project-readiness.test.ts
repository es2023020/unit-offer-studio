// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { projectReadiness } from "@/lib/project-readiness";

// Rows as the app stores them, through a JSON round trip, because that is what the
// database returns.
const project = JSON.parse(
  JSON.stringify({
    id: "p-1",
    disclaimer: "",
    master_plan_path: "projects/p1/master.png",
    unnumbered_master_plan_path: "projects/p1/unnumbered.png",
  }),
);
const types = JSON.parse(JSON.stringify([{ floor_plan_path: "t1.png" }, { floor_plan_path: null }]));
const units = JSON.parse(
  JSON.stringify([
    { id: "u1", project_id: "p-1", list_price: 4500000 },
    { id: "u2", project_id: "p-1", list_price: 0 },
  ]),
);
const plans = JSON.parse(JSON.stringify([{ id: "plan-1", project_id: "p-1" }]));
const brochurePages = JSON.parse(
  JSON.stringify([
    { id: "b1", project_id: "p-1", image_path: "pages/1.png" },
    { id: "b2", project_id: "p-1", image_path: "" },
  ]),
);
const clients = JSON.parse(JSON.stringify([{ id: "c1", name: "Ahmed" }]));

const pages = { accessPage: 6, unitPlanPage: 18, floorPlanPage: 19 };
const full = { project, types, units, plans, brochurePages, clients, ...pages };

describe("what a project still needs", () => {
  it("tracks everything that would print a wrong page, and nothing about the disclaimer or pins", () => {
    // His decision on Dec 8: the disclaimer is optional, and a pin only exists when he
    // sends a numbered plan, so neither can be a warning or a gate. The readiness list
    // is the six things that decide whether the printed offer is right.
    const steps = projectReadiness(full);
    expect(steps.map((step) => step.key)).toEqual([
      "unit_price",
      "payment_plan",
      "unnumbered_plan",
      "floor_plans",
      "brochure_images",
      "client",
    ]);
  });

  it("counts what the stored rows hold", () => {
    const steps = projectReadiness(full);
    expect(steps.find((step) => step.key === "unit_price")!.detail).toBe("1/2 units priced");
    expect(steps.find((step) => step.key === "payment_plan")!.detail).toBe("1 payment plan");
    expect(steps.find((step) => step.key === "floor_plans")!.detail).toBe("1/2 floor plans");
    expect(steps.find((step) => step.key === "brochure_images")!.detail).toBe(
      "1/2 pages have an image",
    );
    expect(steps.find((step) => step.key === "client")!.detail).toBe("Client: Ahmed");
  });

  it("keeps the page numbers in the labels it prints", () => {
    const steps = projectReadiness(full);
    expect(steps.find((step) => step.key === "unnumbered_plan")!.label).toContain("Page 6");
    expect(steps.find((step) => step.key === "floor_plans")!.label).toContain("Page 19");
    expect(steps.find((step) => step.key === "unit_price")!.label).toContain("Page 18");
  });

  it("says what is missing when the project has nothing yet", () => {
    const steps = projectReadiness({
      project: { unnumbered_master_plan_path: null },
      types: [],
      ...pages,
    });
    expect(steps.every((step) => step.done === false)).toBe(true);
    expect(steps.find((step) => step.key === "unit_price")!.detail).toBe(
      "Add units with their prices",
    );
    expect(steps.find((step) => step.key === "payment_plan")!.detail).toBe("Add a payment plan");
    expect(steps.find((step) => step.key === "brochure_images")!.detail).toBe(
      "Upload brochure pages",
    );
    expect(steps.find((step) => step.key === "client")!.detail).toBe("Add the client");
  });

  it("is not done while a single brochure page still has no image", () => {
    const steps = projectReadiness({
      ...full,
      brochurePages: JSON.parse(
        JSON.stringify([{ image_path: "pages/1.png" }, { image_path: null }]),
      ),
    });
    expect(steps.find((step) => step.key === "brochure_images")!.done).toBe(false);
    const complete = projectReadiness({
      ...full,
      brochurePages: JSON.parse(JSON.stringify([{ image_path: "pages/1.png" }])),
    });
    expect(complete.find((step) => step.key === "brochure_images")!.done).toBe(true);
  });

  it("does not count a unit with no price as priced", () => {
    const steps = projectReadiness({
      ...full,
      units: JSON.parse(JSON.stringify([{ list_price: 0 }, { list_price: null }])),
    });
    expect(steps.find((step) => step.key === "unit_price")!.done).toBe(false);
  });

  it("is what the project page renders, fed from the stored rows", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/projects.tsx"),
      "utf8",
    );
    expect(source).toContain("projectReadiness({");
    // The page hands the check the units, the plans, the brochure pages and the
    // client, not a hand-typed summary of them.
    expect(source).toContain("units: listUnits().filter(");
    expect(source).toContain("plans: listPaymentPlans().filter(");
    expect(source).toContain("brochurePages: projectPages,");
    expect(source).toContain("clients: normaliseClientRecords(");
  });
});
