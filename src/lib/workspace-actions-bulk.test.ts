import { beforeEach, describe, expect, it, vi } from "vitest";

// The bulk bar used to change the local copy and never write: the notice said
// "Updated 12 units" and the next read put every price back. A bulk edit is a write
// to each row, and the screen follows only once the database took it.
const state = { session: true, refuse: false };
const updateRow = vi.fn(
  async (_table: string, _id: string, _fields: Record<string, unknown>) => {
    if (state.refuse) throw new Error("That change was not saved.");
    return {};
  },
);

vi.mock("@/lib/workspace-write", () => ({
  deleteRow: vi.fn(async () => {}),
  hasServerSession: async () => state.session,
  persistRows: vi.fn(async () => {}),
  replaceRowsForProject: vi.fn(async () => {}),
  updateRow: (table: string, id: string, fields: Record<string, unknown>) =>
    updateRow(table, id, fields),
}));

vi.mock("@/lib/workspace-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workspace-store")>();
  return { ...actual, refreshWorkspace: vi.fn(async () => {}) };
});

import { saveBulkUnitEdit } from "@/lib/workspace-actions";
import { createUnits, listUnits } from "@/lib/workspace-store";

function unit(code: string, price: number) {
  return {
    project_id: "project-1",
    building_id: "building-1",
    code,
    floor: "1",
    unit_number: code,
    area: 120,
    bedrooms: 2,
    finishing: "Core and shell",
    delivery_period: "Q4 2027",
    status: "available" as const,
    list_price: price,
    garage_price: 250_000,
    price_valid_until: null,
    maintenance_percent: 8,
    maintenance_base: "list_price" as const,
  };
}

describe("saving a bulk unit edit", () => {
  beforeEach(() => {
    state.session = true;
    state.refuse = false;
    updateRow.mockClear();
  });

  it("writes the new price to every selected row on the server", async () => {
    const rows = createUnits([unit("A-101", 4_000_000), unit("A-102", 6_500_000)]);
    const count = await saveBulkUnitEdit(
      rows.map((row) => row.id),
      { listPrice: 5_500_000 },
    );

    expect(count).toBe(2);
    expect(updateRow).toHaveBeenCalledTimes(2);
    for (const row of rows) {
      expect(updateRow).toHaveBeenCalledWith(
        "units",
        row.id,
        expect.objectContaining({ list_price: 5_500_000 }),
      );
    }
    expect(
      listUnits()
        .filter((item) => rows.some((row) => row.id === item.id))
        .every((item) => item.list_price === 5_500_000),
    ).toBe(true);
  });

  it("does not repaint the rows when the server refuses the write", async () => {
    const rows = createUnits([unit("B-201", 4_000_000)]);
    state.refuse = true;

    await expect(saveBulkUnitEdit([rows[0]!.id], { listPrice: 9_000_000 })).rejects.toThrow();

    expect(listUnits().find((item) => item.id === rows[0]!.id)?.list_price).toBe(4_000_000);
  });

  it("sends no write at all when nothing is selected", async () => {
    await saveBulkUnitEdit([], { listPrice: 5_000_000 });
    expect(updateRow).not.toHaveBeenCalled();
  });
});
