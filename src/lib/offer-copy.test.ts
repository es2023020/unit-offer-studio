import { describe, expect, it } from "vitest";

import { advisorLine, salesDeskLine, trackRecordItems, NOT_PROVIDED } from "@/lib/offer-copy";

describe("the sales desk block", () => {
  it("prints only the contact details the project has", () => {
    expect(salesDeskLine({ hotline: "19840", website: "www.real.example" })).toBe(
      "Hotline: 19840  ·  www.real.example",
    );
    expect(salesDeskLine({ hotline: "19840" })).toBe("Hotline: 19840");
    expect(salesDeskLine({ website: "www.real.example" })).toBe("www.real.example");
  });

  it("states the gap instead of inventing a phone number and a website", () => {
    // The document used to print "19840" and "www.developer.example" beside a real
    // email address, which reads as a fact about the developer.
    expect(salesDeskLine({})).toBe(NOT_PROVIDED);
    expect(salesDeskLine({ hotline: "  ", website: null })).toBe(NOT_PROVIDED);
  });
});

describe("the advisor line", () => {
  it("never prints the signed-in account as the client's advisor", () => {
    expect(advisorLine({})).toBe(`Advisor: ${NOT_PROVIDED}`);
  });

  it("prints the advisor the admin entered", () => {
    expect(advisorLine({ name: "Mona Adel", contact: "mona@dev.example" })).toBe(
      "Advisor: Mona Adel (mona@dev.example)",
    );
    expect(advisorLine({ name: "Mona Adel" })).toBe("Advisor: Mona Adel");
  });
});

describe("the developer's track record", () => {
  it("keeps only complete entries", () => {
    const items = trackRecordItems([
      { metric: "22+", label: "Years of development track record" },
      { metric: "14" },
      { label: "Completed communities" },
      { metric: "18,500+", label: "Homes delivered" },
    ]);
    expect(items).toEqual([
      { metric: "22+", label: "Years of development track record" },
      { metric: "18,500+", label: "Homes delivered" },
    ]);
  });

  it("has nothing to say when the admin has entered nothing", () => {
    expect(trackRecordItems(undefined)).toEqual([]);
    expect(trackRecordItems([])).toEqual([]);
    expect(trackRecordItems("22+ years")).toEqual([]);
  });
});
