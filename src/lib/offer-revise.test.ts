/**
 * Revising an offer must bring back the plans and the costs it had.
 *
 * These fail on the old code: it matched plans by name only (a renamed plan came
 * back unselected) and it never copied the extra costs into the builder, so the
 * revised offer was cheaper than the original.
 */
import { describe, expect, it } from "vitest";
import { reviseSeed } from "@/lib/offer-revise";
import { matchPlanIds } from "@/lib/offer-plan-match";
import { createOfferSnapshot, type OfferSnapshotInput } from "@/lib/offer-engine";

const projectId = "project-1";

function plan(id: string, name: string, project = projectId) {
  return { id, project_id: project, name };
}

const costs = [
  { id: "club", label: "Club membership", amount: 120_000, kind: "one_time" as const },
  { id: "parking", label: "Parking", amount: 250_000, kind: "one_time" as const },
];

/** A snapshot holds only the plans that were chosen, in the order they were chosen. */
function snapshotWith(entries: Array<{ id?: string; name: string }>, ids?: string[]) {
  return {
    plans: entries.map((entry) => ({ plan: entry })),
    ...(ids ? { planIds: ids } : {}),
    extraCosts: costs,
  };
}

describe("revising an offer", () => {
  it("keeps the extra costs the offer was built with", () => {
    const seed = reviseSeed(
      {
        project_id: projectId,
        snapshot: snapshotWith([{ id: "plan-a", name: "5 years" }], ["plan-a"]),
      },
      [plan("plan-a", "5 years"), plan("plan-b", "8 years")],
    );

    expect(seed.extraCosts.map((cost) => cost.label)).toEqual(["Club membership", "Parking"]);
    expect(seed.extraCosts.map((cost) => cost.amount)).toEqual([120_000, 250_000]);
  });

  it("re-selects a renamed plan by its id", () => {
    const seed = reviseSeed(
      {
        project_id: projectId,
        snapshot: snapshotWith([{ id: "plan-a", name: "5 years" }], ["plan-a"]),
      },
      [plan("plan-a", "5 years (renamed)"), plan("plan-b", "8 years")],
    );

    expect(seed.planIds).toEqual(["plan-a"]);
  });

  it("still opens an old offer that recorded names only", () => {
    const seed = reviseSeed(
      {
        project_id: projectId,
        snapshot: snapshotWith([
          { id: "plan-a", name: "5 years" },
          { id: "plan-b", name: "8 years" },
        ]),
      },
      [plan("plan-a", "5 years"), plan("plan-b", "8 years")],
    );

    expect(seed.planIds).toEqual(["plan-a", "plan-b"]);
  });

  it("falls back to the name when the recorded plan was deleted", () => {
    const snapshot = {
      plans: [{ plan: { id: "plan-gone", name: "8 years" } }],
      planIds: ["plan-gone"],
      extraCosts: costs,
    };

    expect(matchPlanIds(snapshot, [plan("plan-new", "8 years")], projectId)).toEqual(["plan-new"]);
  });

  it("never picks a plan from another project", () => {
    const snapshot = { plans: [{ plan: { id: "plan-x", name: "5 years" } }], planIds: ["plan-x"] };

    expect(matchPlanIds(snapshot, [plan("plan-x", "5 years", "project-2")], projectId)).toEqual([]);
  });

  it("re-selects a renamed plan from the snapshot the app actually stores", () => {
    // What the walk hit: the stored entries carry the plan by name, and the ids
    // live in the snapshot's own list. Nothing in the entry names the id.
    const snapshot = {
      plans: [{ plan: { name: "5 years" } }],
      planIds: ["plan-a"],
      extraCosts: costs,
    };

    expect(matchPlanIds(snapshot, [plan("plan-a", "5 years (renamed)")], projectId)).toEqual([
      "plan-a",
    ]);
  });

  it("keeps the plan id through the snapshot that gets stored", () => {
    const built = createOfferSnapshot({
      project: { name: "Badya" },
      unit: { code: "A-101" } as never,
      building: { id: "b1", code: "B1", master_plan_x: null, master_plan_y: null },
      buildingType: null,
      includedBrochurePages: [],
      plans: [
        {
          plan: { id: "plan-a", name: "5 years" } as never,
          calculation: { installments: [] } as never,
        },
      ],
      planIds: ["plan-a"],
    } as OfferSnapshotInput);
    const stored = JSON.parse(JSON.stringify(built)) as {
      plans: Array<{ plan: { id?: string; name: string } }>;
      planIds?: string[];
    };

    expect(stored.plans[0]?.plan.id).toBe("plan-a");
    expect(stored.planIds).toEqual(["plan-a"]);
  });

  it("does not repeat a plan that appears twice", () => {
    const snapshot = {
      plans: [
        { plan: { id: "plan-a", name: "5 years" } },
        { plan: { id: "plan-a", name: "5 years" } },
      ],
      planIds: ["plan-a", "plan-a"],
    };

    expect(matchPlanIds(snapshot, [plan("plan-a", "5 years")], projectId)).toEqual(["plan-a"]);
  });
});
