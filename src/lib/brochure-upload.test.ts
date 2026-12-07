/**
 * The brochure upload wrote nothing, four times in a row, while reporting the
 * work as done.
 *
 * The handler built the rows, wrote them to the store, and then read them back
 * out of the store to send to the server. A refresh landing in that window
 * replaced the store with the server's copy, which had no pages yet, so the
 * payload came back empty and the save was skipped. The fix is that the rows to
 * write are the ones the store call returns, not a second read.
 *
 * This test does exactly what the probe saw: assemble the rows, replace the
 * store with an empty server payload before they are written, and assert the
 * rows still reach the database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveBrochurePages } from "@/lib/brochure-save";
import {
  applyServerWorkspace,
  appendBrochurePages,
  getWorkspaceSettings,
  replaceBrochurePages,
  type BrochurePage,
} from "@/lib/workspace-store";
import { setServerWorkspacePayload } from "@/lib/workspace-source";

const PROJECT = "project-brochure-test";

function emptyServerWorkspace() {
  return {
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
    settings: getWorkspaceSettings(),
  };
}

const ROWS = [
  {
    page_number: 1,
    image_path: "brochure-pages/one.png",
    page_type: "cover" as const,
    slot_key: "cover" as const,
    include_in_offer: true,
  },
  {
    page_number: 2,
    image_path: "brochure-pages/two.png",
    page_type: "overview" as const,
    slot_key: "overview" as const,
    include_in_offer: true,
  },
];

beforeEach(() => {
  setServerWorkspacePayload(null);
});

describe("saving an uploaded brochure", () => {
  it("writes the rows the upload produced, even when the store is replaced mid-flight", async () => {
    // A signed-in session, which is when this path runs: the store serves the
    // database's rows, so a local write is not what a read comes back with.
    applyServerWorkspace(emptyServerWorkspace());

    const written = replaceBrochurePages(PROJECT, ROWS);
    expect(written).toHaveLength(2);

    // The refresh that used to empty the payload.
    applyServerWorkspace(emptyServerWorkspace());

    const replace = vi.fn(async (_table: string, _projectId: string, rows: Array<Record<string, unknown>>) => ({
      written: rows.length,
    }));
    const saved = await saveBrochurePages(PROJECT, written, {
      hasSession: async () => true,
      replace,
    });

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]?.[2]).toHaveLength(2);
    expect(saved.saved).toBe(2);
  });

  it("appends every page for the project, so a save cannot delete the ones already there", () => {
    replaceBrochurePages(PROJECT, [ROWS[0]!]);

    const written = appendBrochurePages(PROJECT, [{ image_path: "brochure-pages/three.png" }]);
    const paths = written.map((page: BrochurePage) => page.image_path);
    expect(paths).toContain("brochure-pages/one.png");
    expect(paths).toContain("brochure-pages/three.png");
    expect(written).toHaveLength(2);
  });
});
