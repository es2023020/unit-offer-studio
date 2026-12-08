import { describe, expect, it } from "vitest";
import { preparedByCredit } from "@/lib/offer-pdf";

describe("who the document says prepared it", () => {
  it("credits the agent named on the offer", () => {
    // The defect: the foot was the literal "Prepared by Sayed Shoeip" in the source,
    // so an offer made by probe10-admin still credited the workspace owner.
    expect(preparedByCredit("probe10-admin", "Sayed Shoeip")).toBe("probe10-admin");
  });

  it("falls back to the workspace profile only when the offer names no agent", () => {
    expect(preparedByCredit("", "Sayed Shoeip")).toBe("Sayed Shoeip");
    expect(preparedByCredit("   ", "Sayed Shoeip")).toBe("Sayed Shoeip");
    expect(preparedByCredit(undefined, "Sayed Shoeip")).toBe("Sayed Shoeip");
    expect(preparedByCredit(null, "Sayed Shoeip")).toBe("Sayed Shoeip");
  });

  it("prints no credit at all rather than an empty one", () => {
    expect(preparedByCredit("", "")).toBeNull();
    expect(preparedByCredit(undefined, undefined)).toBeNull();
    expect(preparedByCredit("  ", "  ")).toBeNull();
  });

  it("trims the name it prints", () => {
    expect(preparedByCredit("  probe10-admin  ", null)).toBe("probe10-admin");
  });
});
