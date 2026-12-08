import { beforeEach, describe, expect, it, vi } from "vitest";

// An undo has to write the row back as the row it was: same id, same code, same
// fields. A restore that mints a new id leaves the offer number on the printed page
// pointing at nothing, and a restore that overwrites a unit someone re-added under
// the same code silently replaces a real row.
const state = { session: true };
const deleteRow = vi.fn(async (_table: string, _id: string) => {});

vi.mock("@/lib/workspace-write", () => ({
  deleteRow: (table: string, id: string) => deleteRow(table, id),
  hasServerSession: async () => state.session,
  writesPending: () => false,
}));

import {
  buildOffer,
  commitOffer,
  createUnits,
  deleteOffer,
  deleteUnit,
  listOffers,
  listUnits,
  restoreOffer,
  restoreUnit,
} from "@/lib/workspace-store";

function throwawayUnit(code: string) {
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
    list_price: 4_000_000,
    garage_price: 250_000,
    price_valid_until: null,
    maintenance_percent: 8,
    maintenance_base: "list_price" as const,
  };
}

function throwawayOffer(client: string) {
  return buildOffer({
    project_id: "project-1",
    unit_id: null,
    created_by: "user-1",
    client_name: client,
    client_email: "",
    client_phone: "",
    agent_name: "probe10-admin",
    agent_contact: "",
    offer_date: "2026-12-08",
    valid_until: "2026-12-31",
    note: "",
    snapshot: {
      project: {},
      unit: { code: "A-101" },
      plans: [],
      includedBrochurePages: [],
    } as never,
  });
}

describe("undoing a unit delete", () => {
  beforeEach(() => {
    state.session = true;
    deleteRow.mockClear();
  });

  it("takes the row out of every list at once, and hands back the row itself", () => {
    const [unit] = createUnits([throwawayUnit("A-101")]);
    const handle = deleteUnit(unit!.id, { deferPrune: true });
    expect(listUnits().some((item) => item.id === unit!.id)).toBe(false);
    expect(handle.row?.id).toBe(unit!.id);
    expect(handle.row?.code).toBe("A-101");
  });

  it("puts the row back with its own id", () => {
    const [unit] = createUnits([throwawayUnit("B-201")]);
    const handle = deleteUnit(unit!.id, { deferPrune: true });
    restoreUnit(handle.row!);
    const back = listUnits().find((item) => item.id === unit!.id);
    expect(back?.id).toBe(unit!.id);
    expect(back?.code).toBe("B-201");
    expect(back?.list_price).toBe(4_000_000);
  });

  it("refuses to bring a unit back over a new row with the same code", () => {
    const [unit] = createUnits([throwawayUnit("C-301")]);
    const handle = deleteUnit(unit!.id, { deferPrune: true });
    createUnits([throwawayUnit("C-301")]);
    expect(() => restoreUnit(handle.row!)).toThrow(/C-301/);
  });
});

describe("undoing an offer delete", () => {
  beforeEach(() => {
    state.session = true;
    deleteRow.mockClear();
  });

  it("puts the offer back with its own id", async () => {
    const offer = commitOffer(throwawayOffer("Undo client"));
    const handle = await deleteOffer(offer.id, { deferPrune: true });
    expect(deleteRow).toHaveBeenCalledWith("offers", offer.id);
    expect(listOffers().some((item) => item.id === offer.id)).toBe(false);
    restoreOffer(handle.row!);
    expect(listOffers().some((item) => item.id === offer.id)).toBe(true);
  });
});
