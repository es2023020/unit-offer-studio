import { describe, expect, it } from "vitest";

import { isInventedText, stripInventedCopy } from "@/lib/offer-legacy-copy";

describe("invented copy hidden inside a longer string", () => {
  it("blanks a title and a sentence that carry the invented hotel brand", () => {
    const saved = stripInventedCopy({
      branded_apartments_title: "Vespera Grand Hotel & Residences Serviced Residences",
      branded_apartments_text:
        "Vespera Grand Hotel & Residences, the branded apartments combine private residential ownership with five-star hospitality management.",
    });
    expect(saved.branded_apartments_title).toBe("");
    expect(saved.branded_apartments_text).toBe("");
  });

  it("keeps a real airport the admin typed themselves", () => {
    const saved = stripInventedCopy({ location_text: "12 minutes from Cairo International Airport." });
    expect(saved.location_text).toBe("12 minutes from Cairo International Airport.");
  });
});

describe("the copy the old template invented", () => {
  it("recognises the strings that shipped to a real client", () => {
    expect(isInventedText("Vespera Grand Hotel & Residences")).toBe(true);
    expect(isInventedText("Elevated Waterfront Living in Fifth Settlement")).toBe(true);
    expect(isInventedText("www.northline-developments.example")).toBe(true);
    expect(isInventedText("19840")).toBe(true);
    expect(isInventedText("Master dressing suite")).toBe(true);
  });

  it("leaves what an admin actually typed alone", () => {
    expect(isInventedText("Mostakbal City, East Cairo")).toBe(false);
    expect(isInventedText("Fairmont")).toBe(false);
    expect(isInventedText("")).toBe(false);
  });
});

describe("a dossier saved before the fix", () => {
  const saved = {
    tagline: "Elevated Waterfront Living in Fifth Settlement",
    hotel_brand: "Vespera Grand Hotel & Residences",
    website: "www.northline-developments.example",
    hotline: "19840",
    overview_text: "Two towers over a shaded courtyard.",
    overview_highlights: [
      "78% landscaped open spaces, water features & shaded pedestrian walkways",
      "Direct access from the north gate",
    ],
    landmarks: [
      { name: "International Airport", travelTime: "18 min", category: "Airport" },
      { name: "Cairo Festival City", travelTime: "9 min", category: "Retail" },
    ],
    developer_track_record: [
      { metric: "22+", label: "Years of development track record" },
      { metric: "18,500+", label: "Homes & commercial units delivered" },
      { metric: "6", label: "Projects in East Cairo" },
    ],
  };

  it("loses the inventions and keeps the real content", () => {
    const clean = stripInventedCopy(saved);
    expect(clean.tagline).toBe("");
    expect(clean.hotel_brand).toBe("");
    expect(clean.website).toBe("");
    expect(clean.hotline).toBe("");
    expect(clean.overview_text).toBe("Two towers over a shaded courtyard.");
    expect(clean.overview_highlights).toEqual(["Direct access from the north gate"]);
    expect(clean.landmarks).toEqual([
      { name: "Cairo Festival City", travelTime: "9 min", category: "Retail" },
    ]);
    expect(clean.developer_track_record).toEqual([
      { metric: "6", label: "Projects in East Cairo" },
    ]);
  });

  it("does not mutate the stored dossier", () => {
    stripInventedCopy(saved);
    expect(saved.hotel_brand).toBe("Vespera Grand Hotel & Residences");
  });
});
