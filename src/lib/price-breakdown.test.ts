import { describe, expect, it } from "vitest";

import { priceBreakdown } from "@/lib/price-breakdown";

describe("the price as the developer splits it", () => {
  it("prints base and finishing when they add up to the price", () => {
    expect(
      priceBreakdown({ listPrice: 16_371_217, basePrice: 12_489_000, finishingPrice: 3_882_217 }),
    ).toEqual({ base: 12_489_000, finishing: 3_882_217, total: 16_371_217 });
  });

  it("prints the single figure when there is no split", () => {
    expect(priceBreakdown({ listPrice: 16_371_217 })).toBeNull();
  });

  it("refuses a split that contradicts the price on the record", () => {
    expect(
      priceBreakdown({ listPrice: 16_371_217, basePrice: 12_489_000, finishingPrice: 1_000 }),
    ).toBeNull();
  });
});
