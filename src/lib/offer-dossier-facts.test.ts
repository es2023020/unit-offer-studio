import { describe, expect, it } from "vitest";

import { textOrGap, withOnlyEnteredFacts } from "@/lib/offer-dossier-facts";

const TEMPLATE = {
  hotline: "19840",
  disclaimer: "Illustrative only.",
  website: "www.northline-developments.example",
  tagline: "Elevated Waterfront Living in Fifth Settlement",
  overview_highlights: ["78% landscaped open spaces"],
  hotel_brand: "Vespera Grand Hotel & Residences",
  hotel_rooms: 220,
  developer_track_record: [{ metric: "22+", label: "Years of development track record" }],
  developer_history: "over two decades of landmark communities",
  developer_image_path: null,
};

describe("a new project's dossier", () => {
  it("carries no claim the admin did not enter", () => {
    const dossier = withOnlyEnteredFacts(TEMPLATE);
    expect(dossier.website).toBe("");
    expect(dossier.tagline).toBe("");
    expect(dossier.overview_highlights).toEqual([]);
    expect(dossier.hotel_brand).toBe("");
    expect(dossier.hotel_rooms).toBe(0);
    expect(dossier.developer_track_record).toEqual([]);
    expect(dossier.developer_history).toBe("");
  });

  it("keeps the facts that come from the project record", () => {
    const dossier = withOnlyEnteredFacts(TEMPLATE, { hotline: "16555" });
    expect(dossier.hotline).toBe("16555");
    // The project's own disclaimer is a fact about this document, not a claim.
    expect(dossier.disclaimer).toBe("Illustrative only.");
  });

  it("states a gap rather than inventing text", () => {
    expect(textOrGap("")).toBe("Not provided");
    expect(textOrGap(undefined)).toBe("Not provided");
    expect(textOrGap("Two towers over a shaded courtyard.")).toBe(
      "Two towers over a shaded courtyard.",
    );
  });
});
