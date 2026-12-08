import { describe, expect, it } from "vitest";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS } from "@/lib/developer-copy";
import { brochurePageSurvivesClientCopy } from "@/lib/proposal-sourced";

describe("amenity line and brochure pages", () => {
  it("cites no page the stored brochure does not have", () => {
    // The stored file has 31 pages and does not contain the Moon Heights section at all,
    // so nothing may cite page 28 of it. A citation that cannot be checked is not one.
    const sources = Object.values(DEVELOPER_PARAGRAPHS).map((paragraph) => paragraph.source);
    expect(sources.some((source) => /p28\b/.test(source))).toBe(false);
    const text = Object.values(DEVELOPER_PARAGRAPHS)
      .map((paragraph) => paragraph.text)
      .join(" ");
    expect(text).not.toContain("Moon Heights");
  });

  it("splits the Introduction between the overview and the developer spread", () => {
    const overview = applyDeveloperCopy({}, "overview", { developer_name: "Palm Hills Developments" });
    expect(String(overview.dossier["overview_text"])).toContain(
      "in a strategic location that links between old and new October city.",
    );
    // The first-city line is the developer's own credential and prints on their spread.
    expect(String(overview.dossier["overview_text"])).not.toContain(
      "first city developed by Palm Hills",
    );
    // The developer spread is sourced to the company's own disclosures, so no brochure
    // paragraph is wired to it; the p8 inventory prints on the plate that carries it.
    const developer = applyDeveloperCopy({}, "about_developer", {
      developer_name: "Palm Hills Developments",
    });
    expect(developer.dossier["developer_history"]).toBeUndefined();
    expect(developer.sources).toEqual([]);
    expect(overview.sources).toEqual(["Badya brochure, p4 - Introduction"]);
    expect(DEVELOPER_PARAGRAPHS.accessRoutes.text).toBe("BADYA is accessible from 4 different routes.");
  });

  it("prints no Palm Hills sentence under another developer", () => {
    const other = applyDeveloperCopy({}, "overview", { developer_name: "Mountain View" });
    expect(other.dossier["overview_text"]).toBeUndefined();
    expect(other.sources).toEqual([]);
  });

  it("drops a brochure page whose image did not load, but keeps it in the draft", () => {
    expect(brochurePageSurvivesClientCopy("client", false)).toBe(false);
    expect(brochurePageSurvivesClientCopy("client", true)).toBe(true);
    expect(brochurePageSurvivesClientCopy("draft", false)).toBe(true);
  });
});
