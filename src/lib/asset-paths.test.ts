import { describe, expect, it } from "vitest";
import { collectSnapshotAssetPaths, dossierAssetPaths, isAssetPath } from "@/lib/asset-paths";

describe("asset paths", () => {
  it("accepts an uploaded sb:// path, which the old prefix filter dropped", () => {
    expect(isAssetPath("sb://company-1/project-1/slot/uuid.png")).toBe(true);
  });

  it("accepts a bucket-relative key and the older forms", () => {
    expect(isAssetPath("company-1/project-1/slot/uuid.jpg")).toBe(true);
    expect(isAssetPath("/images/cover.png")).toBe(true);
    expect(isAssetPath("data:image/png;base64,AAA")).toBe(true);
    expect(isAssetPath("https://example.com/a.png")).toBe(true);
  });

  it("rejects copy, which is the point of the filter", () => {
    expect(isAssetPath("Badya’s Business Park is designed to run businesses.")).toBe(false);
    expect(isAssetPath("")).toBe(false);
    expect(isAssetPath(42)).toBe(false);
  });

  it("collects every image the dossier holds, including sb:// slots", () => {
    const paths = dossierAssetPaths({
      overview_image_path: "sb://c/p/slot/a.png",
      facilities_image_path: "sb://c/p/slot/b.png",
      overview_text: "Two bullets of copy.",
      overview_highlights: ["not a path"],
    });
    expect(paths).toEqual(["sb://c/p/slot/a.png", "sb://c/p/slot/b.png"]);
  });
});

describe("collectSnapshotAssetPaths", () => {
  it("walks the dossier so a slot render is signed like a brochure page", () => {
    const paths = collectSnapshotAssetPaths({
      project: {
        master_plan_path: "sb://c/p/plans/master.png",
        proposal_dossier: {
          overview_image_path: "sb://c/p/project-renders/overview.png",
          facilities_image_path: "sb://c/p/project-renders/facilities.png",
          overview_text: "Copy that is not a path.",
        },
      },
      buildingType: { floor_plan_path: "sb://c/p/floor-plans/floor.png" },
      includedBrochurePages: [{ image_path: "sb://c/p/brochure-pages/page-01.png" }],
    });
    expect(paths).toContain("sb://c/p/project-renders/overview.png");
    expect(paths).toContain("sb://c/p/project-renders/facilities.png");
    expect(paths).toContain("sb://c/p/brochure-pages/page-01.png");
    expect(paths).not.toContain("Copy that is not a path.");
  });
});

describe("the cover", () => {
  it("never drops from the client copy, even with an empty dossier", async () => {
    const { slotHasSourcedContent } = await import("@/lib/proposal-sourced");
    expect(slotHasSourcedContent("cover", {})).toBe(true);
  });
});
