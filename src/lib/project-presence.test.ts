import { describe, expect, it } from "vitest";

import { brochurePagesToSign, stillExists } from "@/lib/project-presence";

const PAGES = [
  { id: "p1", project_id: "gone", image_path: "company/brochure-pages/1.png" },
  { id: "p2", project_id: "gone", image_path: "company/brochure-pages/2.png" },
  { id: "p3", project_id: "gone", image_path: "company/brochure-pages/3.png" },
  { id: "p4", project_id: "here", image_path: "company/brochure-pages/4.png" },
];

describe("what the page still asks the server to sign", () => {
  it("signs nothing for a project the store no longer has", () => {
    // The delete removes the project from the store at once, but the page keeps
    // its loader data until the router re-runs it. Signing in that window asked
    // for three objects that had just been removed, and the server answered 400
    // three times.
    const known = new Set(["here"]);
    expect(brochurePagesToSign(PAGES, "gone", known)).toEqual([]);
  });

  it("still signs the pages of a project that exists", () => {
    const known = new Set(["here", "gone"]);
    const signed = brochurePagesToSign(PAGES, "gone", known);
    expect(signed.map((page) => page.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("signs nothing when no project is selected", () => {
    expect(brochurePagesToSign(PAGES, null, new Set(["here"]))).toEqual([]);
    expect(brochurePagesToSign(PAGES, "", new Set(["here"]))).toEqual([]);
  });

  it("skips a page with no image path", () => {
    const known = new Set(["here"]);
    expect(
      brochurePagesToSign([{ project_id: "here", image_path: null }], "here", known),
    ).toEqual([]);
  });

  it("treats a project id the store does not know as absent", () => {
    expect(stillExists("gone", new Set(["here"]))).toBe(false);
    expect(stillExists("here", new Set(["here"]))).toBe(true);
  });
});
