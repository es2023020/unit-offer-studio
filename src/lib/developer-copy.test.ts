import { describe, expect, it } from "vitest";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, slotHasDeveloperCopy } from "@/lib/developer-copy";
import { slotHasSourcedContent } from "@/lib/proposal-sourced";

describe("developer copy", () => {
  it("fills an empty spread with the brochure paragraph and its page", () => {
    const { dossier, sources } = applyDeveloperCopy({}, "facilities");
    expect(String(dossier["facilities_intro"])).toContain("Palm Hills Sports Club in Badya, founded in 2006");
    expect(String(dossier["facilities_intro"])).toContain("including; Clubhouse, Outdoor Gym, Padel Court");
    expect(sources).toEqual([
      DEVELOPER_PARAGRAPHS.sportsClub.source,
      DEVELOPER_PARAGRAPHS.moonHeightsAmenities.source,
    ]);
  });

  it("never overwrites what the operator wrote", () => {
    const { dossier, sources } = applyDeveloperCopy({ facilities_intro: "Our own words." }, "facilities");
    expect(dossier["facilities_intro"]).toBe("Our own words.");
    expect(sources).toEqual([]);
  });

  it("keeps the developer's wording untouched, including their semicolon", () => {
    const { dossier } = applyDeveloperCopy({}, "facilities");
    expect(String(dossier["facilities_intro"])).toContain(
      "residents including; Clubhouse, Outdoor Gym, Padel Court, Community Park, Day Care, Kids Playground.",
    );
  });

  it("makes a brochure-backed spread survive the client strip", () => {
    expect(slotHasSourcedContent("business_dining", {})).toBe(true);
    expect(slotHasSourcedContent("entertainment", {})).toBe(true);
    expect(slotHasSourcedContent("location", {})).toBe(true);
    expect(slotHasSourcedContent("facilities", {})).toBe(true);
    expect(slotHasSourcedContent("interior_intro", {})).toBe(false);
    expect(slotHasSourcedContent("lounges_coworking", {})).toBe(false);
    expect(slotHasDeveloperCopy("overview")).toBe(true);
    expect(slotHasDeveloperCopy("about_developer")).toBe(false);
  });
});
