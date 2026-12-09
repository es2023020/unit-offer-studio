import { describe, expect, it } from "vitest";
import {
  applyDeveloperCopy,
  DEVELOPER_PARAGRAPHS,
  developerCopyApplies,
  slotHasDeveloperCopy,
} from "@/lib/developer-copy";
import { slotHasSourcedContent } from "@/lib/proposal-sourced";

describe("developer copy", () => {
  it("leaves the facilities spread to the plate that prints its page", () => {
    // The plate at that position is the developer's self-sufficiency page, inventory and
    // all, so the spread takes no copy of its own and cannot say the same thing twice.
    const { dossier, sources } = applyDeveloperCopy({}, "facilities");
    expect(dossier["facilities_intro"]).toBeUndefined();
    expect(sources).toEqual([]);
  });

  it("puts the sports club on the pools and gym spread, where it prints", () => {
    const { dossier, sources } = applyDeveloperCopy({}, "pools_gym");
    const text = String(dossier["pools_gym_text"]);
    expect(text).toContain("Palm Hills Sports Club in Badya, founded in 2006");
    expect(text).toContain("The Sport Parks will feature in every district");
    expect(text).toContain("Rob Ehrens");
    expect(sources).toContain(DEVELOPER_PARAGRAPHS.sportParks.source);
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

  it("keeps the developer's wording untouched", () => {
    const { dossier } = applyDeveloperCopy({}, "pools_gym");
    expect(String(dossier["pools_gym_text"])).toContain("founded in 2006, is now the largest of its kind");
  });

  it("makes a brochure-backed spread survive the client strip", () => {
    const palmHills = { developerCopy: true };
    expect(slotHasSourcedContent("business_dining", {}, palmHills)).toBe(true);
    expect(slotHasSourcedContent("entertainment", {}, palmHills)).toBe(true);
    expect(slotHasSourcedContent("location", {}, palmHills)).toBe(true);
    // The facilities position prints the developer's own page as a plate, so it takes no
    // copy of its own; the plate survives on its image, not on a paragraph.
    expect(slotHasSourcedContent("facilities", {}, palmHills)).toBe(false);
    expect(slotHasSourcedContent("interior_intro", {}, palmHills)).toBe(false);
    expect(slotHasSourcedContent("lounges_coworking", {}, palmHills)).toBe(true);
    expect(slotHasDeveloperCopy("overview")).toBe(true);
    // The developer spread runs on the company's own record, not on brochure copy.
    expect(slotHasDeveloperCopy("about_developer")).toBe(false);
    expect(slotHasSourcedContent("about_developer", {}, palmHills)).toBe(true);
  });

  it("does not count copy that will never print for this project", () => {
    // The defect behind the empty pages: Hacienda Waters' pools and lounges spreads printed
    // a title, one line and an empty image frame in a client copy. This answered yes for
    // every project, while applyDeveloperCopy refuses Palm Hills' words under another
    // developer's name - so the spread was kept and had nothing to fill it.
    expect(slotHasSourcedContent("pools_gym", {})).toBe(false);
    expect(slotHasSourcedContent("lounges_coworking", {})).toBe(false);
    expect(slotHasSourcedContent("business_dining", {})).toBe(false);
    // The operator's own words still count, whoever the developer is.
    expect(slotHasSourcedContent("pools_gym", { pools_gym_text: "Two pools and a gym." })).toBe(
      true,
    );
  });

  it("answers only for the developer whose brochure the paragraphs came from", () => {
    expect(developerCopyApplies({ developer_name: "Palm Hills" })).toBe(true);
    expect(developerCopyApplies({ developer_name: "Palm Hills Developments" })).toBe(true);
    expect(developerCopyApplies({ developer_name: "Hacienda Waters" })).toBe(false);
    expect(developerCopyApplies({})).toBe(false);
    expect(developerCopyApplies(undefined)).toBe(false);
  });
});
