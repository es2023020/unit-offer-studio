import { describe, expect, it } from "vitest";
import { resolveAsset, resolveAssets } from "@/lib/project-assets";

describe("what he uploads wins", () => {
  it("keeps an uploaded master plan even when the brochure has one", () => {
    const resolved = resolveAsset(
      "master_plan",
      { value: "company/p/master_plan/his.png" },
      { value: "brochure page image", page: 4 },
    );
    expect(resolved).toEqual({
      kind: "master_plan",
      value: "company/p/master_plan/his.png",
      source: "uploaded",
    });
  });

  it("ignores an upload that is only whitespace", () => {
    const resolved = resolveAsset("logo", { value: "   " }, { value: "logo.png", page: 1 });
    expect(resolved.source).toBe("brochure");
    expect(resolved.page).toBe(1);
  });
});

describe("the brochure fills only what is empty", () => {
  it("uses the brochure value and names its page", () => {
    const resolved = resolveAsset("floor_plan", null, { value: "floor plan image", page: 12 });
    expect(resolved).toEqual({
      kind: "floor_plan",
      value: "floor plan image",
      source: "brochure",
      page: 12,
    });
  });

  it("refuses a brochure value with no page, because he cannot check it", () => {
    const resolved = resolveAsset("specification", null, { value: "3.2 m ceiling", page: null });
    expect(resolved).toEqual({ kind: "specification", value: null, source: "empty" });
  });

  it("stays empty when neither has it, with no placeholder", () => {
    const resolved = resolveAsset("render", null, { value: "", page: 3 });
    expect(resolved).toEqual({ kind: "render", value: null, source: "empty" });
  });

  it("decides per asset, not for the whole project", () => {
    const resolved = resolveAssets(
      ["master_plan", "floor_plan", "render"],
      { master_plan: { value: "uploaded.png" } },
      { floor_plan: { value: "brochure floor", page: 9 }, render: { value: null, page: null } },
    );
    expect(resolved.map((item) => [item.kind, item.source])).toEqual([
      ["master_plan", "uploaded"],
      ["floor_plan", "brochure"],
      ["render", "empty"],
    ]);
  });
});
