/**
 * Hydration runs once, and it does not ask for itself again.
 *
 * The live bug: the route loader awaited ensureWorkspaceHydrated(), hydration
 * emitted a store change, the root subscriber invalidated the router on every
 * change, and the loader hydrated again. The probe measured the eleven-query
 * batch 33 times in ten seconds, the sign-in button never left "Please wait",
 * and /app rendered the sign-in screen for an account that was signed in.
 *
 * The expected number of hydration batches per sign-in is exactly one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchWorkspace = vi.fn(async () => ({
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
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }) },
  }),
  runSupabaseSync: () => {},
}));

vi.mock("@/lib/supabase-sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase-sync")>()),
  fetchWorkspaceFromSupabase: () => fetchWorkspace(),
}));

const store = await import("@/lib/workspace-store");

beforeEach(() => {
  fetchWorkspace.mockClear();
  store.resetHydrationState();
});

afterEach(() => {
  store.resetHydrationState();
});

describe("hydration", () => {
  it("shares one attempt between concurrent callers", async () => {
    await Promise.all([store.ensureWorkspaceHydrated(), store.ensureWorkspaceHydrated()]);
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
    expect(store.isWorkspaceHydrated()).toBe(true);
  });

  it("does not fetch again once the session is hydrated", async () => {
    await store.ensureWorkspaceHydrated();
    await store.ensureWorkspaceHydrated();
    await store.ensureWorkspaceHydrated();
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
  });

  it("fetches again after a new session starts", async () => {
    await store.ensureWorkspaceHydrated();
    store.resetHydrationState();
    await store.ensureWorkspaceHydrated();
    expect(fetchWorkspace).toHaveBeenCalledTimes(2);
  });
});

describe("server rows reaching the store", () => {
  it("keeps every row it was handed, with counts in equal to counts out", async () => {
    // The live symptom this covers: the API returned 42 projects and the page
    // showed 3, and nothing said where the other 39 went.
    const projects = Array.from({ length: 42 }, (_, index) => ({
      id: `project-${index}`,
      name: `Development ${index}`,
      // Imported rows carry only what the sheet had. A row missing the optional
      // fields must still arrive, not be filtered out.
      created_at: new Date().toISOString(),
    }));
    const units = Array.from({ length: 4822 }, (_, index) => ({
      id: `unit-${index}`,
      code: `U-${index}`,
    }));
    fetchWorkspace.mockResolvedValueOnce({
      projects,
      units,
      buildings: [],
      buildingTypes: [],
      brochurePages: [],
      projectDocuments: [],
      paymentPlans: [],
      offers: [],
      auditLogs: [],
      invites: [],
      users: [],
    } as never);

    await store.ensureWorkspaceHydrated();

    expect(store.isServingFromServer()).toBe(true);
    expect(store.listProjects()).toHaveLength(42);
    expect(store.listUnits()).toHaveLength(4822);
    const trace = store.getHydrationTrace();
    expect(trace.filter((entry) => entry.fetched).at(-1)?.fetched?.projects).toBe(42);
    const applied = trace.filter((entry) => entry.applied).at(-1);
    expect(applied?.applied?.projects).toBe(42);
    expect(applied?.read?.projects).toBe(42);
  });
});

describe("what a store change is allowed to refresh", () => {
  it("marks hydration's own write as hydration, not a person's edit", () => {
    const kinds: string[] = [];
    const unsubscribe = store.subscribeWorkspace((kind) => kinds.push(kind));
    store.applyServerWorkspace({
      users: [],
      invites: [],
      projects: [],
      brochurePages: [],
      buildingTypes: [],
      buildings: [],
      projectDocuments: [],
      units: [],
      paymentPlans: [],
      offers: [],
      auditLogs: [],
      settings: store.getWorkspaceSettings(),
    });
    unsubscribe();
    expect(kinds).toEqual(["hydration"]);
    // Hydration must never invalidate the router: that is the loop.
    expect(store.changeShouldRefreshRoute("hydration")).toBe(false);
  });

  it("still refreshes the route for a person's edit", () => {
    const kinds: string[] = [];
    const unsubscribe = store.subscribeWorkspace((kind) => kinds.push(kind));
    store.updateWorkspaceSettings({ theme: "dark" });
    unsubscribe();
    expect(kinds).toContain("user");
    expect(store.changeShouldRefreshRoute("user")).toBe(true);
  });
});

describe("staying fresh without looping", () => {
  it("refetches when asked on purpose, even though the session is hydrated", async () => {
    await store.ensureWorkspaceHydrated();
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
    await store.refreshWorkspace(0);
    expect(fetchWorkspace).toHaveBeenCalledTimes(2);
  });

  it("does not refetch on the first mount right after hydrating", async () => {
    // The app shell asks for fresh data when it mounts, which is the moment after
    // sign-in hydrated. That must not be a second batch: one sign-in, one batch.
    await store.ensureWorkspaceHydrated();
    await store.refreshWorkspace();
    await store.refreshWorkspace();
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
  });

  it("throttles a burst of focus and navigation events", async () => {
    await store.ensureWorkspaceHydrated();
    await store.refreshWorkspace(0);
    await store.refreshWorkspace(30_000);
    await store.refreshWorkspace(30_000);
    // One hydration plus one deliberate refresh: the rest are inside the window.
    expect(fetchWorkspace).toHaveBeenCalledTimes(2);
  });
});

describe("a refresh while a write is in flight", () => {
  it("waits rather than replacing the store under the write", async () => {
    const { beginWrite, endWrite } = await import("@/lib/workspace-write");
    await store.ensureWorkspaceHydrated();
    beginWrite();
    await store.refreshWorkspace(0);
    // The write owns the state it is about to save; the refresh is skipped.
    expect(fetchWorkspace).toHaveBeenCalledTimes(1);
    endWrite();
    await store.refreshWorkspace(0);
    expect(fetchWorkspace).toHaveBeenCalledTimes(2);
  });
});

/**
 * The company's settings come from the company.
 *
 * They used to be taken from the browser's copy even in server mode, so two people
 * in the same company could open the same screen and see two different AI models or
 * two different default validity periods, and neither would ever see the other's.
 */
describe("company settings in server mode", () => {
  it("takes the stored settings from the server, not the browser's copy", async () => {
    const before = store.getWorkspaceSettings();
    fetchWorkspace.mockResolvedValueOnce({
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
      settings: { ...before, defaultOfferValidityDays: 21, aiModel: "openai/gpt-4o" },
    } as never);

    await store.hydrateFromSupabase();

    const settings = store.getWorkspaceSettings();
    expect(settings.defaultOfferValidityDays).toBe(21);
    expect(settings.aiModel).toBe("openai/gpt-4o");
  });

  it("keeps the value it had when the company has stored nothing", async () => {
    const before = store.getWorkspaceSettings();
    fetchWorkspace.mockResolvedValueOnce({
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
    } as never);

    await store.hydrateFromSupabase();

    expect(store.getWorkspaceSettings().defaultOfferValidityDays).toBe(
      before.defaultOfferValidityDays,
    );
  });
});
