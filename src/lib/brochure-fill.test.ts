import { describe, expect, it } from "vitest";
import { planProjectFill } from "@/lib/brochure-fill";
import type { FieldProposal } from "@/lib/brochure-fields";

const proposals: FieldProposal[] = [
  { field: "tagline", value: "A CITY OF NEW WORLDS", pageIndex: 1 },
  { field: "description", value: "BADYÃ is the first city developed by Palm Hills.", pageIndex: 4 },
  { field: "amenities", value: "Universities\nSports club", pageIndex: 8 },
];

describe("filling the project from the brochure", () => {
  it("fills what is empty and records the page each value came from", () => {
    const plan = planProjectFill(proposals, {});
    expect(plan.updates).toEqual({
      tagline: "A CITY OF NEW WORLDS",
      description: "BADYÃ is the first city developed by Palm Hills.",
      amenities: "Universities\nSports club",
    });
    expect(plan.sources).toEqual({ tagline: 1, description: 4, amenities: 8 });
  });

  it("keeps a value he already has, and records no page for it", () => {
    const plan = planProjectFill(proposals, { description: "His own words about Badya" });
    expect(plan.updates.description).toBeUndefined();
    expect(plan.sources.description).toBeUndefined();
    expect(plan.kept).toEqual(["description"]);
    expect(plan.updates.tagline).toBe("A CITY OF NEW WORLDS");
  });

  it("treats whitespace as empty, because a space is not a description", () => {
    const plan = planProjectFill(proposals, { tagline: "   " });
    expect(plan.updates.tagline).toBe("A CITY OF NEW WORLDS");
    expect(plan.sources.tagline).toBe(1);
  });

  it("refuses a proposal with no page instead of applying it", () => {
    const plan = planProjectFill([{ field: "payment_plan", value: "5% down", pageIndex: 0 }], {});
    expect(plan.updates.payment_plan).toBeUndefined();
    expect(plan.refused).toEqual(["payment_plan"]);
  });
});
