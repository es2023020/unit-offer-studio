/**
 * A save that never reaches the database must not look like a save.
 *
 * While the workspace is served from the server, a write with no session changes
 * nothing there. The browser's own copy used to take the change anyway, so the
 * screen said it was saved and the next read put the old row back: on this app
 * that means an offer built on a change that was never stored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const write = vi.hoisted(() => ({
  updateRow: vi.fn(async () => ({ id: "p1", master_plan_path: "sb://server/row.png" })),
  hasServerSession: vi.fn(async () => true),
  persistRows: vi.fn(async () => []),
  replaceRowsForProject: vi.fn(async () => ({ rows: [], written: 0 })),
  deleteRow: vi.fn(async () => undefined),
  deleteProjectCascade: vi.fn(async () => null),
  updateProject: vi.fn((id: string, values: Record<string, unknown>) => ({ id, ...values })),
  refreshWorkspace: vi.fn(async () => undefined),
}));

const source = vi.hoisted(() => ({ serving: true }));

vi.mock("@/lib/workspace-write", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-write")>()),
  updateRow: write.updateRow,
  hasServerSession: write.hasServerSession,
  persistRows: write.persistRows,
  replaceRowsForProject: write.replaceRowsForProject,
  deleteRow: write.deleteRow,
  deleteProjectCascade: write.deleteProjectCascade,
}));

vi.mock("@/lib/workspace-source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-source")>()),
  isServingFromServer: () => source.serving,
}));

vi.mock("@/lib/workspace-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-store")>()),
  updateProject: write.updateProject,
  refreshWorkspace: write.refreshWorkspace,
}));

const { saveBuildingPin, saveProjectPatch } = await import("@/lib/workspace-actions");

beforeEach(() => {
  write.updateRow.mockClear();
  write.hasServerSession.mockClear();
  write.updateProject.mockClear();
  write.refreshWorkspace.mockClear();
  write.hasServerSession.mockResolvedValue(true);
  source.serving = true;
});

describe("a save with no session while the server serves the workspace", () => {
  it("fails visibly instead of pretending the change was saved", async () => {
    write.hasServerSession.mockResolvedValue(false);
    await expect(saveProjectPatch("p1", { master_plan_path: "sb://new/plan.png" })).rejects.toThrow(
      /not saved/i,
    );
    expect(write.updateRow).not.toHaveBeenCalled();
  });

  it("leaves the store untouched, so no panel can show the refused change", async () => {
    write.hasServerSession.mockResolvedValue(false);
    await expect(saveProjectPatch("p1", { master_plan_path: "sb://new/plan.png" })).rejects.toThrow();
    expect(write.updateProject).not.toHaveBeenCalled();
  });

  it("applies the same rule to every other row that goes through the same path", async () => {
    write.hasServerSession.mockResolvedValue(false);
    // A building pin writes the database only, so nothing in the store can mask it.
    await expect(saveBuildingPin("b1", 10, 20)).rejects.toThrow(/not saved/i);
    expect(write.updateRow).not.toHaveBeenCalled();
  });
});

describe("a local workspace with no server behind it", () => {
  it("saves to the browser copy, because that is the workspace", async () => {
    write.hasServerSession.mockResolvedValue(false);
    source.serving = false;
    await expect(saveProjectPatch("p1", { master_plan_path: "local://plan.png" })).resolves.toBeUndefined();
    expect(write.updateRow).not.toHaveBeenCalled();
    expect(write.updateProject).toHaveBeenCalledWith("p1", { master_plan_path: "local://plan.png" });
  });
});

describe("a signed-in save", () => {
  it("writes to the database and keeps the row the server returned", async () => {
    await saveProjectPatch("p1", { master_plan_path: "sb://new/plan.png" });
    expect(write.updateRow).toHaveBeenCalledWith("projects", "p1", { master_plan_path: "sb://new/plan.png" });
    expect(write.updateProject).toHaveBeenLastCalledWith("p1", { id: "p1", master_plan_path: "sb://server/row.png" });
    expect(write.refreshWorkspace).toHaveBeenCalledWith(0);
  });
});
