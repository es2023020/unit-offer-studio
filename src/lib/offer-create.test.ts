/**
 * An offer is a server write or it is nothing.
 *
 * With no session the screen used to keep the offer in the browser and say
 * "Offer created." With the unit hold that is worse than a lost offer: it looks
 * like the unit was taken when nothing had taken it.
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

const { saveNewOffer, NO_SESSION_CREATE_MESSAGE } = await import("@/lib/offer-create");
const store = await import("@/lib/workspace-store");

const draft = { id: "offer-1", client_name: "Claire Bennett" };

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

beforeEach(() => {
  store.resetHydrationState();
  store.applyServerWorkspace(payload() as never);
});

describe("creating an offer", () => {
  it("refuses without a server session and says nothing was saved", async () => {
    const create = vi.fn(async () => draft);

    await expect(saveNewOffer(draft, { hasSession: async () => false, create })).rejects.toThrow(
      NO_SESSION_CREATE_MESSAGE,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it("saves through the server when there is a session", async () => {
    const create = vi.fn(async () => ({ ...draft, offer_number: "BADY-2026-0013" }));

    const saved = await saveNewOffer(draft, { hasSession: async () => true, create });

    expect((saved as Record<string, unknown>)["offer_number"]).toBe("BADY-2026-0013");
    expect(create).toHaveBeenCalledWith(draft);
  });
});
