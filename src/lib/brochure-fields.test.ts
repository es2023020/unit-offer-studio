import { describe, expect, it } from "vitest";
import { extractProjectFields } from "@/lib/brochure-fields";
import type { BrochureParse } from "@/lib/brochure-parse";

/**
 * The page text below is the real Badya brochure, pages 1 to 15, as pdftotext
 * read it. The page numbers are the file's own, so a proposal that comes back
 * with page 4 means page 4 of that brochure.
 */
const PAGES: Array<[number, string]> = [
  [1, "BADYÃ   A CITY OF NEW WORLDS"],
  [
    4,
    "INTRODUCTION • BADYÃ is the first city developed by Palm Hills in partnership with the government. • BADYÃ is located in the heart of the new 6th of October city, in a strategic location that links between old and new October city.",
  ],
  [5, "BADYÃ IS CENTRAL Outside Connectivity • BADYÃ is well connected"],
  [7, "INSIDE CONNECTIVITY • BADYÃ is interconnected by a green spine and main pathway"],
  [
    8,
    "BADYÃ IS SELF-SUFFICIENT • Internationally accredited universities, schools and nurseries • Luxury sports club and championship venues (Biggest sport club in the west) • Green office spaces and cutting edge administration buildings • Urban residential units and inspired landscaping, all interconnected",
  ],
  [10, "BADYÃ GIVES YOU THE CHOICE OF THE LIFE YOU WANT"],
  [
    14,
    "THE GREEN & ACTIVE CITY (4 TYPES OF PARKS) 95% of the population is 2 minutes away from any park",
  ],
];

function parseOf(
  pages: Array<[number, string]>,
  images: BrochureParse["images"] = [],
): BrochureParse {
  return {
    pageCount: pages.length,
    pages: pages.map(([pageIndex, text]) => ({ pageIndex, text })),
    images,
  };
}

describe("what the brochure says, and where", () => {
  it("takes the tagline from the cover and names page 1", () => {
    const result = extractProjectFields(parseOf(PAGES), { projectName: "Badya" });
    const tagline = result.fields.find((item) => item.field === "tagline");
    expect(tagline).toEqual({ field: "tagline", value: "A CITY OF NEW WORLDS", pageIndex: 1 });
  });

  it("finds the tagline even when the parse has joined the cover's lines", () => {
    // This is what the driver actually produces: runs joined with single spaces.
    const result = extractProjectFields(parseOf([[1, "BADYÃ A CITY OF NEW WORLDS"]]), {
      projectName: "Badya",
    });
    const tagline = result.fields.find((item) => item.field === "tagline");
    expect(tagline).toEqual({ field: "tagline", value: "A CITY OF NEW WORLDS", pageIndex: 1 });
  });

  it("takes the description from the introduction page and names page 4", () => {
    const result = extractProjectFields(parseOf(PAGES));
    const description = result.fields.find((item) => item.field === "description");
    expect(description?.pageIndex).toBe(4);
    expect(description?.value).toContain("first city developed by Palm Hills");
  });

  it("lists the amenities the self-sufficiency page states, and names page 8", () => {
    const result = extractProjectFields(parseOf(PAGES));
    const amenities = result.fields.find((item) => item.field === "amenities");
    expect(amenities?.pageIndex).toBe(8);
    expect(amenities?.value.split("\n")).toHaveLength(4);
    expect(amenities?.value).toContain("Internationally accredited universities");
  });

  it("proposes no payment plan when no page states one", () => {
    const result = extractProjectFields(parseOf(PAGES));
    expect(result.fields.some((item) => item.field === "payment_plan")).toBe(false);
  });

  it("takes the terms sentence, not the schedule table under it", () => {
    // A real offer page: the terms are one sentence, then a 48-row table follows.
    const page =
      "PER-OFFER PAYMENT PLAN A Payment Plan A · Palm Hills Badya - 1.5% down payment, 12 years quarterly instalments " +
      "1 Down payment (1.5% on signing) Dec 15, 2026 1.50% EGP 245,569.00 " +
      "2 Quarterly instalment 1/48 Mar 15, 2027 2.05% EGP 335,952.00";
    const result = extractProjectFields(parseOf([[7, page]]));
    const plan = result.fields.find((item) => item.field === "payment_plan");
    expect(plan?.pageIndex).toBe(7);
    expect(plan?.value).toContain("1.5% down payment");
    expect(plan?.value.length).toBeLessThan(120);
    expect(plan?.value).not.toContain("EGP 335,952");
  });

  it("proposes a payment plan only when the page actually states terms", () => {
    const result = extractProjectFields(
      parseOf([...PAGES, [21, "PAYMENT PLAN 5% down payment, 7 years installments, quarterly"]]),
    );
    const plan = result.fields.find((item) => item.field === "payment_plan");
    expect(plan?.pageIndex).toBe(21);
    expect(plan?.value).toContain("5% down payment");
  });

  it("lifts the largest image on the self-sufficiency page as the master plan, with its page", () => {
    const result = extractProjectFields(
      parseOf(PAGES, [
        { pageIndex: 8, index: 1, width: 200, height: 120, dataUrl: "small" },
        { pageIndex: 8, index: 2, width: 1400, height: 900, dataUrl: "aerial" },
        { pageIndex: 9, index: 1, width: 3000, height: 2000, dataUrl: "photo plate" },
      ]),
    );
    expect(result.assets).toEqual([
      { kind: "master_plan", pageIndex: 8, index: 2, width: 1400, height: 900 },
    ]);
  });

  it("lifts the images of a page of plates as renders, with that page", () => {
    const result = extractProjectFields(
      parseOf(
        [
          [9, "ROOF TOP RESTAURANTS PARKS Gems School Badyã University CLUBHOUSE LIVING STREETS"],
          [22, "CLUBHOUSE amenities include a gym"],
        ],
        [
          { pageIndex: 9, index: 1, width: 800, height: 600, dataUrl: "plate 1" },
          { pageIndex: 9, index: 2, width: 800, height: 600, dataUrl: "plate 2" },
          { pageIndex: 22, index: 1, width: 900, height: 700, dataUrl: "single photo" },
        ],
      ),
    );
    expect(result.assets.filter((item) => item.kind === "render")).toEqual([
      { kind: "render", pageIndex: 9, index: 1, width: 800, height: 600 },
      { kind: "render", pageIndex: 9, index: 2, width: 800, height: 600 },
    ]);
  });

  it("lifts a floor plan only from a page that says it holds one", () => {
    const result = extractProjectFields(
      parseOf(
        [
          [17, "TYPICAL FLOOR PLAN - APARTMENT TYPE A"],
          [18, "APARTMENT TYPE B 120 sqm"],
        ],
        [
          { pageIndex: 17, index: 1, width: 1000, height: 1400, dataUrl: "plan" },
          { pageIndex: 18, index: 1, width: 1000, height: 1400, dataUrl: "unlabelled drawing" },
        ],
      ),
    );
    expect(result.assets.filter((item) => item.kind === "floor_plan")).toEqual([
      { kind: "floor_plan", pageIndex: 17, index: 1, width: 1000, height: 1400 },
    ]);
  });

  it("proposes nothing at all for a brochure with no recognisable pages", () => {
    const result = extractProjectFields(
      parseOf([
        [1, ""],
        [2, "   "],
      ]),
    );
    expect(result).toEqual({ fields: [], assets: [] });
  });
});
