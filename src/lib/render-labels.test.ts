import { describe, expect, it } from "vitest";

import { poolsWording, renderDisclaimer } from "@/lib/render-labels";

describe("the pools spread describes the page it is on", () => {
  it("narrows to Pools when nothing on the spread is about fitness", () => {
    const wording = poolsWording({ hasGymContent: false, hasPoolImage: true });
    expect(wording.title).toBe("Pools");
    expect(wording.label).toBe("Swimming Pools Render");
    expect(wording.title).not.toMatch(/gym|fitness/i);
    expect(wording.label).not.toMatch(/gym/i);
  });

  it("keeps the fuller title when the spread does carry fitness content", () => {
    expect(poolsWording({ hasGymContent: true, hasPoolImage: true }).title).toBe(
      "Pools & Fitness Studio",
    );
  });
});

describe("the developer's condition on their renders", () => {
  it("says what their brochure says", () => {
    expect(renderDisclaimer()).toBe("Visual materials are illustrative and not to scale.");
  });
});
