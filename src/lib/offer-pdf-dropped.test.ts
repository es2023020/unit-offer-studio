import { describe, expect, it } from "vitest";
import { clientCopyDroppedSpreads } from "@/lib/offer-pdf";
import type { OfferSnapshotInput } from "@/lib/offer-engine";

function snapshot(dossier: Record<string, unknown>, fullProposal = true): OfferSnapshotInput {
  return {
    fullProposal,
    project: { name: "Badya", proposal_dossier: dossier },
    includedBrochurePages: [],
    plans: [],
  } as unknown as OfferSnapshotInput;
}

describe("naming the spreads a client copy leaves out", () => {
  it("names the spreads with nothing sourced instead of dropping them quietly", () => {
    // The defect: 22 spreads in the plan, 17 pages in the PDF, and the person
    // exporting was never told which five were gone.
    const dropped = clientCopyDroppedSpreads(snapshot({}));
    expect(dropped.length).toBeGreaterThan(0);
    const lounges = dropped.find((spread) => /lounges and coworking/i.test(spread.title));
    expect(lounges).toBeDefined();
    expect(lounges?.slot).toBeGreaterThan(0);
  });

  it("names them by the sequence's own title and number, not by an internal key", () => {
    for (const spread of clientCopyDroppedSpreads(snapshot({}))) {
      expect(spread.title).not.toContain("_");
      expect(spread.slot).toBeGreaterThan(0);
    }
  });

  it("stops naming a spread once the project has content for it", () => {
    const before = clientCopyDroppedSpreads(snapshot({}));
    const after = clientCopyDroppedSpreads(
      snapshot({ lounges_coworking_text: "A residents' lounge and shared desks." }),
    );
    expect(before.some((spread) => /lounges and coworking/i.test(spread.title))).toBe(true);
    expect(after.some((spread) => /lounges and coworking/i.test(spread.title))).toBe(false);
    expect(after.length).toBe(before.length - 1);
  });

  it("says nothing when the document is not a full proposal", () => {
    expect(clientCopyDroppedSpreads(snapshot({}, false))).toEqual([]);
  });
});
