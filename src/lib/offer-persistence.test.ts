/**
 * An offer that was refused appeared in the list anyway.
 *
 * The handler built the offer, wrote it to the store, then sent it to the server.
 * Both inserts were refused ("Not a member of this company", then "Offers created
 * from a client must start pending approval") and the page still showed "Saved
 * offers - 1 - Probe Client - Sent" with a PDF button while the offers table held
 * zero rows. Building and keeping are now two steps: nothing is kept until the
 * server has the row.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { buildOffer, commitOffer, listOffers } from "@/lib/workspace-store";
import { setServerWorkspacePayload } from "@/lib/workspace-source";

const INPUT = {
  project_id: "project-1",
  unit_id: "unit-1",
  created_by: "user-1",
  client_name: "Probe Client",
  client_email: "",
  client_phone: "",
  agent_name: "",
  agent_contact: "",
  offer_date: "2026-12-07",
  valid_until: "2026-12-21",
  note: "",
  snapshot: { unit: { code: "A-1" }, plans: [] },
} as unknown as Parameters<typeof buildOffer>[0];

beforeEach(() => {
  setServerWorkspacePayload(null);
});

describe("an offer that the server has not confirmed", () => {
  it("is not in the list until it is kept", () => {
    const before = listOffers().length;
    const draft = buildOffer(INPUT);
    expect(draft.id).toBeTruthy();
    // Building must not save: this is the line that used to put a refused offer
    // on screen.
    expect(listOffers().length).toBe(before);
    commitOffer(draft);
    expect(listOffers().length).toBe(before + 1);
  });
});
