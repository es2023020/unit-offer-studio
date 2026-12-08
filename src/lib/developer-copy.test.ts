import { describe, expect, it } from "vitest";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, slotHasDeveloperCopy } from "@/lib/developer-copy";
import { slotHasSourcedContent } from "@/lib/proposal-sourced";

describe("developer copy", () => {
  it("fills an empty spread with the brochure paragraph and its page", () => {
    const { dossier, sources } = applyDeveloperCopy({}, "facilities", {
      name: "Badya",
      developer_name: "Palm Hills Developments",
    });
    expect(String(dossier["facilities_intro"])).toContain("Palm Hills Sports Club in Badya, founded in 2006");
    // Moon Heights' amenities page belongs to Moon Heights, so only the club paragraph prints.
    expect(String(dossier["facilities_intro"])).not.toContain("including; Clubhouse, Outdoor Gym");
    expect(sources).toEqual([DEVELOPER_PARAGRAPHS.sportsClub.source]);
  });

  it("never overwrites what the operator wrote", () => {
    const { dossier, sources } = applyDeveloperCopy({ facilities_intro: "Our own words." }, "facilities");
    expect(dossier["facilities_intro"]).toBe("Our own words.");
    expect(sources).toEqual([]);
  });

  it("keeps the developer's wording untouched, including their semicolon", () => {
    const { dossier } = applyDeveloperCopy({}, "facilities", {
      name: "Badya",
      developer_name: "Palm Hills Developments",
    });
    expect(String(dossier["facilities_intro"])).toContain(
      "So, whether you are a seasoned athlete or a weekend warrior aiming to shed some stones",
    );
  });

  it("never prints another development's page under this project's name", () => {
    const badya = applyDeveloperCopy({}, "facilities", { name: "Badya", developer_name: "Palm Hills Developments" });
    expect(String(badya.dossier["facilities_intro"])).not.toContain("Moon Heights");
    expect(badya.sources).toEqual([DEVELOPER_PARAGRAPHS.sportsClub.source]);
    // The same page is Moon Heights' own when Moon Heights is what is being offered.
    const moon = applyDeveloperCopy({}, "facilities", {
      name: "Moon Heights",
      developer_name: "Palm Hills Developments",
    });
    expect(String(moon.dossier["facilities_intro"])).toContain("Moon Heights is adorned");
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
