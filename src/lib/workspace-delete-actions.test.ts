/**
 * Removing a brochure page and a project document has to reach the database.
 *
 * Both used to rewrite the local copy only, so the row was back on the next
 * read while the screen said it was gone. A brochure page cannot simply be
 * deleted row by row either: its number is unique per project, so the renumbered
 * set goes in one replace request, the same path a brochure upload uses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { session: true };
const deleteRow = vi.fn(async (_table: string, _id: string) => {});
const persistRows = vi.fn(async (_table: string, _rows: Array<Record<string, unknown>>) => {});
const replaceRowsForProject = vi.fn(
  async (_table: string, _projectId: string, _rows: Array<Record<string, unknown>>) => ({
    rows: [],
    written: 0,
  }),
);

vi.mock("@/lib/workspace-write", () => ({
  deleteProjectCascade: vi.fn(),
  deleteRow: (table: string, id: string) => deleteRow(table, id),
  hasServerSession: async () => state.session,
  persistRows: (table: string, rows: Array<Record<string, unknown>>) => persistRows(table, rows),
  replaceRowsForProject: (table: string, projectId: string, rows: Array<Record<string, unknown>>) =>
    replaceRowsForProject(table, projectId, rows),
  updateRow: vi.fn(),
  writesPending: () => false,
}));

import { addBrochurePage, createProjectDocument, listBrochurePages } from "@/lib/workspace-store";
import {
  saveBrochurePageDelete,
  saveNewProjectDocument,
  saveProjectDocumentDelete,
} from "@/lib/workspace-actions";
import { setServerWorkspacePayload } from "@/lib/workspace-source";

const PROJECT = "project-delete-pages";

beforeEach(() => {
  state.session = true;
  deleteRow.mockClear();
  persistRows.mockClear();
  replaceRowsForProject.mockClear();
});

describe("deleting a brochure page", () => {
  it("writes the renumbered set in one request and leaves the page out", async () => {
    const first = addBrochurePage(PROJECT, "p1.png");
    const second = addBrochurePage(PROJECT, "p2.png");
    addBrochurePage(PROJECT, "p3.png");

    await saveBrochurePageDelete(second.id);

    expect(replaceRowsForProject).toHaveBeenCalledTimes(1);
    const [table, projectId, rows] = replaceRowsForProject.mock.calls[0]!;
    expect(table).toBe("brochure_pages");
    expect(projectId).toBe(PROJECT);
    const written = rows as Array<Record<string, unknown>>;
    expect(written.map((row) => row["id"])).not.toContain(second.id);
    expect(written.map((row) => row["page_number"])).toEqual([1, 2]);
    expect(deleteRow).not.toHaveBeenCalled();
    expect(listBrochurePages().some((page) => page.id === second.id)).toBe(false);
    expect(listBrochurePages().some((page) => page.id === first.id)).toBe(true);
  });

  it("deletes the row on its own when it was the last page", async () => {
    const only = addBrochurePage("project-single-page", "only.png");

    await saveBrochurePageDelete(only.id);

    expect(deleteRow).toHaveBeenCalledWith("brochure_pages", only.id);
    expect(replaceRowsForProject).not.toHaveBeenCalled();
  });

  it("touches no database when there is no session", async () => {
    const page = addBrochurePage("project-offline", "offline.png");
    state.session = false;

    await saveBrochurePageDelete(page.id);

    expect(deleteRow).not.toHaveBeenCalled();
    expect(replaceRowsForProject).not.toHaveBeenCalled();
  });
});

describe("deleting a project document", () => {
  it("deletes the row in the database, not only on screen", async () => {
    const doc = createProjectDocument({
      project_id: PROJECT,
      name: "Master plan.pdf",
      category: "master_plan",
      mime_type: "application/pdf",
      size_bytes: 10,
      file_path: "company/project/master-plan.pdf",
    });

    await saveProjectDocumentDelete(doc.id);

    expect(deleteRow).toHaveBeenCalledWith("project_documents", doc.id);
  });
});

describe("deleting a brochure page while the database's rows are serving", () => {
  // The live bug: the store answers from the server payload, so the local delete
  // is not what the next read returns. Reading the pages after it brought the
  // removed page back, and the replace wrote it straight in again: the row
  // survived with the same id and created_at, and its image was already pruned.
  const page = (n: number) => ({
    id: `page-${n}`,
    project_id: "project-server",
    page_number: n,
    image_path: `p${n}.png`,
    page_type: "overview" as const,
    slot_key: null,
    include_in_offer: true,
    use_studio_layout: false,
    created_at: "2026-12-08T00:00:00.000Z",
  });

  it("writes the remaining pages, never the row it was asked to remove", async () => {
    setServerWorkspacePayload({
      projects: [],
      units: [],
      buildings: [],
      buildingTypes: [],
      brochurePages: [page(1), page(2), page(3)],
      projectDocuments: [],
      paymentPlans: [],
      offers: [],
      auditLogs: [],
      invites: [],
      users: [],
    } as never);
    try {
      await saveBrochurePageDelete("page-2");

      expect(replaceRowsForProject).toHaveBeenCalledTimes(1);
      const [, projectId, rows] = replaceRowsForProject.mock.calls[0]!;
      expect(projectId).toBe("project-server");
      const written = rows as Array<Record<string, unknown>>;
      expect(written.map((row) => row["id"])).toEqual(["page-1", "page-3"]);
      expect(written.map((row) => row["page_number"])).toEqual([1, 2]);
    } finally {
      setServerWorkspacePayload(null);
    }
  });
});

describe("storing a project document", () => {
  it("writes the row, so the file is not only in the bucket", async () => {
    const doc = await saveNewProjectDocument({
      project_id: "project-docs",
      name: "Price list.pdf",
      category: "price_list",
      mime_type: "application/pdf",
      size_bytes: 20480,
      file_path: "company/project/vault-price_list/price-list.pdf",
    });

    expect(doc.name).toBe("Price list.pdf");
    expect(persistRows).toHaveBeenCalledTimes(1);
    const [table, rows] = persistRows.mock.calls[0]!;
    expect(table).toBe("project_documents");
    const written = rows as Array<Record<string, unknown>>;
    expect(written).toHaveLength(1);
    expect(written[0]!["file_path"]).toBe("company/project/vault-price_list/price-list.pdf");
    expect(written[0]!["id"]).toBe(doc.id);
  });
});
