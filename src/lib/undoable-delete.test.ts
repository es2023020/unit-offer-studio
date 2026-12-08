import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The delete is real and immediate; what this window holds is only the way back.
// If the timer prunes the image before the row is back, an undo restores a page
// with a broken picture. If the undo outlives its window, a person presses Undo
// on a row that cannot come back.
import {
  UNDO_WINDOW_MS,
  getPendingDelete,
  pendingDeleteMessage,
  rememberDelete,
  resetUndoableDelete,
  undoDelete,
} from "@/lib/undoable-delete";

describe("the fifteen seconds after a delete", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetUndoableDelete();
  });

  afterEach(() => {
    resetUndoableDelete();
    vi.useRealTimers();
  });

  it("puts the row back when undone", async () => {
    const restore = vi.fn(async () => {});
    rememberDelete({ key: "unit-1", label: "unit A-101", restore });
    expect(await undoDelete("unit-1")).toBe(true);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(getPendingDelete()).toBeNull();
  });

  it("does not prune the image of a row that came back", async () => {
    const prune = vi.fn();
    rememberDelete({
      key: "page-1",
      label: "brochure page 4",
      restore: async () => {},
      prune,
    });
    await undoDelete("page-1");
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(prune).not.toHaveBeenCalled();
  });

  it("prunes at the end of the window, and only then", () => {
    const prune = vi.fn();
    rememberDelete({
      key: "page-2",
      label: "brochure page 5",
      restore: async () => {},
      prune,
    });
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(prune).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(prune).toHaveBeenCalledTimes(1);
    expect(getPendingDelete()).toBeNull();
  });

  it("refuses an undo once the window has closed", async () => {
    const restore = vi.fn(async () => {});
    rememberDelete({ key: "unit-2", label: "unit B-202", restore });
    vi.advanceTimersByTime(UNDO_WINDOW_MS + 1);
    expect(await undoDelete("unit-2")).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it("says the delete is already done", () => {
    const entry = rememberDelete({
      key: "unit-3",
      label: "unit C-303",
      restore: async () => {},
    });
    expect(pendingDeleteMessage(entry)).toBe("Deleted unit C-303. It is gone; Undo puts it back.");
  });

  it("only undoes the row it names", async () => {
    const restore = vi.fn(async () => {});
    rememberDelete({ key: "unit-4", label: "unit D-404", restore });
    expect(await undoDelete("unit-other")).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it("closes the first window when a second delete arrives", () => {
    const firstPrune = vi.fn();
    rememberDelete({
      key: "unit-5",
      label: "unit E-505",
      restore: async () => {},
      prune: firstPrune,
    });
    rememberDelete({ key: "unit-6", label: "unit E-506", restore: async () => {} });
    expect(firstPrune).toHaveBeenCalledTimes(1);
    expect(getPendingDelete()?.key).toBe("unit-6");
  });
});
