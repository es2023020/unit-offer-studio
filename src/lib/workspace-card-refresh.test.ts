/**
 * The cards on a project are drawn from the database's rows.
 *
 * So a write is not on the screen until those rows are read again. The messages
 * were right and the cards were stale: "Uploaded 1-offer1.pdf to the project
 * vault." above a card that still said no documents were saved, a deleted
 * document still listed, and "14 brochure pages are ready to tag" above a
 * brochure card that still said none had been prepared.
 *
 * Each test writes, then asks the store what the card would draw. The rows the
 * server returns carry their own ids, which the browser cannot have guessed, so
 * the assertion only holds if the store read them back after the write.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { reads } = vi.hoisted(() => ({ reads: { count: 0 } }));

const state: { remote: unknown } = { remote: null };

vi.mock("@/lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase")>()),
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }),
      getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
    },
  }),
  runSupabaseSync: () => {},
}));

vi.mock("@/lib/supabase-sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase-sync")>()),
  fetchWorkspaceFromSupabase: async () => {
    reads.count += 1;
    return state.remote;
  },
}));

vi.mock("@/lib/workspace-write", () => ({
  deleteProjectCascade: vi.fn(),
  deleteRow: vi.fn(async () => undefined),
  hasServerSession: async () => true,
  persistRows: vi.fn(async (_table: string, rows: Array<Record<string, unknown>>) => rows),
  replaceRowsForProject: vi.fn(
    async (_table: string, _projectId: string, rows: Array<Record<string, unknown>>) => ({
      rows,
      written: rows.length,
    }),
  ),
  updateRow: vi.fn(),
  writesPending: () => false,
}));

const store = await import("@/lib/workspace-store");
const actions = await import("@/lib/workspace-actions");
const { saveBrochurePages } = await import("@/lib/brochure-save");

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

function document(id: string, name: string) {
  return {
    id,
    project_id: "project-1",
    name,
    category: "other" as const,
    mime_type: "application/pdf",
    size_bytes: 20480,
    file_path: `company/project/vault-other/${name}`,
    created_at: "2026-12-08T00:00:00.000Z",
  };
}

function brochurePage(id: string) {
  return {
    id,
    project_id: "project-1",
    page_number: 1,
    image_path: "company/project/brochure-pages/page-1.png",
    page_type: "cover" as const,
    slot_key: null,
    include_in_offer: true,
    use_studio_layout: false,
    created_at: "2026-12-08T00:00:00.000Z",
  };
}

beforeEach(() => {
  reads.count = 0;
  store.resetHydrationState();
  store.applyServerWorkspace(payload() as never);
  state.remote = null;
});

afterEach(() => {
  store.resetHydrationState();
});

describe("a write reaches the card without a reload", () => {
  it("shows an uploaded document", async () => {
    // The row the database holds, with the id the database gave it.
    state.remote = payload({ projectDocuments: [document("server-doc-1", "1-offer1.pdf")] });

    await actions.saveNewProjectDocument({
      project_id: "project-1",
      name: "1-offer1.pdf",
      category: "other",
      mime_type: "application/pdf",
      size_bytes: 20480,
      file_path: "company/project/vault-other/1-offer1.pdf",
    });

    expect(store.listProjectDocuments().map((item) => item.id)).toEqual(["server-doc-1"]);
  });

  it("drops a deleted document from the card", async () => {
    // The browser still holds a row the database no longer has, and the deleted
    // one it does. The card has to end up showing the database's answer.
    store.applyServerWorkspace(
      payload({
        projectDocuments: [document("doc-1", "1-offer1.pdf"), document("doc-2", "old.pdf")],
      }) as never,
    );
    state.remote = payload();

    await actions.saveProjectDocumentDelete("doc-1");

    expect(store.listProjectDocuments()).toEqual([]);
  });

  it("shows the brochure pages an import just wrote", async () => {
    state.remote = payload({ brochurePages: [brochurePage("server-page-1")] });

    const result = await saveBrochurePages("project-1", [brochurePage("local-page-1")]);

    expect(result.saved).toBe(1);
    expect(store.listBrochurePages().map((page) => page.id)).toEqual(["server-page-1"]);
  });
});
