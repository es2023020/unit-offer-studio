import { describe, expect, it } from "vitest";
import { planPageTexts, planRereadFill } from "@/lib/brochure-text-reread";

const rows = [
  { id: "p1", page_number: 1, slot_key: "cover", image_path: "a/1.png" },
  { id: "p2", page_number: 2, slot_key: null, image_path: "a/2.png" },
  { id: "p3", page_number: 3, slot_key: "location", image_path: "a/3.png" },
];

describe("reading a brochure again for its text", () => {
  it("gives each row its own page's words, and nothing to a page the file does not have", () => {
    const updates = planPageTexts(rows, ["Cover words.", "", "Five minutes from the ring road."]);
    expect(updates).toEqual([
      { id: "p1", text: "Cover words." },
      // A page with no words is a fact about the brochure, not a failure: the row keeps NULL.
      { id: "p2", text: null },
      { id: "p3", text: "Five minutes from the ring road." },
    ]);
  });

  it("leaves a row alone when the file has fewer pages than the project has rows", () => {
    const updates = planPageTexts(rows, ["Only the first page."]);
    expect(updates.map((update) => update.id)).toEqual(["p1"]);
  });

  it("fills only the spreads a page does not already print, from the words it read", () => {
    const { dossierPatch, fieldSources, filled } = planRereadFill(
      rows,
      [
        "Cover words.",
        "Three swimming pools sit at the centre of the community. The gym opens at six.",
        "Five minutes from the ring road.",
      ],
      {},
      ["location"],
    );
    expect(String(dossierPatch["pools_gym_text"])).toContain("Three swimming pools");
    expect(fieldSources["pools_gym_text"]).toBe(2);
    expect(filled).toContainEqual({ slot: "pools_gym", page: 2 });
    // Location already prints its own page: its words are on the plate, not in a field.
    expect(dossierPatch["location_text"]).toBeUndefined();
  });

  it("never touches a field the operator wrote", () => {
    const { dossierPatch } = planRereadFill(
      rows,
      ["", "The gym opens at six.", ""],
      { pools_gym_text: "Our own words." },
      [],
    );
    expect(dossierPatch["pools_gym_text"]).toBeUndefined();
  });

  it("changes nothing when the file yields no words at all", () => {
    const { dossierPatch, fieldSources } = planRereadFill(rows, ["", "", ""], {}, []);
    expect(dossierPatch).toEqual({});
    expect(fieldSources).toEqual({});
  });
});
