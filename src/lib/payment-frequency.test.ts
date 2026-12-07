import { describe, expect, it } from "vitest";

import { frequencyStatement, installmentDate, monthsBetween } from "@/lib/payment-frequency";

describe("the developer's frequency", () => {
  it("keeps monthly monthly and quarterly quarterly", () => {
    expect(monthsBetween({ frequency: "monthly" })).toBe(1);
    expect(monthsBetween({ frequency: "quarterly" })).toBe(3);
    expect(monthsBetween({ frequency: "semi_annual" })).toBe(6);
    expect(monthsBetween({ frequency: "annual" })).toBe(12);
  });

  it("refuses to choose a frequency the plan does not state", () => {
    // Defaulting to monthly would print dates the developer never agreed to.
    expect(() => monthsBetween({ frequency: null })).toThrow("does not state how often");
    expect(() => monthsBetween({})).toThrow("does not state how often");
    expect(() => monthsBetween({ frequency: "not_stated" })).toThrow("does not state how often");
  });

  it("takes a custom gap from the plan, and insists on one", () => {
    expect(monthsBetween({ frequency: "custom", customMonths: 2 })).toBe(2);
    expect(() => monthsBetween({ frequency: "custom" })).toThrow("number of months");
  });
});

describe("dates counted from the contract date", () => {
  it("puts a monthly plan on the same day each month", () => {
    const dates = [0, 1, 2, 3].map((i) => installmentDate("2027-03-15", i, 1));
    expect(dates).toEqual(["2027-03-15", "2027-04-15", "2027-05-15", "2027-06-15"]);
  });

  it("puts a quarterly plan three months apart, never monthly", () => {
    const dates = [0, 1, 2, 3].map((i) => installmentDate("2027-03-15", i, 3));
    expect(dates).toEqual(["2027-03-15", "2027-06-15", "2027-09-15", "2027-12-15"]);
  });

  it("clamps to the end of a shorter month instead of rolling into the next one", () => {
    // 31 January plus three months is 30 April; a naive date add gives 1 May.
    expect(installmentDate("2027-01-31", 1, 3)).toBe("2027-04-30");
    expect(installmentDate("2027-01-31", 2, 3)).toBe("2027-07-31");
    expect(installmentDate("2027-08-31", 1, 6)).toBe("2028-02-29");
  });

  it("crosses a year boundary without drifting", () => {
    expect(installmentDate("2027-11-30", 1, 3)).toBe("2028-02-29");
    expect(installmentDate("2027-11-30", 2, 3)).toBe("2028-05-30");
  });
});

describe("the terms in words", () => {
  it("states the frequency and term as the developer gave them", () => {
    expect(frequencyStatement({ frequency: "quarterly", termYears: 8 })).toBe(
      "Quarterly instalments over 8 years",
    );
    expect(frequencyStatement({ frequency: "monthly", termYears: 1 })).toBe(
      "Monthly instalments over 1 year",
    );
  });

  it("says a plan's frequency is not stated rather than guessing", () => {
    expect(frequencyStatement({ frequency: "not_stated", termYears: 8 })).toBe(
      "Instalment frequency: not stated",
    );
  });
});
