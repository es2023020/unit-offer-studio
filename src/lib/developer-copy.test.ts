import { describe, expect, it } from "vitest";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, slotHasDeveloperCopy } from "@/lib/developer-copy";
import { slotHasSourcedContent } from "@/lib/proposal-sourced";

describe("developer copy", () => {
  it("fills an empty spread with the brochure paragraph and its page", () => {
    const { dossier, sources } = applyDeveloperCopy({}, "facilities");
    expect(String(dossier["facilities_intro"])).toContain("Palm Hills Sports Club in Badya, founded in 2006");
    expect(sources).toEqual([DEVELOPER_PARAGRAPHS.sportsClub.source]);
  });

  it("carries no sentence the stored brochure cannot back", () => {
    // The Moon Heights amenities line was here, citing "Badya brochure, p28". The
    // stored 31-page brochure has no such page text: a citation to a page the app
    // does not hold is worse than a blank spread, so it is gone and nothing like it
    // may come back through this table.
    const all = Object.values(DEVELOPER_PARAGRAPHS) as Array<{ text: string }>;
    expect(all.some((paragraph) => /moon\s*heights/i.test(paragraph.text))).toBe(false);
    const facilities = applyDeveloperCopy({}, "facilities");
    expect(String(facilities.dossier["facilities_intro"])).not.toMatch(/moon heights/i);
  });

  it("never overwrites what the operator wrote", () => {
    const { dossier, sources } = applyDeveloperCopy({ facilities_intro: "Our own words." }, "facilities");
    expect(dossier["facilities_intro"]).toBe("Our own words.");
    expect(sources).toEqual([]);
  });

  it("makes a brochure-backed spread survive the client strip", () => {
    expect(slotHasSourcedContent("business_dining", {})).toBe(true);
    expect(slotHasSourcedContent("entertainment", {})).toBe(true);
    expect(slotHasSourcedContent("location", {})).toBe(true);
    expect(slotHasSourcedContent("facilities", {})).toBe(true);
    expect(slotHasSourcedContent("interior_intro", {})).toBe(false);
    expect(slotHasSourcedContent("lounges_coworking", {})).toBe(false);
    expect(slotHasDeveloperCopy("overview")).toBe(true);
    expect(slotHasDeveloperCopy("about_developer")).toBe(true);
  });
});
