import { describe, expect, it } from "vitest";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, developerAmenityLine } from "@/lib/developer-copy";
import { brochurePageSurvivesClientCopy } from "@/lib/proposal-sourced";

describe("amenity line and brochure pages", () => {
  it("prints the Moon Heights sentence for Palm Hills, verbatim with 'including'", () => {
    const line = developerAmenityLine({ developer_name: "Palm Hills Developments" });
    expect(line?.text).toBe(
      "Moon Heights is adorned with a variety of amenities, ensuring an enriched lifestyle for its residents including; Clubhouse, Outdoor Gym, Padel Court, Community Park, Day Care, Kids Playground.",
    );
    expect(line?.source).toBe("Badya brochure, p28 - Moon Heights’s Amenities");
  });

  it("fills the overview with the Introduction bullets and the access page with the routes sentence", () => {
    const overview = applyDeveloperCopy({}, "overview", { developer_name: "Palm Hills Developments" });
    expect(String(overview.dossier["overview_text"])).toContain(
      "BADYA is the first city developed by Palm Hills in partnership with the government.",
    );
    expect(String(overview.dossier["overview_text"])).toContain(
      "in a strategic location that links between old and new October city.",
    );
    expect(overview.sources).toEqual(["Badya brochure, p4 - Introduction"]);
    expect(DEVELOPER_PARAGRAPHS.accessRoutes.text).toBe("BADYA is accessible from 4 different routes.");
  });

  it("prints no Palm Hills sentence under another developer", () => {
    const other = applyDeveloperCopy({}, "overview", { developer_name: "Mountain View" });
    expect(other.dossier["overview_text"]).toBeUndefined();
    expect(other.sources).toEqual([]);
  });

  it("never prints another developer's amenities under their name", () => {
    expect(developerAmenityLine({ developer_name: "Mountain View" })).toBeNull();
    expect(developerAmenityLine({})).toBeNull();
  });

  it("drops a brochure page whose image did not load, but keeps it in the draft", () => {
    expect(brochurePageSurvivesClientCopy("client", false)).toBe(false);
    expect(brochurePageSurvivesClientCopy("client", true)).toBe(true);
    expect(brochurePageSurvivesClientCopy("draft", false)).toBe(true);
  });
});
