import { describe, expect, it, vi } from "vitest";

import { persistIfSignedIn } from "@/lib/workspace-write";

/**
 * A project that saves and then is not on the page.
 *
 * The create writes the row to the store first and to the database second. If a
 * hydration snapshot lands in between, it replaces the store with rows read before
 * the write, and the page shows "no projects yet" while the row sits in the
 * database - until a reload. So the save ends by re-reading the workspace.
 */
describe("saving a row the store already holds", () => {
  const row = { id: "p1", name: "Caesar" };

  it("re-reads the workspace after the write, so a stale snapshot cannot win", async () => {
    const order: string[] = [];
    await persistIfSignedIn("projects", row, {
      hasSession: async () => true,
      persist: async () => {
        order.push("write");
      },
      refresh: async () => {
        order.push("refresh");
      },
    });
    expect(order).toEqual(["write", "refresh"]);
  });

  it("re-reads without the usual rate limit", async () => {
    // refreshWorkspace(30s) would skip this read entirely, since hydration just set
    // the clock: the page would keep the stale copy for half a minute.
    const refresh = vi.fn(async () => {});
    await persistIfSignedIn("projects", row, {
      hasSession: async () => true,
      persist: async () => {},
      refresh,
    });
    expect(refresh).toHaveBeenCalledWith(0);
  });

  it("does not re-read when the write failed", async () => {
    const refresh = vi.fn(async () => {});
    await expect(
      persistIfSignedIn("projects", row, {
        hasSession: async () => true,
        persist: async () => {
          throw new Error("refused");
        },
        refresh,
      }),
    ).rejects.toThrow("refused");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does nothing at all on the local path, where there is no server", async () => {
    const persist = vi.fn(async () => {});
    const refresh = vi.fn(async () => {});
    await persistIfSignedIn("projects", row, {
      hasSession: async () => false,
      persist,
      refresh,
    });
    expect(persist).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
