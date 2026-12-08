/**
 * A hold on a unit, set by hand.
 *
 * The two things that matter: a unit nobody has touched reads as unheld, and the
 * note round-trips so the unit screen can say who it is held for and which offer
 * it came from.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const write = vi.hoisted(() => ({
  updateRow: vi.fn(async () => ({})),
  hasServerSession: vi.fn(async () => true),
  persistRows: vi.fn(async () => []),
  replaceRowsForProject: vi.fn(async () => ({ rows: [], written: 0 })),
  deleteRow: vi.fn(async () => undefined),
  deleteProjectCascade: vi.fn(async () => null),
  writesPending: () => false,
  updateUnit: vi.fn((id: string, patch: Record<string, unknown>) => ({ id, ...patch })),
  refreshWorkspace: vi.fn(async () => undefined),
}));

vi.mock("@/lib/workspace-write", () => write);
vi.mock("@/lib/workspace-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-store")>()),
  updateUnit: write.updateUnit,
  refreshWorkspace: write.refreshWorkspace,
}));

const { formatHoldNote, holdSummary, offerBuilderHoldLine, parseHoldNote, readUnitHold } =
  await import("@/lib/unit-hold");
const { saveUnitHold } = await import("@/lib/workspace-actions");

beforeEach(() => {
  write.updateRow.mockClear();
  write.updateUnit.mockClear();
  write.refreshWorkspace.mockClear();
});

describe("a unit nobody has held", () => {
  it("reads as unheld, exactly as every unit in the database does today", () => {
    const untouched = { reservation_note: null, reserved_until: null };

    expect(readUnitHold(untouched)).toBeNull();
    expect(holdSummary(untouched)).toBeNull();
    expect(offerBuilderHoldLine(untouched)).toBeNull();
  });
});

describe("the hold note", () => {
  it("carries the name and, when there is one, the offer number", () => {
    expect(formatHoldNote({ heldFor: "Claire Bennett", offerNumber: "BADY-2026-0012" })).toBe(
      "Held for Claire Bennett · offer BADY-2026-0012",
    );
    expect(formatHoldNote({ heldFor: "Claire Bennett", offerNumber: "" })).toBe(
      "Held for Claire Bennett",
    );
  });

  it("reads back what it wrote, with or without an offer number", () => {
    for (const hold of [
      { heldFor: "Claire Bennett", offerNumber: "BADY-2026-0012" },
      { heldFor: "Claire Bennett", offerNumber: "" },
    ]) {
      expect(parseHoldNote(formatHoldNote(hold))).toEqual(hold);
    }
  });

  it("still shows a note written by hand without the prefix", () => {
    expect(parseHoldNote("Ahmed, cash buyer")).toEqual({
      heldFor: "Ahmed, cash buyer",
      offerNumber: "",
    });
  });
});

describe("what the screens say", () => {
  it("names who it is held for and until when", () => {
    expect(
      holdSummary({
        reservation_note: "Held for Claire Bennett · offer BADY-2026-0012",
        reserved_until: "2027-01-07",
      }),
    ).toBe("Held for Claire Bennett until 2027-01-07 · offer BADY-2026-0012");
  });

  it("tells the offer builder, without blocking it", () => {
    expect(
      offerBuilderHoldLine({
        reservation_note: "Held for Claire Bennett",
        reserved_until: "2027-01-07",
      }),
    ).toBe("Held for Claire Bennett until 2027-01-07. You can still prepare this offer.");
  });
});

describe("saving a hold", () => {
  it("writes the note, the date and who set it, then reads the workspace back", async () => {
    await saveUnitHold("unit-1", {
      heldFor: "Claire Bennett",
      offerNumber: "BADY-2026-0012",
      until: "2027-01-07",
      reservedBy: "user-1",
    });

    expect(write.updateRow).toHaveBeenCalledWith("units", "unit-1", {
      reservation_note: "Held for Claire Bennett · offer BADY-2026-0012",
      reserved_until: "2027-01-07",
      reserved_by: "user-1",
    });
    expect(write.refreshWorkspace).toHaveBeenCalled();
  });

  it("clears it by writing nulls, so the unit reads as it did before", async () => {
    await saveUnitHold("unit-1", null);

    expect(write.updateRow).toHaveBeenCalledWith("units", "unit-1", {
      reservation_note: null,
      reserved_until: null,
      reserved_by: null,
    });
  });
});
