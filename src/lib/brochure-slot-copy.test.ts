import { describe, expect, it } from "vitest";
import { fillSpreadsFromBrochure, withBrochureFill } from "@/lib/brochure-slot-copy";

const POOLS_PAGE = {
  page_number: 9,
  slot_key: null,
  image_path: "project/brochure-pages/page-9.png",
  text: "Pools. Three swimming pools sit at the centre of the community. The gym opens at six in the morning and stays open until eleven at night.",
};

describe("filling a spread from the brochure's own words", () => {
  it("gives the spread the developer's sentences, verbatim, with the page they came from", () => {
    const { dossier, sources, filled } = fillSpreadsFromBrochure([POOLS_PAGE], {}, {
      slots: ["pools_gym"],
    });
    const text = String(dossier["pools_gym_text"]);
    expect(text).toContain("Three swimming pools sit at the centre of the community.");
    expect(text).toContain("The gym opens at six in the morning");
    // Nothing is paraphrased: every sentence printed is one the page carries.
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      expect(POOLS_PAGE.text).toContain(sentence);
    }
    expect(sources["pools_gym_text"]).toBe(9);
    expect(filled).toEqual([{ slot: "pools_gym", page: 9 }]);
  });

  it("never overwrites what the operator wrote", () => {
    const { dossier, sources } = fillSpreadsFromBrochure(
      [POOLS_PAGE],
      { pools_gym_text: "Our own words about the pools." },
      { slots: ["pools_gym"] },
    );
    expect(dossier["pools_gym_text"]).toBe("Our own words about the pools.");
    expect(sources["pools_gym_text"]).toBeUndefined();
  });

  it("leaves the spread empty when the brochure says nothing about it", () => {
    // A spread filled with the nearest thing to hand is the defect, not the fix.
    const { dossier, filled } = fillSpreadsFromBrochure(
      [{ page_number: 4, text: "A city of new worlds, built around a green spine." }],
      {},
      { slots: ["restaurants_cafes", "interior_features"] },
    );
    expect(dossier["restaurants_cafes_text"]).toBeUndefined();
    expect(dossier["interior_features_text"]).toBeUndefined();
    expect(filled).toEqual([]);
  });

  it("gives the spread the picture the page prints when it has none of its own", () => {
    const { dossier } = fillSpreadsFromBrochure([POOLS_PAGE], {}, { slots: ["pools_gym"] });
    expect(dossier["pools_gym_image_path"]).toBe(POOLS_PAGE.image_path);
  });

  it("never borrows the plate of a page that already prints in the file", () => {
    const { dossier } = fillSpreadsFromBrochure(
      [{ ...POOLS_PAGE, slot_key: "facilities" }],
      {},
      { slots: ["pools_gym"] },
    );
    expect(dossier["pools_gym_text"]).toContain("Three swimming pools");
    expect(dossier["pools_gym_image_path"]).toBeUndefined();
  });

  it("takes the page that says the most about the spread", () => {
    const { sources } = fillSpreadsFromBrochure(
      [
        { page_number: 2, text: "The pool is open to all residents." },
        {
          page_number: 7,
          text: "The pool deck has a lap pool. The gym has free weights. The fitness studio runs classes.",
        },
      ],
      {},
      { slots: ["pools_gym"] },
    );
    expect(sources["pools_gym_text"]).toBe(7);
  });

  it("prints a sentence once, in the first spread that has a claim on it", () => {
    // One sentence about the community pool used to fill the overview and the pools spread,
    // and the reader met it twice in the same file.
    const page = {
      page_number: 6,
      text: "The community pool opens at dawn. The gym has free weights and two studios.",
    };
    const { dossier } = fillSpreadsFromBrochure([page], {}, { slots: ["overview", "pools_gym"] });
    const printed = [dossier["overview_text"], dossier["pools_gym_text"]]
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    expect(printed.split("The community pool opens at dawn.").length).toBe(2);
  });

  it("skips a page whose text was never read", () => {
    const { filled } = fillSpreadsFromBrochure([{ page_number: 3, text: null }], {}, {
      slots: ["pools_gym"],
    });
    expect(filled).toEqual([]);
  });
});

describe("filling an offer snapshot at export", () => {
  const snapshot = {
    project: { name: "Fixture Waters", proposal_dossier: { tagline: "Water, everywhere" } },
    includedBrochurePages: [{ slot_key: "location", image_path: "p/location.png" }],
  };

  it("fills the spreads the brochure does not already print, and cites the page", () => {
    const filled = withBrochureFill(snapshot, [POOLS_PAGE]);
    const dossier = (filled.project as Record<string, unknown>)["proposal_dossier"] as Record<
      string,
      unknown
    >;
    expect(String(dossier["pools_gym_text"])).toContain("Three swimming pools");
    expect(dossier["tagline"]).toBe("Water, everywhere");
    const sources = (filled.project as Record<string, unknown>)["field_sources"] as Record<
      string,
      unknown
    >;
    expect(sources["pools_gym_text"]).toBe(9);
  });

  it("leaves a spread alone when a brochure page already prints at it", () => {
    const filled = withBrochureFill(snapshot, [
      { page_number: 5, slot_key: "location", text: "Five minutes from the ring road." },
    ]);
    const dossier = (filled.project as Record<string, unknown>)["proposal_dossier"] as Record<
      string,
      unknown
    >;
    expect(dossier["location_text"]).toBeUndefined();
  });

  it("returns the snapshot untouched when there is nothing to fill from", () => {
    expect(withBrochureFill(snapshot, [])).toBe(snapshot);
    expect(withBrochureFill(snapshot, [{ page_number: 1, text: null }])).toBe(snapshot);
  });
});
