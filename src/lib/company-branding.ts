/**
 * A company's own branding, as it is stored on `companies.settings.branding`.
 *
 * Why this exists: the app is used by more than one company, and an offer sent by a
 * company has to carry that company's name, logo and colours. Everything here is
 * optional on purpose. A company that has set nothing has to produce exactly the
 * document it produced before branding existed, so the resolver returns nothing for
 * an empty setting rather than a default that would quietly change every PDF.
 *
 * The values are read from the jsonb the settings route already writes, so this file
 * knows the shape of that one key and nothing else about the database.
 */

export type CompanyBranding = {
  /** Printed on the cover and in the running foot. */
  companyName?: string;
  /** An `sb://` path or a local asset path, resolved like any other asset. */
  logoPath?: string;
  /** Drives the document's brand colour. Falls back to the project's own colour. */
  primaryColor?: string;
  /** Drives the soft accent. Left out means the primary colour stands alone. */
  secondaryColor?: string;
  /** One line, printed in the running foot after the company name. */
  footerAddress?: string;
  /** Phone, email or both, printed in the running foot. */
  contactLine?: string;
};

/** The keys this module owns inside `companies.settings.branding`. */
export const COMPANY_BRANDING_KEYS = [
  "companyName",
  "logoPath",
  "primaryColor",
  "secondaryColor",
  "footerAddress",
  "contactLine",
] as const;

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** `#ABC`, `abc` and `#AABBCC` all become `#aabbcc`; anything else is dropped. */
export function normalizeBrandColor(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const match = HEX.exec(text);
  if (!match) return undefined;
  const digits = match[1]!.toLowerCase();
  if (digits.length === 3) {
    return `#${digits
      .split("")
      .map((digit) => digit + digit)
      .join("")}`;
  }
  return `#${digits}`;
}

/**
 * Read the branding out of a company's settings.
 *
 * Unknown keys are dropped, wrong types are dropped, and a colour that is not a hex
 * value is dropped rather than printed. An empty result means "this company has set
 * nothing", which every caller treats as "leave the document as it was".
 */
export function brandingFromSettings(settings: unknown): CompanyBranding {
  const root = settings && typeof settings === "object" ? (settings as Record<string, unknown>) : {};
  const raw =
    root["branding"] && typeof root["branding"] === "object"
      ? (root["branding"] as Record<string, unknown>)
      : {};
  const branding: CompanyBranding = {};
  const logo = cleanText(raw["logoPath"]);
  if (logo) branding.logoPath = logo;
  const primary = normalizeBrandColor(raw["primaryColor"]);
  if (primary) branding.primaryColor = primary;
  const secondary = normalizeBrandColor(raw["secondaryColor"]);
  if (secondary) branding.secondaryColor = secondary;
  const address = cleanText(raw["footerAddress"]);
  if (address) branding.footerAddress = address;
  const contact = cleanText(raw["contactLine"]);
  if (contact) branding.contactLine = contact;
  // The name printed on the document is the company's own display name unless the
  // branding names itself. It is read only once the company has set something else:
  // a company that has never touched branding still prints nothing at all, even
  // though its settings row has carried a display name since the app began.
  const explicitName = cleanText(raw["companyName"]);
  const hasOtherValues = Boolean(logo || primary || secondary || address || contact);
  const name = explicitName ?? (hasOtherValues ? cleanText(root["companyName"]) : undefined);
  if (name) branding.companyName = name;
  return branding;
}

/** True when the company has set nothing that would change a document. */
export function isEmptyBranding(branding: CompanyBranding | null | undefined): boolean {
  if (!branding) return true;
  return COMPANY_BRANDING_KEYS.every((key) => !branding[key]);
}

/**
 * The colours the document is drawn in.
 *
 * The company's primary colour wins when it has one. With none, the project's own
 * colour is used, which is what every PDF used before this existed - so a company
 * with no branding gets the document it always got.
 */
export function resolveBrandingColors(
  branding: CompanyBranding | null | undefined,
  projectBrandColor: string | null | undefined,
): { brand: string | null; accent: string | null } {
  const project = normalizeBrandColor(projectBrandColor) ?? cleanText(projectBrandColor) ?? null;
  const brand = branding?.primaryColor ?? project;
  const accent = branding?.secondaryColor ?? null;
  return { brand, accent };
}

/**
 * The company's line in the running foot, as separate facts.
 *
 * Empty parts are dropped rather than printed as a separator with nothing beside it,
 * and a company with no name and no address and no contact prints no line at all.
 */
export function companyFooterFacts(branding: CompanyBranding | null | undefined): string[] {
  if (!branding) return [];
  return [branding.companyName, branding.footerAddress, branding.contactLine]
    .map((value) => (value ?? "").trim())
    .filter((value) => value.length > 0);
}
