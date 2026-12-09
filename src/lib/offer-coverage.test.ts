import { describe, expect, it } from "vitest";
import { coverageGaps } from "@/lib/offer-pdf";
import type { OfferPagePlanEntry } from "@/lib/proposal-sequence";

/**
 * The page the file was missing.
 *
 * A client copy drops every spread with nothing sourced to print, and that stays right.
 * What was wrong is that the file kept quiet about it: a salesperson was handed a document
 * numbered 1 / 15 when the sequence has 22 spreads, with nothing in it to say whether the
 * app forgot seven pages or the project has nothing for them.
 */
describe("naming the spreads a file leaves out", () => {
  const plan: OfferPagePlanEntry[] = [
    { kind: "brochure", slotKey: "location", slot: 5, pageIndex: 3 },
    { kind: "studio_spread", slotKey: "pools_gym", slot: 11 },
    { kind: "payment_plan", slot: 20, planIndex: 0, label: "A" },
    { kind: "payment_plan_comparison", slot: 21 },
  ];

  it("names each missing spread by the sequence's number and title, with the reason", () => {
    const gaps = coverageGaps(plan, [plan[0]!, plan[2]!]);
    expect(gaps).toEqual([
      {
        slot: 11,
        title: "Pools and gym",
        reason: "The brochure has no page for it, and the project has no copy of its own.",
      },
      {
        slot: 21,
        title: "Payment plan comparison",
        reason: "This offer carries one payment schedule, so there is nothing to compare.",
      },
    ]);
  });

  it("says nothing when every spread printed", () => {
    expect(coverageGaps(plan, plan)).toEqual([]);
  });

  it("gives a page that failed to load its own reason, not the brochure's", () => {
    const gaps = coverageGaps(plan, [plan[1]!, plan[2]!, plan[3]!]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.slot).toBe(5);
    expect(gaps[0]!.reason).toBe("Its brochure page could not be loaded.");
  });

  it("lists them in the document's own order", () => {
    const gaps = coverageGaps(plan, []);
    expect(gaps.map((gap) => gap.slot)).toEqual([5, 11, 20, 21]);
  });
});
