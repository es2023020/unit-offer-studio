import { describe, expect, it, vi } from "vitest";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";

describe("a page loader reading the workspace", () => {
  it("waits for hydration before it reads the store", async () => {
    const order: string[] = [];
    const hydrate = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push("hydrated");
    });
    const read = vi.fn(() => {
      order.push("read");
      return { projects: 19 };
    });
    const result = await loadWorkspaceSlice(read, { hydrate });
    expect(order).toEqual(["hydrated", "read"]);
    expect(result).toEqual({ projects: 19 });
  });

  it("does not read when hydration fails to complete", async () => {
    const read = vi.fn(() => ({ projects: 3 }));
    const hydrate = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(loadWorkspaceSlice(read, { hydrate })).rejects.toThrow("offline");
    // A failed hydration must not hand back a snapshot of the browser's copy as
    // though it were the database.
    expect(read).not.toHaveBeenCalled();
  });
});
