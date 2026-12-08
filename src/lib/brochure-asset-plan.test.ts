import { describe, expect, it } from "vitest";
import { planAssetUploads } from "@/lib/brochure-asset-plan";
import type { AssetProposal } from "@/lib/brochure-fields";

const masterPlan: AssetProposal = {
  kind: "master_plan",
  pageIndex: 8,
  index: 2,
  width: 1400,
  height: 900,
};

describe("putting a lifted asset on the project", () => {
  it("fills an empty master plan slot and names the page", () => {
    const decisions = planAssetUploads([masterPlan], {});
    expect(decisions).toEqual([
      {
        kind: "master_plan",
        pageIndex: 8,
        index: 2,
        slot: "master_plan_path",
        width: 1400,
        height: 900,
      },
    ]);
  });

  it("leaves a master plan he uploaded alone", () => {
    const decisions = planAssetUploads([masterPlan], {
      master_plan_path: "company/p/master/master.png",
    });
    expect(decisions).toEqual([]);
  });

  it("takes only one asset per slot, and none for a page it cannot name", () => {
    const second: AssetProposal = { ...masterPlan, pageIndex: 0 };
    const decisions = planAssetUploads([second, masterPlan], {});
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.pageIndex).toBe(8);
  });

  it("ignores kinds that have no slot on the project", () => {
    const render: AssetProposal = {
      kind: "render",
      pageIndex: 9,
      index: 1,
      width: 800,
      height: 600,
    };
    expect(planAssetUploads([render], {})).toEqual([]);
  });
});
