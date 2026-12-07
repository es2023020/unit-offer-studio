import { describe, expect, it, vi } from "vitest";
import { saveBrochurePages } from "@/lib/brochure-save";

const pages = [{ id: "p1", page_number: 1 }, { id: "p2", page_number: 2 }];

function deps(written = pages.length) {
  return {
    hasSession: vi.fn(async () => true),
    replace: vi.fn(async () => ({ written })),
  };
}

describe("saving brochure pages", () => {
  it("writes the pages it was given, in one replace", async () => {
    const d = deps();
    const result = await saveBrochurePages("proj-1", pages, d);
    expect(result.saved).toBe(2);
    expect(d.replace).toHaveBeenCalledWith("brochure_pages", "proj-1", pages);
  });

  it("treats an empty payload as an error, not as nothing to do", async () => {
    const d = deps();
    await expect(saveBrochurePages("proj-1", [], d)).rejects.toThrow(
      "No brochure pages were prepared",
    );
    // Crucially, it does not go on to clear the project's rows.
    expect(d.replace).not.toHaveBeenCalled();
  });

  it("refuses to call it saved when the database kept fewer pages", async () => {
    const d = deps(1);
    await expect(saveBrochurePages("proj-1", pages, d)).rejects.toThrow("kept 1 of 2");
  });

  it("does nothing when there is no session, without claiming a save", async () => {
    const d = deps();
    d.hasSession.mockResolvedValueOnce(false);
    const result = await saveBrochurePages("proj-1", pages, d);
    expect(result.saved).toBe(0);
    expect(d.replace).not.toHaveBeenCalled();
  });
});

