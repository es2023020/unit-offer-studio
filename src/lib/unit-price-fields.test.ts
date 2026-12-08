import { describe, expect, it } from "vitest";

import { parseUnitPriceFields, splitHint, UNIT_PRICE_FIELDS } from "@/lib/unit-price-fields";

describe("the price fields on the unit form", () => {
  it("reads the three amounts the operator typed", () => {
    const form = new FormData();
    form.set("base_price", "12489000");
    form.set("finishing_price", "3,882,217");
    form.set("club_fee", "320000");
    expect(parseUnitPriceFields(form)).toEqual({
      base_price: 12_489_000,
      finishing_price: 3_882_217,
      club_fee: 320_000,
    });
  });

  it("keeps a blank field empty rather than storing zero", () => {
    const form = new FormData();
    form.set("base_price", "");
    form.set("finishing_price", "   ");
    form.set("club_fee", "320000");
    expect(parseUnitPriceFields(form)).toEqual({
      base_price: null,
      finishing_price: null,
      club_fee: 320_000,
    });
  });

  it("refuses something that is not an amount instead of dropping it", () => {
    const form = new FormData();
    form.set("base_price", "12,48O,OOO");
    expect(() => parseUnitPriceFields(form)).toThrow(/Base price must be a number of 0 or more/);
  });

  it("refuses a negative amount", () => {
    const form = new FormData();
    form.set("club_fee", "-1");
    expect(() => parseUnitPriceFields(form)).toThrow(/Club membership fee must be a number/);
  });

  it("names the columns the database holds, so the save writes them", () => {
    expect(UNIT_PRICE_FIELDS.map((field) => field.name)).toEqual([
      "base_price",
      "finishing_price",
      "club_fee",
    ]);
  });

  it("says in one line when the split prints", () => {
    expect(splitHint()).toMatch(/only when base price plus finishing price equals the list price/i);
  });
});
