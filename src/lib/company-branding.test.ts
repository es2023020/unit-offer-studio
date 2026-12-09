import { describe, expect, it } from "vitest";
import {
  brandingFromSettings,
  companyFooterFacts,
  isEmptyBranding,
  normalizeBrandColor,
  resolveBrandingColors,
} from "@/lib/company-branding";

describe("a company that has set no branding", () => {
  it("reads as nothing, not as defaults", () => {
    // The defect this guards: a resolver that hands back "Unit Offer Studio" and a
    // house colour for every company would restyle every existing document.
    expect(brandingFromSettings({})).toEqual({});
    expect(brandingFromSettings({ branding: {} })).toEqual({});
    expect(brandingFromSettings(null)).toEqual({});
    expect(brandingFromSettings("nonsense")).toEqual({});
    expect(isEmptyBranding(brandingFromSettings({}))).toBe(true);
  });

  it("prints no company line and no colour of its own", () => {
    expect(companyFooterFacts({})).toEqual([]);
    expect(companyFooterFacts(null)).toEqual([]);
    expect(resolveBrandingColors({}, "#1f4e79")).toEqual({ brand: "#1f4e79", accent: null });
  });
});

describe("reading branding off the settings row", () => {
  it("keeps the six values it owns and trims them", () => {
    const branding = brandingFromSettings({
      branding: {
        companyName: "  Palm Estates  ",
        logoPath: "sb://co-1/branding/logo.png",
        primaryColor: "#123ABC",
        secondaryColor: "abc",
        footerAddress: " 12 Nile Street, Cairo ",
        contactLine: " +20 100 000 0000 ",
      },
    });
    expect(branding).toEqual({
      companyName: "Palm Estates",
      logoPath: "sb://co-1/branding/logo.png",
      primaryColor: "#123abc",
      secondaryColor: "#aabbcc",
      footerAddress: "12 Nile Street, Cairo",
      contactLine: "+20 100 000 0000",
    });
    expect(isEmptyBranding(branding)).toBe(false);
  });

  it("drops what it cannot print instead of guessing", () => {
    const branding = brandingFromSettings({
      branding: {
        companyName: "   ",
        logoPath: 42,
        primaryColor: "rebeccapurple",
        secondaryColor: "#12345",
        footerAddress: ["not", "a", "string"],
        contactLine: null,
        somethingElse: "ignored",
      },
    });
    expect(branding).toEqual({});
  });

  it("survives a settings value that is not an object", () => {
    expect(brandingFromSettings({ branding: "Palm" })).toEqual({});
    expect(brandingFromSettings({ branding: [] })).toEqual({});
  });

  it("prints the company's display name once the company has set anything else", () => {
    // One name, not two: the settings already carry the company's display name, so a
    // company that sets a colour gets its name printed without typing it twice.
    expect(brandingFromSettings({ companyName: "Badya Homes", branding: { primaryColor: "#112233" } })).toEqual({
      companyName: "Badya Homes",
      primaryColor: "#112233",
    });
  });

  it("keeps the display name off the document when nothing else is set", () => {
    // The settings row has carried a company name since the app began. Reading it as
    // branding would put a company line on every existing document.
    expect(brandingFromSettings({ companyName: "Badya Homes" })).toEqual({});
    expect(brandingFromSettings({ companyName: "Badya Homes", branding: {} })).toEqual({});
  });

  it("prefers a name the branding sets itself", () => {
    expect(
      brandingFromSettings({
        companyName: "Badya Homes",
        branding: { companyName: "Palm Estates", contactLine: "+20 100" },
      }),
    ).toEqual({ companyName: "Palm Estates", contactLine: "+20 100" });
  });
});

describe("brand colours", () => {
  it("normalises the three ways a person writes a hex colour", () => {
    expect(normalizeBrandColor("#ABC")).toBe("#aabbcc");
    expect(normalizeBrandColor("abc")).toBe("#aabbcc");
    expect(normalizeBrandColor("#AABBCC")).toBe("#aabbcc");
    expect(normalizeBrandColor("  #a1b2c3 ")).toBe("#a1b2c3");
  });

  it("refuses anything that is not a hex colour", () => {
    expect(normalizeBrandColor("red")).toBeUndefined();
    expect(normalizeBrandColor("#12345")).toBeUndefined();
    expect(normalizeBrandColor("")).toBeUndefined();
    expect(normalizeBrandColor(undefined)).toBeUndefined();
  });

  it("lets the company's primary colour win over the project's", () => {
    expect(
      resolveBrandingColors({ primaryColor: "#112233", secondaryColor: "#445566" }, "#1f4e79"),
    ).toEqual({ brand: "#112233", accent: "#445566" });
  });

  it("uses the project colour when the company set only a logo or a name", () => {
    expect(resolveBrandingColors({ companyName: "Palm" }, "#1f4e79")).toEqual({
      brand: "#1f4e79",
      accent: null,
    });
  });

  it("passes a project colour through when it is not hex", () => {
    // The project colour is not this module's to validate: it is whatever the project
    // row holds, and the theme falls back on its own default when it cannot parse it.
    expect(resolveBrandingColors(null, "teal")).toEqual({ brand: "teal", accent: null });
  });
});

describe("the company's line in the running foot", () => {
  it("keeps name, address and contact in that order", () => {
    expect(
      companyFooterFacts({
        companyName: "Palm Estates",
        footerAddress: "12 Nile Street",
        contactLine: "+20 100 000 0000",
      }),
    ).toEqual(["Palm Estates", "12 Nile Street", "+20 100 000 0000"]);
  });

  it("leaves out the parts that are missing rather than printing a gap", () => {
    expect(companyFooterFacts({ companyName: "Palm Estates" })).toEqual(["Palm Estates"]);
    expect(companyFooterFacts({ contactLine: "  ", footerAddress: "12 Nile Street" })).toEqual([
      "12 Nile Street",
    ]);
  });
});
