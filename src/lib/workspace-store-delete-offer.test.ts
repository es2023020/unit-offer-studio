import { beforeEach, describe, expect, it, vi } from "vitest";

// The store's delete has to reach the database. It used to rewrite the local copy
// only, so the row was back on the next refresh: the button looked like it worked
// and the offer was still there.
//
// It also has to go by id. It went through the filter path with {id}, which the
// route only allows a project id on, so the button answered "Nothing to delete."
// and the offer stayed on screen.
const state = { session: true, refuse: false };
const deleteRow = vi.fn(async (_table: string, _id: string) => {
  if (state.refuse) throw new Error("That change was not saved.");
});

vi.mock("@/lib/workspace-write", () => ({
  deleteRow: (table: string, id: string) => deleteRow(table, id),
  hasServerSession: async () => state.session,
  writesPending: () => false,
}));

import { buildOffer, commitOffer, deleteOffer, listOffers } from "@/lib/workspace-store";

function throwawayOffer(client: string) {
  return buildOffer({
    project_id: "project-1",
    unit_id: null,
    created_by: "user-1",
    client_name: client,
    client_email: "",
    client_phone: "",
    agent_name: "probe10-admin",
    agent_contact: "",
    offer_date: "2026-12-08",
    valid_until: "2026-12-31",
    note: "",
    snapshot: {
      project: {},
      unit: { code: "A-101" },
      plans: [],
      includedBrochurePages: [],
    } as never,
  });
}

describe("deleting an offer", () => {
  beforeEach(() => {
    state.session = true;
    state.refuse = false;
    deleteRow.mockClear();
  });

  it("sends the delete by id, then drops the local copy", async () => {
    const offer = commitOffer(throwawayOffer("Checkpoint one"));
    await deleteOffer(offer.id);
    expect(deleteRow).toHaveBeenCalledWith("offers", offer.id);
    expect(listOffers().some((item) => item.id === offer.id)).toBe(false);
  });

  it("keeps the offer when the database refuses the delete", async () => {
    const offer = commitOffer(throwawayOffer("Checkpoint two"));
    state.refuse = true;
    await expect(deleteOffer(offer.id)).rejects.toThrow();
    // Still there: the screen must not claim a delete the database did not take.
    expect(listOffers().some((item) => item.id === offer.id)).toBe(true);
  });

  it("still deletes locally when there is no session to delete with", async () => {
    const offer = commitOffer(throwawayOffer("Checkpoint three"));
    state.session = false;
    await deleteOffer(offer.id);
    expect(deleteRow).not.toHaveBeenCalled();
    expect(listOffers().some((item) => item.id === offer.id)).toBe(false);
  });
});
