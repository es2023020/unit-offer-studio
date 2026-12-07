import { describe, expect, it } from "vitest";

import { maintenanceQualifier, termQualifier, termsNote } from "@/lib/term-provenance";

describe("marking a term that is ours rather than the developer's", () => {
  it("hedges a sales-desk frequency and leaves a developer term alone", () => {
    expect(termQualifier("sales_desk")).toBe("indicative");
    expect(termQualifier("developer_document")).toBe("");
  });

  it("calls an entered maintenance percentage estimated", () => {
    expect(maintenanceQualifier("sales_desk")).toBe("estimated");
    expect(maintenanceQualifier("developer_document")).toBe("");
  });

  it("treats a term with no recorded source as ours, because nothing says otherwise", () => {
    expect(termQualifier(null)).toBe("indicative");
    expect(termQualifier(undefined)).toBe("indicative");
    expect(maintenanceQualifier(null)).toBe("estimated");
  });

  it("prints the operator's own words, not a sentence derived from the enum", () => {
    const document = "Frequency entered by the sales desk; down payment 1.5% and 12-year term from palmhillsonline.com";
    expect(termsNote({ printTermsNote: true, document })).toBe(document);
    expect(termsNote({ printTermsNote: false, document })).toBe("");
  });
});
