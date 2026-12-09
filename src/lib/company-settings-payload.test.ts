// @vitest-environment node
/**
 * Which settings belong to the company, and which stay in the browser.
 *
 * Company settings are shared: the AI model and the default validity are the same
 * for everyone in the company, and only an administrator writes them. The theme is
 * not - one person's dark mode is not another person's business - so it never goes
 * to the server with them.
 */
import { describe, expect, it } from "vitest";

import { companySettingsPayload } from "@/lib/workspace-write";
import { brandingFromSettings } from "@/lib/company-branding";

const SETTINGS = {
  companyName: "Badya Homes",
  defaultOfferValidityDays: 21,
  aiModel: "openai/gpt-4o",
  aiLanguage: "Arabic",
  theme: "dark" as const,
};

describe("the company settings payload", () => {
  it("carries the four settings the company shares", () => {
    expect(companySettingsPayload(SETTINGS)).toEqual({
      companyName: "Badya Homes",
      defaultOfferValidityDays: 21,
      aiModel: "openai/gpt-4o",
      aiLanguage: "Arabic",
    });
  });

  it("leaves the theme in the browser", () => {
    expect(companySettingsPayload(SETTINGS)).not.toHaveProperty("theme");
  });

  it("does not invent a value for a setting that was never set", () => {
    expect(companySettingsPayload({})).toEqual({
      companyName: undefined,
      defaultOfferValidityDays: undefined,
      aiModel: undefined,
      aiLanguage: undefined,
    });
  });
});

describe("the company's branding in the payload", () => {
  const branding = {
    companyName: "Palm Estates",
    logoPath: "sb://c-1/branding/logo.png",
    primaryColor: "#112233",
    secondaryColor: "#445566",
    footerAddress: "12 Nile Street, Cairo",
    contactLine: "+20 100 000 0000",
  };

  it("carries the branding when the company has set some", () => {
    expect(companySettingsPayload({ ...SETTINGS, branding })).toMatchObject({ branding });
  });

  it("leaves the key out when the company has set none", () => {
    // The write replaces the whole settings object, so no key is also how a company
    // clears its branding and gets the old documents back.
    expect(companySettingsPayload({ ...SETTINGS, branding: {} })).not.toHaveProperty("branding");
    expect(companySettingsPayload(SETTINGS)).not.toHaveProperty("branding");
  });

  it("survives the JSON round trip the row actually stores", () => {
    const stored = JSON.parse(
      JSON.stringify(companySettingsPayload({ ...SETTINGS, branding })),
    ) as Record<string, unknown>;
    expect(brandingFromSettings(stored)).toEqual(branding);
  });
});
