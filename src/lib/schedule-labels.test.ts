import { describe, expect, it } from "vitest";

import { cleanRowLabel, installmentLabel, renderRowLabel, scheduleCounts, scheduleSummary } from "@/lib/schedule-labels";

describe("payment row labels", () => {
  it("drops the range left over from a split that no longer exists", () => {
    // The document printed "Quarterly instalment 1-16 1/48".
    expect(cleanRowLabel("Quarterly instalment 1-16")).toBe("Quarterly instalment");
    expect(installmentLabel("Quarterly instalment 1-16", 0, 48)).toBe(
      "Quarterly instalment 1/48",
    );
  });

  it("does not stack numbering on numbering", () => {
    expect(installmentLabel("Instalment 1/48", 0, 48)).toBe("Instalment 1/48");
    expect(installmentLabel("Instalment 1/48", 1, 48)).toBe("Instalment 2/48");
  });

  it("leaves a single payment's wording alone", () => {
    expect(installmentLabel("Down payment", 0, 1)).toBe("Down payment");
    expect(installmentLabel("Handover", 0, 1)).toBe("Handover");
  });

  it("never produces an empty label", () => {
    expect(cleanRowLabel("")).toBe("Payment");
    expect(cleanRowLabel("1-16")).toBe("Payment");
  });
});

describe("the plan's size", () => {
  it("states payments and instalments separately", () => {
    // 48 instalments plus a down payment and a handover row is 50 payments, which
    // the header called "50 instalments".
    const rows = [
      { deliveryMilestone: false },
      ...Array.from({ length: 48 }, () => ({ deliveryMilestone: false })),
      { deliveryMilestone: true },
    ];
    expect(scheduleSummary(rows)).toBe(
      "50 scheduled payments  ·  49 instalments  ·  1 handover payment",
    );
  });

  it("says nothing rather than zero when there is no schedule", () => {
    expect(scheduleSummary([])).toBe("No payments scheduled");
  });
});

describe("a plan's size, stated the way a client reads it", () => {
  it("separates the down payment and the handover from the instalments", () => {
    const rows = [
      { label: "Down payment (1.5% on signing)" },
      { label: "Handover milestone - no payment due", deliveryMilestone: true },
      ...Array.from({ length: 48 }, () => ({ label: "Quarterly instalment" })),
    ];
    expect(scheduleSummary(rows)).toBe(
      "50 scheduled payments  ·  1 down payment  ·  48 instalments  ·  1 handover payment",
    );
  });
});

describe("the short count for a cell", () => {
  it("fits on one line and still separates the kinds of payment", () => {
    const rows = [
      { label: "Down payment (1.5% on signing)" },
      { label: "Handover milestone - no payment due", deliveryMilestone: true },
      ...Array.from({ length: 48 }, () => ({ label: "Quarterly instalment" })),
    ];
    expect(scheduleCounts(rows)).toBe("50 payments · 1 down · 48 instalments · 1 handover");
  });
});

describe("the label printed for a row saved before the fix", () => {
  it("drops the stale range and keeps the row's position in its series", () => {
    expect(renderRowLabel("Quarterly instalment 1-16 39/48")).toBe("Quarterly instalment 39/48");
  });

  it("leaves a clean label alone", () => {
    expect(renderRowLabel("Quarterly instalment 39/48")).toBe("Quarterly instalment 39/48");
    expect(renderRowLabel("Down payment (1.5% on signing)")).toBe("Down payment (1.5% on signing)");
  });

  it("still removes a range with no index", () => {
    expect(renderRowLabel("Quarterly instalment 1-16")).toBe("Quarterly instalment");
  });
});
