// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { offerValidUntilDefault, offerValidityHint } from "@/lib/offer-validity";

// A unit with no "price valid until" gave every offer a silent 30 days that the
// screen never explained and the offer date never moved. These are the dates the
// field starts on and the sentence beside it.
function storedUnit(overrides: Record<string, unknown> = {}) {
  return JSON.parse(
    JSON.stringify({ code: "A-07-03", price_valid_until: null, ...overrides }),
  ) as { code: string; price_valid_until: string | null };
}

describe("how long a new offer stands", () => {
  it("dates the offer from the workspace default when the unit has no price validity", () => {
    const unit = storedUnit();
    expect(
      offerValidUntilDefault({ offerDate: "2026-12-08", unitPriceValidUntil: unit.price_valid_until, defaultDays: 14 }),
    ).toBe("2026-12-22");
  });

  it("says the number of days and the date on screen", () => {
    const hint = offerValidityHint({ offerDate: "2026-12-08", unitPriceValidUntil: null, defaultDays: 14 });
    expect(hint).toContain("14 days");
    expect(hint).toContain("2026-12-22");
    expect(hint).toContain("Pick any date here");
  });

  it("never runs past the unit's own price validity", () => {
    const unit = storedUnit({ price_valid_until: "2027-03-31" });
    const input = { offerDate: "2026-12-08", unitPriceValidUntil: unit.price_valid_until, defaultDays: 14 };
    expect(offerValidUntilDefault(input)).toBe("2027-03-31");
    expect(offerValidityHint(input)).toContain("2027-03-31");
  });

  it("falls back to 30 days only when the workspace has no default", () => {
    expect(offerValidUntilDefault({ offerDate: "2026-12-08", defaultDays: null })).toBe("2027-01-07");
  });

  it("is the rule the offer screen uses, not a hard-coded 30", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).toContain("offerValidUntilDefault({");
    expect(source).toContain("offerValidityHint({");
    expect(source).not.toContain("addDaysIso(offerDate, 30)");
  });
});
