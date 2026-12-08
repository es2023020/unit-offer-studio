/**
 * Editing a saved offer in place.
 *
 * The old behaviour: an offer could not be changed at all. "Revise" built a second
 * offer with a new number and left the first in the list, so a corrected price
 * meant two live offers for one unit.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase")>()),
  isSupabaseConfigured: () => false,
  getSupabaseClient: () => null,
  runSupabaseSync: () => {},
}));

vi.mock("@/lib/supabase-sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase-sync")>()),
  fetchWorkspaceFromSupabase: async () => null,
}));

const { offerEditFields, saveOfferEdit } = await import("@/lib/offer-edit");
const store = await import("@/lib/workspace-store");

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    fullProposal: true,
    setupWarnings: [],
    project: { id: "project-1", name: "Badya" },
    unit: { id: "unit-1", code: "D2A8-02-0213", area: 120, listPrice: 5_000_000 },
    building: { id: "building-1", code: "D2A8", master_plan_x: null, master_plan_y: null },
    buildingType: null,
    includedBrochurePages: [],
    plans: [],
    extraCosts: [],
    ...overrides,
  };
}

function offer(overrides: Record<string, unknown> = {}) {
  return {
    id: "offer-1",
    project_id: "project-1",
    unit_id: "unit-1",
    created_by: "user-1",
    offer_number: "BADY-2026-0009",
    client_name: "Claire Bennett",
    client_email: "claire@example.com",
    client_phone: "+1 555 0194",
    agent_name: "Sayed",
    agent_contact: "sayed@example.com",
    offer_date: "2026-12-08",
    valid_until: "2027-01-07",
    note: "Courtyard view.",
    status: "sent",
    approval_status: "approved",
    snapshot: snapshot(),
    created_at: "2026-12-08T00:00:00.000Z",
    ...overrides,
  };
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    projects: [],
    units: [],
    buildings: [],
    buildingTypes: [],
    brochurePages: [],
    projectDocuments: [],
    paymentPlans: [],
    offers: [],
    auditLogs: [],
    invites: [],
    users: [],
    ...overrides,
  };
}

const editInput: import("@/lib/offer-edit").OfferEditInput = {
  project_id: "project-1",
  unit_id: "unit-1",
  client_name: "  Claire Bennett  ",
  client_email: " claire@example.com ",
  client_phone: "+1 555 0194",
  agent_name: "Sayed",
  agent_contact: "sayed@example.com",
  offer_date: "2026-12-08",
  valid_until: "2027-02-06",
  note: "Courtyard view, revised price.",
  snapshot: snapshot({
    unit: { id: "unit-1", code: "D2A8-02-0213", area: 120, listPrice: 4_800_000 },
  }) as never,
};

beforeEach(() => {
  store.resetHydrationState();
  store.applyServerWorkspace(payload() as never);
});

describe("the fields an edit writes", () => {
  it("writes the offer's content and nothing about its identity", () => {
    // A caller that hands over the whole record must not be able to move the
    // number, the creator or the status through an edit.
    const fields = offerEditFields({
      ...editInput,
      id: "other",
      offer_number: "HACK-1",
      created_at: "x",
      created_by: "y",
      status: "accepted",
    } as unknown as typeof editInput);

    expect(fields).toMatchObject({
      client_name: "Claire Bennett",
      client_email: "claire@example.com",
      valid_until: "2027-02-06",
      note: "Courtyard view, revised price.",
    });
    const locked = ["id", "offer_number", "created_at", "created_by", "status", "approval_status"];
    for (const key of locked) {
      expect(fields).not.toHaveProperty(key);
    }
    expect((fields["snapshot"] as { unit: { listPrice: number } }).unit.listPrice).toBe(4_800_000);
  });
});

describe("saving an edit", () => {
  it("patches the existing offer and reads the workspace back", async () => {
    const deps = {
      patch: vi.fn(async () => ({})),
      apply: vi.fn(() => offer()),
      refresh: vi.fn(async () => undefined),
    };

    await saveOfferEdit(offer() as never, editInput, deps as never);

    expect(deps.patch).toHaveBeenCalledTimes(1);
    const [id, fields] = deps.patch.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe("offer-1");
    expect(fields["client_name"]).toBe("Claire Bennett");
    expect(deps.apply).toHaveBeenCalledWith("offer-1", fields);
    expect(deps.refresh).toHaveBeenCalledTimes(1);
  });

  it("changes nothing on screen when the server refuses the edit", async () => {
    const deps = {
      patch: vi.fn(async () => {
        throw new Error("That change was not saved.");
      }),
      apply: vi.fn(() => offer()),
      refresh: vi.fn(async () => undefined),
    };

    await expect(saveOfferEdit(offer() as never, editInput, deps as never)).rejects.toThrow(
      "That change was not saved.",
    );
    expect(deps.apply).not.toHaveBeenCalled();
    expect(deps.refresh).not.toHaveBeenCalled();
  });
});

describe("the row the edit leaves behind", () => {
  it("keeps the offer's number and id and records what changed", () => {
    store.applyServerWorkspace(payload({ offers: [offer()] }) as never);

    const updated = store.updateOfferFields("offer-1", {
      client_name: "Claire Bennett",
      valid_until: "2027-02-06",
    } as never);

    expect(updated.id).toBe("offer-1");
    expect(updated.offer_number).toBe("BADY-2026-0009");
    expect(updated.valid_until).toBe("2027-02-06");
    expect(store.listOffers()).toHaveLength(1);
    expect(store.listAuditLogs().map((entry) => entry.action)).toContain("offer.edited");
  });

  it("refuses to let an edit rewrite the number or the status", () => {
    store.applyServerWorkspace(payload({ offers: [offer()] }) as never);

    const updated = store.updateOfferFields("offer-1", {
      offer_number: "HACK-9",
      status: "accepted",
      client_name: "Someone Else",
    } as never);

    expect(updated.offer_number).toBe("BADY-2026-0009");
    expect(updated.status).toBe("sent");
    expect(updated.client_name).toBe("Someone Else");
  });
});
