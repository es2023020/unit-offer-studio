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
