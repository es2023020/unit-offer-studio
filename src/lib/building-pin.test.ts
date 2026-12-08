/**
 * Pinning a building on the numbered plan, and the floor-plan type next to it.
 *
 * Both were local-only writes: the click updated the browser's copy and nothing
 * was sent, so the pin and the type were gone on reload. The pin is placed by
 * clicking, often eleven buildings in a row, so the write has to keep the last
 * click per building without losing or mixing up the others.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const save = vi.hoisted(() => ({
  updateRow: vi.fn(async () => ({})),
  hasServerSession: vi.fn(async () => true),
  persistRows: vi.fn(async () => []),
  replaceRowsForProject: vi.fn(async () => ({ rows: [], written: 0 })),
  deleteRow: vi.fn(async () => undefined),
  deleteProjectCascade: vi.fn(async () => null),
  writesPending: () => false,
}));

vi.mock("@/lib/workspace-write", () => save);

// The store's own copy of the row is not what this test is about, and there is no
// building to patch in an empty store.
vi.mock("@/lib/workspace-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-store")>()),
  updateBuilding: vi.fn((id: string, patch: Record<string, unknown>) => ({ id, ...patch })),
}));

const { createPinWriter } = await import("@/lib/building-pin");
const { saveBuildingPatch, saveBuildingPin } = await import("@/lib/workspace-actions");

beforeEach(() => {
  save.updateRow.mockClear();
  save.hasServerSession.mockClear();
});

describe("eleven buildings pinned in a row", () => {
  it("keeps the last click on a building when its writes finish out of order", async () => {
    const order: string[] = [];
    let releaseFirst: (() => void) | null = null;
    const writer = createPinWriter(async (id, x, y) => {
      order.push(`${id}:${x},${y}`);
      if (x === 10) await new Promise<void>((resolve) => (releaseFirst = resolve));
    });

    const first = writer.write("b1", 10, 10);
    const second = writer.write("b1", 20, 20);

    // The second click on the same building waits for the first write: a slow
    // first write must not land after the second and put the old pin back.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["b1:10,10"]);
    expect(writer.pending("b1")).toBe(true);

    releaseFirst!();
    await Promise.all([first, second]);
    expect(order).toEqual(["b1:10,10", "b1:20,20"]);
    expect(writer.pending("b1")).toBe(false);
  });

  it("does not hold one building's write behind another's", async () => {
    const started: string[] = [];
    let releaseFirst: (() => void) | null = null;
    const writer = createPinWriter((id) => {
      started.push(id);
      if (id === "b1") return new Promise<void>((resolve) => (releaseFirst = resolve));
      return Promise.resolve();
    });

    const slow = writer.write("b1", 30, 40);
    await writer.write("b2", 60, 70);

    expect(started).toEqual(["b1", "b2"]);
    expect(writer.pending("b2")).toBe(false);
    releaseFirst!();
    await slow;
  });

  it("sends every click, each with its own building and numbers", async () => {
    const written: Array<[string, number, number]> = [];
    const writer = createPinWriter(async (id, x, y) => {
      written.push([id, x, y]);
    });
    const codes = ["A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2", "E1", "E2", "F1"];

    await Promise.all(codes.map((code, index) => writer.write(code, index, index * 2)));

    expect(written).toHaveLength(codes.length);
    expect(written).toEqual(codes.map((code, index) => [code, index, index * 2]));
  });

  it("does not drop the click that follows a failed write", async () => {
    const writer = createPinWriter(
      vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(undefined) as unknown as (
        id: string,
        x: number,
        y: number,
      ) => Promise<void>,
    );

    await expect(writer.write("b1", 5, 5)).rejects.toThrow("offline");
    await expect(writer.write("b1", 6, 6)).resolves.toBeUndefined();
  });
});

describe("the writes that reach the database", () => {
  it("sends a pin as the building's two coordinates", async () => {
    await saveBuildingPin("building-1", 34.56, 51.2);

    expect(save.updateRow).toHaveBeenCalledWith("buildings", "building-1", {
      master_plan_x: 34.56,
      master_plan_y: 51.2,
    });
  });

  it("sends the floor-plan type the dropdown picked", async () => {
    await saveBuildingPatch("building-1", { building_type_id: "type-9" });

    expect(save.updateRow).toHaveBeenCalledWith("buildings", "building-1", {
      building_type_id: "type-9",
    });
  });

  it("sends a cleared floor-plan type as null, not as the word none", async () => {
    await saveBuildingPatch("building-1", { building_type_id: null });

    expect(save.updateRow).toHaveBeenCalledWith("buildings", "building-1", {
      building_type_id: null,
    });
  });
});
