import { describe, expect, it } from "vitest";

import { continuationLabel } from "@/lib/offer-pdf";

describe("the footer on a continued payment schedule", () => {
  it("names the spread and which continuation it is", () => {
    expect(continuationLabel("Spread 20 / 23", 2, 3)).toBe(
      "Spread 20 · Payment schedule, continued 2 of 3",
    );
  });

  it("does not tell the reader the document is 23 pages when it is 25", () => {
    expect(continuationLabel("Spread 20 / 23", 3, 3)).not.toContain("/ 23");
  });

  it("still works when there is no spread label", () => {
    expect(continuationLabel(undefined, 2, 2)).toBe("Payment schedule, continued 2 of 2");
  });
});
