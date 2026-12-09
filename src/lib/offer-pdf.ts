import { bedroomsValue, layoutFact } from "@/lib/unit-facts";
import { advisorLine, salesDeskLine, trackRecordItems } from "@/lib/offer-copy";
import { extraCostsCaption, normaliseExtraCosts, splitExtraCosts } from "@/lib/offer-extra-costs";
import { priceBreakdown } from "@/lib/price-breakdown";
import { poolsWording, renderDisclaimer } from "@/lib/render-labels";
import { brochurePageSurvivesClientCopy, slotHasSourcedContent } from "@/lib/proposal-sourced";
import { maintenanceQualifier, termQualifier, termsNote } from "@/lib/term-provenance";
import { printableDossier } from "@/lib/dossier-sources";
import { dossierAssetPaths } from "@/lib/asset-paths";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, developerCopyApplies } from "@/lib/developer-copy";
import { stripInventedCopy } from "@/lib/offer-legacy-copy";
import {
  handoverWords,
  instalmentHeadline,
  renderRowLabel,
  scheduleCounts,
  scheduleSummary,
} from "@/lib/schedule-labels";
import { describeFeature, specificationRows } from "@/lib/offer-specs";
import { jsPDF } from "jspdf";

import {
  CONTENT_W,
  PAGE,
  createTheme,
  factCell,
  fill,
  fitInside,
  hairline,
  line as typeLine,
  measureParagraph,
  mix,
  onColor,
  paragraph,
  plate,
  registerPdfFonts,
  tableHeader,
  tableRow,
  tint,
  tracked,
  useFont,
  type Box,
  type Theme,
} from "@/lib/pdf-theme";

import {
  companyFooterFacts,
  isEmptyBranding,
  resolveBrandingColors,
  type CompanyBranding,
} from "@/lib/company-branding";

import {
  formatCurrency,
  formatDate,
  type Building,
  type BuildingType,
  type OfferRecord,
  type PlanRecord,
  type Project,
  type ProposalDossier,
  type RoomDimension,
  type Unit,
} from "@/lib/app-data";
import {
  buildPaymentSchedule,
  type OfferSnapshotInput,
  type OfferUnit,
  type PaymentCalculation,
  type PaymentPlan,
} from "@/lib/offer-engine";
import {
  PROPOSAL_SLOTS,
  buildOfferPagePlan,
  type OfferPagePlanEntry,
  type StaticSlotKey,
} from "@/lib/proposal-sequence";

type LoadedImage = {
  dataUrl: string;
  format: "JPEG" | "PNG";
  width: number;
  height: number;
};

type RgbTuple = [number, number, number];

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 16;
const FOOTER_Y = PAGE_H - 11;

const DEFAULT_BRAND: RgbTuple = [26, 60, 52];
const INK: RgbTuple = [24, 32, 29];
const MUTED: RgbTuple = [96, 110, 105];
const BORDER: RgbTuple = [218, 224, 220];
const SURFACE: RgbTuple = [245, 247, 244];
const WHITE: RgbTuple = [255, 255, 255];

/**
 * The document's design tokens for the render in progress.
 *
 * One theme per document, built from the project's own brand colour, so every page -
 * brochure plate, studio spread, generated schedule - is set from the same palette and
 * type scale.
 */
let offerTheme: Theme = createTheme();

/**
 * What the running head needs to know: the developer's mark, the project it belongs to,
 * and the section the current page sits in. Set once per document and updated per page.
 */
const pageChrome: {
  logoImg: LoadedImage | null;
  developerName: string;
  projectName: string;
  section: string;
} = { logoImg: null, developerName: "", projectName: "", section: "" };

/** On a full-bleed brand field: the pale ink, and the rule that separates marks. */
function themeMutedOnBrand(): RgbTuple {
  return mix(offerTheme.color.white, offerTheme.color.brandDeep, 0.3);
}
function themeRuleOnBrand(): RgbTuple {
  return mix(offerTheme.color.white, offerTheme.color.brandDeep, 0.62);
}

function readText(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

function parseHexColor(hex: string): RgbTuple | null {
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return [r, g, b];
}

function mixWithWhite(color: RgbTuple, weightWhite: number): RgbTuple {
  return [
    Math.round(color[0] * (1 - weightWhite) + 255 * weightWhite),
    Math.round(color[1] * (1 - weightWhite) + 255 * weightWhite),
    Math.round(color[2] * (1 - weightWhite) + 255 * weightWhite),
  ];
}

async function loadImageAsset(
  src: string | undefined,
  options: { preserveLossless?: boolean; preserveAlpha?: boolean } = {},
): Promise<LoadedImage | null> {
  if (!src || typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) {
          resolve(null);
          return;
        }
        const maxDim = options.preserveLossless ? 2400 : 2000;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        const isPngSource = src.startsWith("data:image/png") || src.toLowerCase().includes(".png");
        const usePng = Boolean(options.preserveLossless || options.preserveAlpha || isPngSource);

        if (!options.preserveAlpha) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = usePng
          ? canvas.toDataURL("image/png")
          : canvas.toDataURL("image/jpeg", 0.92);
        canvas.width = 0;
        canvas.height = 0;
        resolve({
          dataUrl,
          format: usePng ? "PNG" : "JPEG",
          width,
          height,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitRect(imgW: number, imgH: number, maxW: number, maxH: number): { w: number; h: number } {
  const ratio = Math.min(maxW / imgW, maxH / imgH);
  return { w: imgW * ratio, h: imgH * ratio };
}

function drawHeaderBand(doc: jsPDF, title: string, subtitle: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...INK);
  doc.text(title, MARGIN, 24);

  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...MUTED);
    doc.text(subtitle, MARGIN, 30);
  }

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.line(MARGIN, 34, PAGE_W - MARGIN, 34);
}

function stampRunningHeadersAndFooters(
  doc: jsPDF,
  projectName: string,
  unitCode: string,
  clientName: string,
  offerDate: string,
) {
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);

    if (page > 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`${projectName}  ·  Unit ${unitCode}`, MARGIN, 11);
      doc.text("Official unit proposal", PAGE_W - MARGIN, 11, { align: "right" });
    }

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.line(MARGIN, FOOTER_Y - 5, PAGE_W - MARGIN, FOOTER_Y - 5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`Prepared for ${clientName}  ·  ${formatDate(offerDate)}`, MARGIN, FOOTER_Y);
    doc.text(`Page ${page} of ${totalPages}`, PAGE_W - MARGIN, FOOTER_Y, { align: "right" });
  }
}

export type OfferPdfOptions = {
  /**
   * The workspace profile's name, printed in the running foot as the preparer when
   * the offer itself names no agent. The offer's own agent always wins.
   */
  preparedBy?: string | undefined;
  /**
   * The company's own branding: name, logo, colours, and the address and contact
   * line printed on the cover. Left out, or empty, keeps the document exactly as it
   * was before a company could set any of it.
   */
  branding?: CompanyBranding | undefined;
  /**
   * Optional image loader override. Defaults to the browser Image/canvas
   * pipeline in loadImageAsset; tests and server-side callers can inject a
   * loader that understands data: URLs directly.
   */
  imageLoader?: (
    src: string | undefined,
    options: { preserveLossless?: boolean; preserveAlpha?: boolean },
  ) => Promise<LoadedImage | null>;
  /**
   * "client" (the default for an export) drops every spread with nothing sourced to
   * print and lets the sequence flex. "draft" keeps them, so the operator can see
   * what is missing and fill it. An obvious blank in a draft is honest; a blank in a
   * client's copy is not.
   */
  mode?: "client" | "draft";
};

/**
 * Read PNG/JPEG pixel dimensions straight from a data: URL, with no canvas.
 * Returns null when the payload is not a PNG or JPEG data URL.
 */
export function imageSizeFromDataUrl(src: string): { width: number; height: number } | null {
  const comma = src.indexOf(",");
  if (!src.startsWith("data:") || comma < 0) return null;
  const mime = src.slice(5, src.indexOf(";") > 0 ? src.indexOf(";") : comma);
  let bytes: Uint8Array;
  try {
    const binary = atob(src.slice(comma + 1));
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  } catch {
    return null;
  }
  if (mime === "image/png" && bytes.length > 24) {
    const view = new DataView(bytes.buffer);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if ((mime === "image/jpeg" || mime === "image/jpg") && bytes.length > 4) {
    // Walk JPEG markers to the start-of-frame segment.
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1]!;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        const view = new DataView(bytes.buffer);
        return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
      }
      const view = new DataView(bytes.buffer);
      offset += 2 + view.getUint16(offset + 2);
    }
  }
  return null;
}

/**
 * Data-URL image loader that skips the canvas entirely: the original bytes
 * are embedded as-is. Works in the browser and in Node, which makes the PDF
 * builder testable outside a DOM.
 */
export function loadDataUrlImage(src: string | undefined): Promise<LoadedImage | null> {
  if (!src || !src.startsWith("data:")) return Promise.resolve(null);
  const size = imageSizeFromDataUrl(src);
  if (!size) return Promise.resolve(null);
  const format = src.slice(5, 15).includes("png") ? ("PNG" as const) : ("JPEG" as const);
  return Promise.resolve({ dataUrl: src, format, width: size.width, height: size.height });
}

type PageFormat = { w: number; h: number };

const LONG_SIDE_MM = 297;

/**
 * The document's page size.
 *
 * A4 landscape, always. The size used to be taken from the first brochure image that
 * loaded, so an offer built on a 16:9 brochure printed on a 297 x 167 mm page and the
 * same developer's next offer could print at a different size entirely. Brochure pages
 * are letterboxed into A4 instead: the plate is the page's content, and the running head
 * and foot sit in the bands above and below it.
 */
function resolvePageFormat(_brochureImages: Array<LoadedImage | null>): PageFormat {
  return { w: PAGE.w, h: PAGE.h };
}

function drawFullBleedImage(doc: jsPDF, img: LoadedImage, page: PageFormat) {
  doc.setFillColor(...WHITE);
  doc.rect(0, 0, page.w, page.h, "F");
  const sized = fitRect(img.width, img.height, page.w, page.h);
  const x = (page.w - sized.w) / 2;
  const y = (page.h - sized.h) / 2;
  doc.addImage(img.dataUrl, img.format, x, y, sized.w, sized.h);
}

/**
 * The running head: the developer's own mark on the left, the project it belongs to
 * beside it, and the section this page sits in on the right, over a hairline.
 *
 * The mark is the developer's, not the studio's. The document is theirs; the studio's
 * credit is one line in the running foot.
 */
function drawMasthead(doc: jsPDF, page: PageFormat) {
  const theme = offerTheme;
  const m = PAGE.margin;
  const x = m;
  tracked(doc, theme, pageChrome.projectName, x, PAGE.masthead, {
    size: 6.8,
    color: theme.color.ink,
    charSpace: 0.85,
    maxWidth: page.w - m - x - 78,
  });
  if (pageChrome.section) {
    tracked(doc, theme, pageChrome.section, page.w - m, PAGE.masthead, {
      size: theme.size.eyebrow,
      color: theme.color.muted,
      align: "right",
      maxWidth: 72,
    });
  }
  hairline(doc, m, PAGE.rule, page.w - m, PAGE.rule, theme.color.rule, 0.3);
}

/**
 * Who the running foot credits as having prepared the document.
 *
 * The agent who made the offer comes first: the field exists on the offer, it is what
 * the offer list shows, and a document that credits someone else is wrong for a
 * workspace of sales agents. The workspace profile is only a fallback for an offer
 * with no agent on it, and with neither the credit is left off rather than invented.
 */
export function preparedByCredit(
  agentName: string | null | undefined,
  profileName: string | null | undefined,
): string | null {
  const agent = (agentName ?? "").trim();
  if (agent) return agent;
  const profile = (profileName ?? "").trim();
  return profile.length > 0 ? profile : null;
}

/**
 * The running foot: who prepared it, what it is, and where the reader is.
 *
 * The prepared-by credit is the only place the studio's name appears. It is deliberately
 * the quietest line on the page: this is the developer's document, sent by their sales
 * desk, and the studio's mark must not sit over theirs.
 */
/**
 * The credit line in the running foot, as separate facts.
 *
 * An offer can be built before the buyer is known, so the buyer's clause is dropped
 * rather than printed as "Prepared exclusively for ." with nothing after it.
 */
export function generatedFooterFacts(
  offer: Pick<OfferRecord, "id" | "client_name" | "valid_until">,
): string[] {
  const client = (offer.client_name ?? "").trim();
  const ref = offer.id ? offer.id.slice(0, 8).toUpperCase() : "";
  return [
    client ? `Prepared exclusively for ${client}` : "",
    ref ? `Ref #${ref}` : "",
    offer.valid_until ? `Valid until ${formatDate(offer.valid_until)}` : "",
  ].filter(Boolean);
}

function drawGeneratedFooter(
  doc: jsPDF,
  page: PageFormat,
  offer: OfferRecord,
  brandColor: RgbTuple,
  spreadLabel?: string,
  onBrand = false,
) {
  const theme = offerTheme;
  const m = PAGE.margin;
  const ink = onBrand ? theme.color.white : theme.color.ink;
  const quiet = onBrand ? themeMutedOnBrand() : theme.color.muted;
  hairline(
    doc,
    m,
    PAGE.footerRule,
    page.w - m,
    PAGE.footerRule,
    onBrand ? themeRuleOnBrand() : theme.color.rule,
    0.3,
  );
  const facts = generatedFooterFacts(offer);
  // The company that sent the document, in the foot it shares with the offer's own
  // facts. The name only: the address and contact line belong on the cover, where
  // there is room to read them, and a foot that tries to hold all three would run
  // into the spread number on the right.
  const footCompanyName = (companyBrandingRef.branding?.companyName ?? "").trim();
  const cappedCompanyName =
    footCompanyName.length > 28 ? `${footCompanyName.slice(0, 27).trimEnd()}…` : footCompanyName;
  const offeredFacts = cappedCompanyName ? [...facts, cappedCompanyName] : facts;
  // A foot line that runs too long would reach the spread number on the right, so the
  // company name is the part that gives way: the offer's own facts always print.
  const footFacts =
    cappedCompanyName && offeredFacts.join("   ·   ").length > 110 ? facts : offeredFacts;
  chromeText(() => {
    // Who prepared it: the offer's own agent, then the workspace profile. No name
    // baked into the source: this document is sent by whoever is selling.
    const preparedBy = preparedByCredit(offer.agent_name, preparedByRef.name);
    if (preparedBy) {
      tracked(doc, theme, `Prepared by ${preparedBy}`, m, PAGE.footerBaseline, {
        size: 6.2,
        color: quiet,
        charSpace: 0.45,
      });
    }
    typeLine(doc, theme, footFacts.join("   ·   "), page.w / 2, PAGE.footerBaseline, {
      size: 6.6,
      color: quiet,
      align: "center",
    });
    if (spreadLabel) {
      const match = /Spread\s+(\d+)\s*\/\s*(\d+)/i.exec(spreadLabel);
      const label = match ? `${match[1]!.padStart(2, "0")} / ${match[2]}` : spreadLabel;
      tracked(doc, theme, label, page.w - m, PAGE.footerBaseline, {
        size: 6.4,
        color: ink,
        charSpace: 0.5,
        align: "right",
      });
    }
  });
}

/**
 * The last page of a copy that left spreads out.
 *
 * It prints the spreads the sequence has and this file does not, each with the reason, so
 * the person handing the document over can answer "why are there only fifteen pages?"
 * without opening the app.
 */
function drawCoverageNote(
  doc: jsPDF,
  page: PageFormat,
  theme: Theme,
  gaps: CoverageGap[],
  printed: number,
  planned: number,
) {
  const m = PAGE.margin;
  const fullW = page.w - m * 2;
  drawSpreadTitle(
    doc,
    page,
    "What this file leaves out",
    `The sequence has ${planned} spreads. This copy prints ${printed}. The ${
      gaps.length === 1 ? "spread" : `${gaps.length} spreads`
    } below had nothing sourced to print.`,
    "Coverage",
  );
  let y = PAGE.contentTop + 30;
  const limit = PAGE.contentBottom - 10;
  for (const gap of gaps) {
    if (y > limit - 12) break;
    tracked(doc, theme, String(gap.slot).padStart(2, "0"), m, y, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
      charSpace: 0.8,
    });
    paragraph(doc, theme, gap.title, m + 14, y, fullW - 14, {
      size: theme.size.h3,
      role: "bold",
      color: theme.color.ink,
      maxLines: 1,
    });
    paragraph(doc, theme, gap.reason, m + 14, y + 7, fullW - 14, {
      size: theme.size.small,
      color: theme.color.muted,
      maxLines: 2,
    });
    y += 17;
    hairline(doc, m, y - 6, page.w - m, y - 6, theme.color.rule, 0.3);
  }
}

/** The largest of `sizes` at which the text still sets on one line. */
function fitOneLine(doc: jsPDF, theme: Theme, text: string, width: number, sizes: number[]): number {
  for (const size of sizes) {
    useFont(doc, theme, "light", size);
    if (doc.getTextWidth(text) <= width) return size;
  }
  return sizes[sizes.length - 1]!;
}

/**
 * The section header: a small tracked section mark, the headline in the light weight,
 * a standfirst, and a hairline that closes the block.
 *
 * The headline is set on one line. A two-line headline on a landscape page pushes the
 * standfirst into the rule and the rule into the content, which is how a page ends up
 * with its copy touching its own heading.
 */
function drawSpreadTitle(
  doc: jsPDF,
  page: PageFormat,
  title: string,
  subtitle: string,
  eyebrow?: string,
) {
  const theme = offerTheme;
  const m = PAGE.margin;
  let label = (eyebrow ?? "").trim();
  // The client copy drops empty spreads, so a sequence number that no longer describes
  // the document is dropped with them.
  if (sequenceShrank) label = label.replace(/^\s*\d+\s*·\s*/, "");
  const numbered = /^(\d{1,2})\s*·\s*(.*)$/.exec(label);
  if (numbered) {
    tracked(doc, theme, numbered[1]!, m, 29, { size: theme.size.eyebrow, color: theme.color.brand });
    tracked(doc, theme, numbered[2]!, m + 9, 29, {
      size: theme.size.eyebrow,
      color: theme.color.muted,
      maxWidth: page.w - m * 2 - 20,
    });
  } else if (label) {
    tracked(doc, theme, label, m, 29, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
      maxWidth: page.w - m * 2,
    });
  }

  const width = page.w - m * 2 - 40;
  const size = fitOneLine(doc, theme, title, width, [theme.size.h1, 18, 16, 14.5]);
  useFont(doc, theme, "light", size);
  doc.setTextColor(...theme.color.ink);
  doc.text(title, m, 39.5);

  if (subtitle) {
    typeLine(doc, theme, subtitle, m, 46, {
      size: theme.size.lead,
      color: theme.color.muted,
      maxWidth: width,
    });
  }
  hairline(doc, m, 51.5, page.w - m, 51.5, theme.color.rule, 0.3);
}

// One disclaimer line per page, however many renders the page carries.
const disclaimedPages = new WeakMap<jsPDF, Set<number>>();

/**
 * Paragraphs already set, per document. Two sections of a brochure sometimes carry the
 * same paragraph; printing it twice reads like a mistake, so the second section prints a
 * cross-reference to the page that has it instead. Nothing is ever rewritten.
 */
const printedCopyPages = new WeakMap<jsPDF, Map<string, { title: string; page: number }>>();
let currentSpreadTitle = "";

function printedCopyFor(doc: jsPDF): Map<string, { title: string; page: number }> {
  let map = printedCopyPages.get(doc);
  if (!map) {
    map = new Map();
    printedCopyPages.set(doc, map);
  }
  return map;
}

function copyKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function drawRenderDisclaimerOnce(doc: jsPDF) {
  const pageNumber = doc.getCurrentPageInfo().pageNumber;
  let seen = disclaimedPages.get(doc);
  if (!seen) {
    seen = new Set<number>();
    disclaimedPages.set(doc, seen);
  }
  if (seen.has(pageNumber)) return;
  seen.add(pageNumber);
  const theme = offerTheme;
  chromeText(() =>
    typeLine(doc, theme, renderDisclaimer(), PAGE.w - PAGE.margin, PAGE.footerRule - 2.4, {
      size: 6.2,
      role: "italic",
      color: theme.color.muted,
      align: "right",
    }),
  );
}

/**
 * Text that fits the width, ending in an ellipsis rather than cut mid-word. The trim is
 * bounded by the string's own length: a width that never satisfies the comparison - zero,
 * negative, or NaN from a font the browser has not measured yet - would otherwise spin.
 */
export function ellipsize(doc: jsPDF, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let cut = text;
  let guard = 0;
  while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > maxWidth) {
    cut = cut.slice(0, -1);
    guard += 1;
    if (guard > text.length + 1) {
      throw new Error(`Text trim did not terminate on a ${text.length}-character label at ${maxWidth}mm.`);
    }
  }
  return `${cut.trimEnd()}…`;
}

/**
 * A client document must never print an empty frame with a caption in it: an image that
 * is not there is white space, not a reserved hole. The operator's draft still draws the
 * frame so they can see which slot is empty.
 */
let drawPlaceholderFrames = true;

/**
 * Where a spread's copy goes. A spread with an image prints its copy in the right-hand
 * column; a spread with no image is a text page, so the copy takes the full width. The
 * layout comes from whether the image exists, never from which spread it is.
 */
/** A subtitle that names where the project is without saying its name twice. */
/** The location with the project's own name stripped off its front, for under a title. */
export function locationWithoutName(location: string, projectName: string): string {
  const name = projectName.trim();
  if (!name) return location;
  const pattern = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}\\s*[,·-]?\\s*`, "i");
  const stripped = location.replace(pattern, "").trim();
  return stripped.length > 0 ? stripped : location;
}

function subtitleLine(location: string, projectName: string): string {
  if (!location) return projectName;
  return location.toLowerCase().includes(projectName.toLowerCase()) ? location : `${location} · ${projectName}`;
}

function copyColumn(page: PageFormat, hasImage: boolean): { x: number; w: number } {
  if (!hasImage) return { x: 14, w: page.w - 28 };
  const x = page.w / 2 + 8;
  return { x, w: page.w - 14 - x };
}

/**
 * Type for a text-only spread. A page with no picture is set like a page, not like a
 * column: larger body, real leading, and a heading with room above the copy. Short copy
 * stays short - the measure is wide so two bullets read as composed, not as a leftover.
 */
const TEXT_PAGE = { label: 13, body: 12.2, leading: 6.4, headingGap: 13, labelGap: 8 } as const;

function drawImageOrArchitecturalFrame(
  doc: jsPDF,
  img: LoadedImage | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  brandColor: RgbTuple,
  fallbackLabel: string,
  caption?: string,
) {
  const tint = mixWithWhite(brandColor, 0.93);
  if (!img && !drawPlaceholderFrames) return;
  if (img) {
    // The frame hugs the image: no white margins floating a picture inside a box.
    const sized = fitRect(img.width, img.height, w, h);
    const frameX = x + (w - sized.w) / 2;
    const frameY2 = y + (h - sized.h) / 2;
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(frameX - 1, frameY2 - 1, sized.w + 2, sized.h + 2, 2, 2, "FD");
    doc.addImage(img.dataUrl, img.format, frameX, frameY2, sized.w, sized.h);
    // The developer's own condition on their renders: illustrative, not to scale.
    drawRenderDisclaimerOnce(doc);
  } else {
    doc.setFillColor(...tint);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setDrawColor(...mixWithWhite(brandColor, 0.78));
    doc.setLineWidth(0.2);
    for (let gx = x + 12; gx < x + w; gx += 14) {
      doc.line(gx, y, gx, y + h);
    }
    for (let gy = y + 12; gy < y + h; gy += 14) {
      doc.line(x, gy, x + w, gy);
    }
    doc.setFillColor(...brandColor);
    doc.roundedRect(x + 10, y + h / 2 - 11, w - 20, 22, 1.5, 1.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...WHITE);
    doc.text(fallbackLabel, x + w / 2, y + h / 2 + 1.2, { align: "center", maxWidth: w - 26 });
  }
  if (caption) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(caption, x, y + h + 4.5, { maxWidth: w });
  }
}

function drawBulletList(
  doc: jsPDF,
  items: string[],
  x: number,
  startY: number,
  maxW: number,
  brandColor: RgbTuple,
  maxItems = 5,
): number {
  let y = startY;
  for (const item of items.slice(0, maxItems)) {
    const clean = item.trim();
    if (!clean) continue;
    doc.setFillColor(...brandColor);
    doc.circle(x + 1.8, y - 1.2, 1.1, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(clean, maxW - 7) as string[];
    doc.text(lines, x + 5.5, y);
    y += Math.max(1, lines.length) * 4.5 + 2.2;
  }
  return y;
}

function readDossier(project: Record<string, unknown>): Partial<ProposalDossier> {
  // A dossier saved before the template was blanked still holds the old invented copy, and
  // blanking the template cannot reach stored rows. The known inventions are removed, then
  // copy the project was seeded with is blanked, by the same rule the preview uses.
  return printableDossier(project) as Partial<ProposalDossier>;
}

/**
 * Explains why a full proposal export would come out with nothing in
 * it, or returns null when the document has real content. A tagged brochure
 * image or any filled-in proposal content (the dossier the studio spreads print,
 * images or text) is enough, so an imperfect project still exports; the export
 * is only refused when the document would have nothing at all to show.
 */
export function describeEmptyProposalExport(snapshot: OfferSnapshotInput): string[] | null {
  if (!snapshot.fullProposal) return null;

  const pagePlan = buildOfferPagePlan(snapshot.includedBrochurePages, snapshot.plans, {
    fullProposal: true,
  });
  const hasBrochureImage = pagePlan.some(
    (entry) =>
      entry.kind === "brochure" &&
      Boolean(readText(snapshot.includedBrochurePages[entry.pageIndex] ?? null, "image_path")),
  );

  const dossier = readDossier(snapshot.project);
  const hasDossierImage = Object.values(dossier).some(
    (value) =>
      typeof value === "string" &&
      value.length > 0 &&
      (value.startsWith("/") ||
        value.startsWith("local://") ||
        value.startsWith("data:") ||
        value.startsWith("http")),
  );

  const hasDossierContent = Object.values(dossier).some((value) => {
    if (typeof value === "string") return value.trim().length > 0;
    if (typeof value === "number") return true;
    if (Array.isArray(value)) {
      return value.some((item) => String(item ?? "").trim().length > 0);
    }
    return false;
  });

  if (hasBrochureImage || hasDossierImage || hasDossierContent) return null;

  const gaps: string[] = [];
  const projectName = readText(snapshot.project, "name") || "this project";
  const brochurePdfPath = readText(snapshot.project, "brochure_pdf_path");
  const includedPages = snapshot.includedBrochurePages.length;
  const taggedPages = pagePlan.filter((entry) => entry.kind === "brochure").length;

  if (includedPages === 0) {
    gaps.push(
      brochurePdfPath
        ? `a brochure PDF is uploaded for ${projectName} but none of its pages are imported into the offer (open Projects → Brochure pages, import the pages, then set each page's Proposal page)`
        : "no brochure pages are included in this offer (add them in Projects → Brochure pages, then set each page's Proposal page)",
    );
  } else if (taggedPages === 0) {
    gaps.push(
      `${includedPages} brochure ${
        includedPages === 1 ? "page is" : "pages are"
      } included but none is tagged to a proposal page (set each page's Proposal page in Projects → Brochure pages)`,
    );
  } else {
    gaps.push(
      "the tagged brochure pages have no image attached (re-upload them in Projects → Brochure pages)",
    );
  }

  gaps.push(
    `no spread images are uploaded for ${projectName} (open Projects → proposal dossier studio, then "Edit the proposal content")`,
  );

  return gaps;
}

function readStringArray(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function drawSpecCells(
  doc: jsPDF,
  items: Array<[string, string]>,
  x: number,
  y: number,
  width: number,
  columns: number,
) {
  const colW = width / columns;
  // A cell with no value is not a row: the label is not printed over a blank.
  const cells = items.filter(([, val]) => String(val ?? "").trim().length > 0);
  cells.forEach(([label, val], idx) => {
    const col = idx % columns;
    const row = Math.floor(idx / columns);
    const cellX = x + col * colW;
    const cellY = y + row * 17;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label, cellX, cellY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(val, cellX, cellY + 5, { maxWidth: colW - 5 });
  });
}

/**
 * The cover.
 *
 * The developer's mark, the project's name in the light weight, and the client's own
 * dossier block: who it is prepared for, its reference, how long it stands, and the
 * standard list price. No badge, no monogram, no initials standing in for a logo the
 * developer already has.
 */
function drawCoverPage(
  doc: jsPDF,
  page: PageFormat,
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assets: SpreadAssetSet,
  theme: Theme,
) {
  const m = PAGE.margin;
  const projectName = readText(snapshot.project, "name") || "Property Offer";
  const developerName = readText(snapshot.project, "developer_name") || projectName;
  const location = readText(snapshot.project, "location");
  const currency = readText(snapshot.project, "currency") || "USD";
  const dossier = readDossier(snapshot.project);
  const tagline = (dossier.tagline ?? "").trim();
  const bandH = 46;

  // The head band. A developer's reverse logo belongs on a dark field, and a full-width
  // band is how their own brochure and stationery use it.
  fill(doc, 0, 0, page.w, bandH, theme.color.brandDeep);
  if (assets.logoImg) {
    const sized = fitInside(assets.logoImg.width, assets.logoImg.height, 66, 17);
    doc.addImage(
      assets.logoImg.dataUrl,
      assets.logoImg.format,
      m,
      bandH / 2 - sized.h / 2 - 2,
      sized.w,
      sized.h,
    );
  } else {
    tracked(doc, theme, developerName, m, bandH / 2 + 2, {
      size: 11,
      color: theme.color.white,
      charSpace: 1.6,
      maxWidth: 130,
    });
  }
  tracked(doc, theme, "Private client proposal", page.w - m, bandH / 2 - 2, {
    size: theme.size.eyebrow,
    color: themeMutedOnBrand(),
    charSpace: 1.1,
    align: "right",
  });
  // Whose document this is: the company's name sits under the label in the same
  // band, and only when the company has a name of its own to print.
  const coverCompanyName = (companyBrandingRef.branding?.companyName ?? "").trim();
  if (coverCompanyName) {
    tracked(doc, theme, coverCompanyName, page.w - m, bandH / 2 + 4.4, {
      size: theme.size.micro,
      color: theme.color.white,
      charSpace: 0.6,
      align: "right",
      maxWidth: 90,
    });
  }

  const panelW = 80;
  const panelX = page.w - m - panelW;
  const panelY = bandH + 12;
  const panelH = PAGE.footerRule - 6 - panelY;

  const nameSize = fitOneLine(doc, theme, projectName, panelX - m - 10, [
    theme.size.display + 10,
    theme.size.display + 4,
    theme.size.display,
    32,
  ]);
  useFont(doc, theme, "light", nameSize);
  doc.setTextColor(...theme.color.ink);
  doc.text(projectName, m, 88);

  let y = 99;
  if (tagline) {
    y = paragraph(doc, theme, tagline, m, y, panelX - m - 10, {
      size: theme.size.lead,
      role: "italic",
      color: theme.color.muted,
      leading: 5.2,
      maxLines: 2,
    }) + 6.4;
  }
  if (location) {
    typeLine(doc, theme, locationWithoutName(location, projectName), m, y, {
      size: theme.size.small,
      color: theme.color.muted,
      maxWidth: panelX - m - 10,
    });
  }

  // The note the desk wrote for this client, in the band between the location and the
  // rule above the facts. Two lines at most, cut with an ellipsis, and nothing at all
  // when it is empty: a cover without a note is the cover it always was.
  const coverNote = (offer.note ?? "").trim();
  if (coverNote) {
    paragraph(doc, theme, coverNote, m, y + 8, panelX - m - 10, {
      size: theme.size.small,
      role: "italic",
      color: theme.color.muted,
      leading: 4.4,
      maxLines: 2,
    });
  }

  hairline(doc, m, 136, panelX - 10, 136, theme.color.ruleStrong, 0.4);
  const factW = (panelX - 10 - m) / 4;
  const facts: Array<[string, string]> = [
    ["Unit", snapshot.unit.code || "—"],
    ["Layout", layoutFact(snapshot.unit.area, snapshot.unit.bedrooms)],
    ["Floor", snapshot.unit.floor || "—"],
    [
      "Delivery",
      snapshot.unit.deliveryPeriod ? formatDate(snapshot.unit.deliveryPeriod) : "To be confirmed",
    ],
  ];
  facts.forEach(([label, value], index) => {
    factCell(doc, theme, label, value, m + index * factW, 146, {
      width: factW - 6,
      valueSize: theme.size.h3 + 0.6,
    });
  });

  // The company that sent it: its mark and its own line, on the cover's foot under a
  // rule. Nothing here prints when the company has set nothing, which is why the
  // band is drawn only when there is something to draw.
  const companyFacts = companyFooterFacts(companyBrandingRef.branding);
  if (companyFacts.length > 0 || companyBrandingRef.logoImg) {
    const footY = 172;
    let companyX = m;
    const companyLogo = companyBrandingRef.logoImg;
    if (companyLogo) {
      const sized = fitInside(companyLogo.width, companyLogo.height, 34, 8);
      doc.addImage(companyLogo.dataUrl, companyLogo.format, m, footY - 1 - sized.h, sized.w, sized.h);
      companyX = m + sized.w + 7;
    }
    // The rule starts where the logo ends, so the company's mark is never crossed by it.
    hairline(doc, companyX, footY - 12, page.w - m, footY - 12, theme.color.rule, 0.3);
    if (companyFacts.length > 0) {
      typeLine(doc, theme, companyFacts.join("   ·   "), companyX, footY, {
        size: theme.size.micro,
        color: theme.color.muted,
        maxWidth: page.w - m - companyX,
      });
    }
  }

  // The client's own dossier block.
  fill(doc, panelX, panelY, panelW, panelH, theme.color.tint);
  const px = panelX + 9;
  const pw = panelW - 18;
  // An offer can be built before the buyer is known. With no client name the block
  // and its rule are left out rather than printed empty; the facts below it stay
  // exactly where they are.
  const clientName = (offer.client_name ?? "").trim();
  if (clientName) {
    tracked(doc, theme, "Prepared for", px, panelY + 12, {
      size: theme.size.eyebrow,
      color: theme.color.muted,
    });
    paragraph(doc, theme, clientName, px, panelY + 21, pw, {
      size: theme.size.h2,
      role: "bold",
      color: theme.color.ink,
      leading: 5.6,
      maxLines: 2,
    });
    hairline(doc, px, panelY + 34, px + pw, panelY + 34, theme.color.rule, 0.3);
  }
  factCell(doc, theme, "Reference", `#${offer.id.slice(0, 8).toUpperCase()}`, px, panelY + 44, {
    width: pw,
    valueSize: theme.size.h3,
  });
  factCell(doc, theme, "Issued", formatDate(offer.offer_date), px, panelY + 58, {
    width: pw,
    valueSize: theme.size.h3,
  });
  factCell(doc, theme, "Valid until", formatDate(offer.valid_until), px, panelY + 72, {
    width: pw,
    valueSize: theme.size.h3,
  });
  hairline(doc, px, panelY + 86, px + pw, panelY + 86, theme.color.rule, 0.3);
  tracked(doc, theme, "Standard list price", px, panelY + 94, {
    size: theme.size.eyebrow,
    color: theme.color.muted,
  });
  useFont(doc, theme, "bold", 15);
  doc.setTextColor(...theme.color.ink);
  doc.text(formatCurrency(snapshot.unit.listPrice, currency), px, panelY + 105, { maxWidth: pw });
}

type SpreadAssetSet = {
  logoImg: LoadedImage | null;
  projectLogoImg: LoadedImage | null;
  masterImg: LoadedImage | null;
  unnumberedMasterImg: LoadedImage | null;
  floorImg: LoadedImage | null;
  slotImgs: Record<string, LoadedImage | null>;
};

/** The mark on a badge when there is no logo: the name's initials, not its first two letters. */
/**
 * The spreads a client copy will leave out, named.
 *
 * A client copy drops every spread with nothing sourced to print, and that is right:
 * an empty frame is worse than a page that is not there. Doing it silently is not. A
 * salesperson who knows the plan has a lounges spread and gets a document without one
 * has no way to tell whether the app forgot it or the project has no data for it, so
 * the spreads are named before the export, from the same test the export runs.
 *
 * The one difference from the export itself: the export also drops a spread whose only
 * content is an image that failed to load, which this cannot know before the images are
 * fetched. So this list is "spreads with nothing sourced", not a promise about images.
 */
export function clientCopyDroppedSpreads(
  snapshot: OfferSnapshotInput,
): Array<{ slot: number; title: string }> {
  if (!snapshot.fullProposal) return [];
  const pagePlan = buildOfferPagePlan(snapshot.includedBrochurePages, snapshot.plans, {
    fullProposal: true,
  });
  const dossier = readDossier(snapshot.project) as unknown as Record<string, unknown>;
  const projectRecord = snapshot.project as unknown as Record<string, unknown>;
  const extra = {
    projectLogoPath: readText(projectRecord, "project_logo_path") || null,
    masterPlanPath:
      readText(projectRecord, "master_plan_path") ||
      readText(projectRecord, "unnumbered_master_plan_path") ||
      null,
    developerCopy: developerCopyApplies(projectRecord),
  };
  const dropped: Array<{ slot: number; title: string }> = [];
  for (const entry of pagePlan) {
    if (entry.kind !== "studio_spread") continue;
    if (slotHasSourcedContent(entry.slotKey, dossier, extra)) continue;
    const slot = PROPOSAL_SLOTS.find((candidate) => candidate.key === entry.slotKey);
    dropped.push({ slot: slot?.slot ?? 0, title: slot?.title ?? entry.slotKey });
  }
  return dropped;
}

/**
 * The spreads a client copy leaves out, with the reason each one is missing.
 *
 * The export used to drop them silently: a document numbered 1 / 15 when the sequence has
 * 22 spreads left the salesperson holding it with no way to tell whether the app forgot a
 * page or the project simply has nothing for it. The PDF now names them on its last page,
 * from this list, so the answer travels with the file.
 */
export type CoverageGap = { slot: number; title: string; reason: string };

export function coverageGaps(
  pagePlan: OfferPagePlanEntry[],
  printedPlan: OfferPagePlanEntry[],
): CoverageGap[] {
  const printed = new Set(printedPlan);
  const gaps: CoverageGap[] = [];
  for (const entry of pagePlan) {
    if (printed.has(entry)) continue;
    const slotKey = entry.kind === "brochure" || entry.kind === "studio_spread" ? entry.slotKey : null;
    const slot = slotKey ? PROPOSAL_SLOTS.find((candidate) => candidate.key === slotKey) : undefined;
    gaps.push({
      slot: slot?.slot ?? entry.slot,
      title:
        slot?.title ??
        (entry.kind === "payment_plan_comparison" ? "Payment plan comparison" : "Payment plan"),
      reason: coverageReason(entry),
    });
  }
  return gaps.sort((a, b) => a.slot - b.slot);
}

function coverageReason(entry: OfferPagePlanEntry): string {
  switch (entry.kind) {
    case "brochure":
      return "Its brochure page could not be loaded.";
    case "studio_spread":
      return "The brochure has no page for it, and the project has no copy of its own.";
    case "payment_plan_comparison":
      return "This offer carries one payment schedule, so there is nothing to compare.";
    default:
      return "Nothing was sourced for it.";
  }
}

export function brandInitials(name: string): string {
  const words = name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word.length > 0);
  const [first, second] = words;
  if (!first) return "";
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase();
}

/**
 * A website the document may print.
 *
 * A reserved placeholder domain (`something.example`, `.invalid`, `.test`, `localhost`)
 * is not a website a client can visit, so the sales-desk line drops it rather than
 * printing an address that does not resolve.
 */
function printableWebsite(url: string | null | undefined): string {
  const value = (url ?? "").trim();
  if (!value) return "";
  if (/(^|[/.@])(example|invalid|test|localhost)(\.|$|\/)/i.test(value)) return "";
  return value;
}


/** The part of the proposal each static spread belongs to. */
const CHAPTERS: Partial<Record<StaticSlotKey, string>> = {
  overview: "The project",
  location: "The project",
  facilities: "What surrounds you",
  access: "What surrounds you",
  business_dining: "What surrounds you",
  entertainment: "What surrounds you",
  clubhouse: "What surrounds you",
  pools_gym: "What surrounds you",
  lounges_coworking: "What surrounds you",
  restaurants_cafes: "What surrounds you",
  apartments_render: "The homes",
  building_render: "The homes",
  interior_intro: "The homes",
  interior_features: "The homes",
  branded_apartments: "Closing",
  about_developer: "The developer",
};

export type SpreadSpec = {
  eyebrow: string;
  title: string;
  subtitle: string;
  /** The small label that introduces the copy column. */
  label: string;
  body: string;
  /** A second paragraph, printed under the first when the record carries one. */
  secondBody?: string | undefined;
  bullets?: string[] | undefined;
  facts?: Array<[string, string]> | undefined;
  /** A note set at the foot of the copy column, under the facts. */
  note?: string | undefined;
  /** A hero spread: the picture takes the page and the copy sits under it. */
  hero?: boolean | undefined;
  /** A picture page: the image runs the full content height with the copy beside it. */
  fullHeight?: boolean | undefined;
  image: LoadedImage | null;
  /** A short line under a full-width image. */
  caption?: string | undefined;
  /** Source line for copy taken from the developer's brochure. */
  source?: string | undefined;
  /** The hotel or operator named on the spread, printed as a band under the image. */
  partner?: string | undefined;
};

/** A bullet character the source text carried into the copy. */
const BULLET_LEAD = /^\s*(?:[•·▪◦*\-–—]\s*)+/;

/**
 * The developer's copy, split the way it was written.
 *
 * Brochure paragraphs arrive as one string: sometimes two paragraphs, sometimes a run of
 * bullets separated by nothing but a "•". Printed as a paragraph, the bullets collide
 * mid-sentence and the page reads as pasted text. Split here, they set as a list.
 */
export function copyBlocks(text: string | null | undefined): string[] {
  const raw = (text ?? "").replace(/\r/g, "").trim();
  if (!raw) return [];
  const paragraphs = raw.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const source = paragraphs.length > 1 ? paragraphs : raw.split(/\s*[•·]\s+/);
  return source
    .map((part) => part.replace(BULLET_LEAD, "").trim())
    .filter((part) => part.length > 0);
}

type CopyParts = {
  label: string;
  body: string;
  secondBody?: string | undefined;
  bullets?: string[] | undefined;
  facts?: Array<[string, string]> | undefined;
  /** A note that belongs at the foot of the column, under whatever the page lists. */
  note?: string | undefined;
  source?: string | undefined;
};

/**
 * One column of copy.
 *
 * A single paragraph sets as running text; two or more set as a list of items separated
 * by hairlines, which is what the developer's own bulleted copy asks for. The column
 * measures itself before it draws, so nothing can walk onto the footer.
 */
function drawCopyColumn(
  doc: jsPDF,
  theme: Theme,
  box: { x: number; y: number; w: number; limit: number },
  parts: CopyParts,
  options: { showLabel?: boolean | undefined; showSource?: boolean | undefined; size?: number | undefined } = {},
) {
  const { x, w, limit } = box;
  let y = box.y;
  const bodySize = options.size ?? theme.size.body + 0.2;
  const leading = bodySize * 0.3528 * 1.62;
  // The source line is set under the column, so the column has to leave room for it -
  // as many lines as the citation actually needs, so it never stops mid-phrase.
  const sourceText = options.showSource && parts.source ? `Source: ${parts.source}` : "";
  let sourceLines = 0;
  if (sourceText) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(theme.size.micro);
    sourceLines = (doc.splitTextToSize(sourceText, w) as string[]).length;
  }
  const sourceReserve = sourceLines > 0 ? sourceLines * 3.4 + 2.6 : 0;
  let pointerReserve = 0;
  const bodyLimit = () => limit - sourceReserve - pointerReserve;
  const room = () => Math.max(1, Math.floor((bodyLimit() - y) / leading) + 1);

  if (options.showLabel !== false && parts.label) {
    tracked(doc, theme, parts.label, x, y, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
      maxWidth: w,
    });
    y += 7.5;
  }

  const blocks = copyBlocks(parts.body);
  const extra = copyBlocks(parts.secondBody);
  // A paragraph another section already printed is replaced by a pointer to it.
  const refs: string[] = [];
  const seen = printedCopyFor(doc);
  const accept = (text: string): boolean => {
    const key = copyKey(text);
    if (!key) return false;
    const prior = seen.get(key);
    if (!prior) {
      seen.set(key, { title: currentSpreadTitle, page: doc.getCurrentPageInfo().pageNumber });
      return true;
    }
    if (prior.title && prior.title !== currentSpreadTitle) {
      const pointer = `Set out in full under ${prior.title}, page ${prior.page}.`;
      if (!refs.includes(pointer)) refs.push(pointer);
    }
    return false;
  };
  blocks.splice(0, blocks.length, ...blocks.filter(accept));
  extra.splice(0, extra.length, ...extra.filter(accept));
  if (refs.length > 0) pointerReserve = 7;
  if (blocks.length <= 1) {
    const single = blocks[0] ?? "";
    if (single) {
      y = paragraph(doc, theme, single, x, y, w, {
        size: bodySize,
        leading,
        color: theme.color.body,
        maxLines: room(),
      }) + leading * 0.8;
    }
    for (const text of extra) {
      if (y + leading * 2 > bodyLimit()) break;
      y = paragraph(doc, theme, text, x, y, w, {
        size: bodySize,
        leading,
        color: theme.color.body,
        maxLines: room(),
      }) + leading * 0.8;
    }
  } else {
    for (const item of [...blocks, ...extra]) {
      if (y + leading * 2 > bodyLimit()) break;
      if (!options.size) hairline(doc, x, y - 3.6, x + w, y - 3.6, theme.color.rule, 0.2);
      y = paragraph(doc, theme, item, x, y + 1.4, w, {
        size: bodySize,
        leading,
        color: theme.color.body,
        maxLines: room(),
      }) + leading * 0.85;
    }
  }

  if (parts.bullets?.length) {
    y += 2.4;
    for (const raw of parts.bullets.slice(0, 5)) {
      const item = raw.replace(BULLET_LEAD, "").trim();
      if (!item || y + 9 > bodyLimit()) break;
      hairline(doc, x, y - 3.4, x + w, y - 3.4, theme.color.rule, 0.2);
      y = paragraph(doc, theme, item, x, y + 1.6, w, {
        size: theme.size.body - 0.2,
        leading: 4.4,
        color: theme.color.body,
      }) + 4.6;
    }
  }

  if (parts.facts?.length) {
    y += 3;
    for (const [label, value] of parts.facts.slice(0, 6)) {
      if (y + 10 > bodyLimit()) break;
      hairline(doc, x, y, x + w, y, theme.color.rule, 0.2);
      tracked(doc, theme, label, x, y + 5.2, {
        size: theme.size.micro,
        color: theme.color.muted,
        maxWidth: w * 0.44,
      });
      typeLine(doc, theme, value, x + w, y + 5.4, {
        size: theme.size.small,
        role: "bold",
        color: theme.color.ink,
        align: "right",
        maxWidth: w * 0.52,
      });
      y += 9.6;
    }
  }

  if (parts.note) {
    y = paragraph(doc, theme, parts.note, x, Math.min(y + 3, bodyLimit()), w, {
      size: theme.size.micro,
      role: "italic",
      color: theme.color.muted,
      leading: 3.6,
      maxLines: 3,
    });
  }

  if (refs.length > 0) {
    // When the pointer is the only thing on the page it is set as a statement, not a
    // footnote: the section still opens, it just sends the reader to where the copy is.
    const onlyRefs = blocks.length === 0 && extra.length === 0;
    paragraph(doc, theme, refs.join(" "), x, Math.min(y + (onlyRefs ? 7 : 3.5), limit - sourceReserve), w, {
      size: onlyRefs ? theme.size.lead : theme.size.micro,
      role: onlyRefs ? "light" : "italic",
      color: onlyRefs ? theme.color.body : theme.color.muted,
      leading: onlyRefs ? theme.size.lead * 0.3528 * 1.55 : 3.4,
      maxLines: onlyRefs ? 3 : 2,
    });
  }

  if (options.showSource && parts.source && (blocks.length > 0 || extra.length > 0)) {
    paragraph(doc, theme, sourceText, x, Math.min(y + (refs.length > 0 ? 9.5 : 4.5), limit), w, {
      size: theme.size.micro,
      role: "italic",
      color: theme.color.muted,
      leading: 3.4,
      maxLines: Math.max(2, sourceLines),
    });
  }
}

/**
 * One editorial spread.
 *
 * The document's static spreads are all the same object: a section header, one image or
 * none, a column of copy, and an optional list of facts or highlights. Setting them from
 * a single function is what makes the sequence read as one publication instead of
 * nineteen layouts that happen to share a page size.
 *
 * A wide image runs across the page with the copy beneath it; a tall or square one sits
 * beside the copy. Either way the picture keeps its own proportions - it is never
 * cropped to fill a box the designer chose.
 */
/** How tall a column of copy will be, measured with the type it will be set in. */
function measureCopy(doc: jsPDF, theme: Theme, parts: CopyParts, w: number): number {
  const bodySize = theme.size.body + 0.2;
  const leading = bodySize * 0.3528 * 1.62;
  let height = parts.label ? 7.5 : 0;
  const blocks = [...copyBlocks(parts.body), ...copyBlocks(parts.secondBody)];
  if (blocks.length <= 1) {
    height += measureParagraph(doc, theme, blocks[0] ?? "", w, { size: bodySize, leading });
    height += leading * 0.8;
  } else {
    for (const item of blocks) {
      height += measureParagraph(doc, theme, item, w, { size: bodySize, leading }) + leading * 0.85 + 3.6;
    }
  }
  for (const raw of parts.bullets ?? []) {
    height += measureParagraph(doc, theme, raw.replace(BULLET_LEAD, ""), w, {
      size: theme.size.body - 0.2,
      leading: 4.4,
    }) + 4.6;
  }
  height += (parts.facts?.length ?? 0) * 9.6 + 3;
  return height;
}

/**
 * One editorial spread.
 *
 * The document's static spreads are all the same object: a section header, one image or
 * none, a column of copy, and an optional list of facts or highlights. Setting them from
 * a single function is what makes the sequence read as one publication instead of
 * nineteen layouts that happen to share a page size.
 *
 * The picture is placed by what the page has room for. A short copy block lets a wide
 * image run across the page with the text beneath it, which is how the brochure opens a
 * chapter. A long one keeps the image to its own column so the text is not squeezed into
 * a band. Either way the image keeps its own proportions: it is never cropped to fill a
 * box the designer chose.
 */
function drawEditorialSpread(
  doc: jsPDF,
  page: PageFormat,
  spec: SpreadSpec,
  theme: Theme,
) {
  drawSpreadTitle(doc, page, spec.title, spec.subtitle, spec.eyebrow);
  const m = PAGE.margin;
  const top = PAGE.contentTop + 24;
  const bottom = PAGE.contentBottom;
  const lastBaseline = bottom - 9;
  const fullW = page.w - m * 2;
  const parts: CopyParts = {
    label: spec.label,
    body: spec.body,
    secondBody: spec.secondBody,
    bullets: spec.bullets,
    facts: spec.facts,
    note: spec.note,
    source: spec.source,
  };
  currentSpreadTitle = spec.title;

  if (spec.image) {
    const aspect = spec.image.width / spec.image.height;
    const columnW = (fullW - 16) / 2;
    // The left column of the wide layout carries the narrative, the right one the facts.
    const narrative: CopyParts = {
      label: parts.label,
      body: parts.body,
      secondBody: parts.secondBody,
      note: parts.note,
      source: parts.source,
    };
    const rail: CopyParts = {
      label: parts.bullets?.length || parts.facts?.length ? "Key facts" : "",
      body: "",
      bullets: parts.bullets,
      facts: parts.facts,
    };
    // With no facts beside the copy there is no second column, so the narrative gets the
    // measure it needs instead of leaving half the width empty.
    const railEmpty = !parts.bullets?.length && !parts.facts?.length;
    const narrativeW = railEmpty ? fullW * 0.62 : columnW;
    const copyBelow =
      Math.max(measureCopy(doc, theme, narrative, narrativeW), measureCopy(doc, theme, rail, columnW)) +
      (parts.source ? 6 : 0);
    const imageH = spec.hero
      ? Math.min(fullW / aspect, Math.max(60, lastBaseline - top - copyBelow - 16))
      : Math.min(fullW / aspect, 96);
    const wideCopyTop = top + imageH + 11;
    if (spec.fullHeight) {
      // The best image in the file takes the page: full content height, the copy in the
      // measure that is left beside it, so the spread ends at the foot rather than at
      // two thirds of it.
      const boxH = lastBaseline - top;
      const imageW = Math.min(fullW * 0.76, boxH * aspect);
      plate(doc, theme, spec.image, { x: m, y: top, w: imageW, h: boxH }, { caption: spec.caption });
      drawCopyColumn(
        doc,
        theme,
        { x: m + imageW + 14, y: top + 2, w: fullW - imageW - 14, limit: lastBaseline },
        narrative,
        { showSource: true },
      );
      return;
    }
    const fitsBelow = spec.hero || copyBelow <= lastBaseline - wideCopyTop;

    if (fitsBelow) {
      plate(doc, theme, spec.image, { x: m, y: top, w: fullW, h: imageH }, { caption: spec.caption });
      drawCopyColumn(
        doc,
        theme,
        { x: m, y: wideCopyTop, w: narrativeW, limit: lastBaseline },
        narrative,
        { showSource: true },
      );
      if (!railEmpty) {
        drawCopyColumn(
          doc,
          theme,
          { x: m + columnW + 16, y: wideCopyTop, w: columnW, limit: lastBaseline },
          rail,
          { showSource: false },
        );
      }
      return;
    }

    // Otherwise the picture keeps a column of its own, hung from the top of the page.
    const imageW = fullW * 0.58;
    plate(
      doc,
      theme,
      spec.image,
      { x: m, y: top, w: imageW, h: bottom - top },
      { caption: spec.caption, align: "top" },
    );
    if (spec.partner) {
      const bandY = bottom - 18;
      fill(doc, m, bandY, imageW, 18, theme.color.brand);
      tracked(doc, theme, "Operated by", m + 7, bandY + 7, {
        size: theme.size.micro,
        color: themeMutedOnBrand(),
      });
      typeLine(doc, theme, spec.partner, m + 7, bandY + 13, {
        size: theme.size.h3,
        role: "bold",
        color: theme.color.white,
        maxWidth: imageW - 14,
      });
    }
    drawCopyColumn(
      doc,
      theme,
      { x: m + imageW + 14, y: top + 2, w: fullW - imageW - 14, limit: lastBaseline },
      parts,
      { showSource: true },
    );
    return;
  }

  // No image: the copy is the page. A short section gets one generous column of type
  // and the chapter number set large and pale in the space beside it, so the spread
  // reads as composed rather than half-built. A long one runs in two columns.
  if (measureCopy(doc, theme, parts, fullW * 0.54) < 100) {
    // A short section is a statement, not a page that ran out of words: one paragraph,
    // set large on a tinted field and centred in it, with the source under it.
    const fieldTop = top + 4;
    const fieldH = lastBaseline - fieldTop - 4;
    const padX = 30;
    const padY = 15;
    const innerW = fullW * 0.58;
    const statementSize = theme.size.lead + 2.6;
    const statementLeading = statementSize * 0.3528 * 1.62;
    // The field hugs the text: padding above and below, the paragraph anchored at the top
    // of it and the source at its bottom edge. A panel the height of its own words reads
    // as deliberate; a box twice their height reads as a box someone forgot to fill.
    const blockH =
      measureParagraph(doc, theme, parts.body, innerW, {
        size: statementSize,
        leading: statementLeading,
      }) + (parts.source ? 7 : 0);
    const panelH = blockH + padY * 2;
    const panelTop = fieldTop + Math.max(0, (fieldH - panelH) / 2);
    fill(doc, m, panelTop, fullW, panelH, theme.color.tint);
    drawCopyColumn(
      doc,
      theme,
      { x: m + padX, y: panelTop + padY, w: innerW, limit: panelTop + panelH - 8 },
      parts,
      { showLabel: false, showSource: true, size: statementSize },
    );
    return;
  }
  const columnW = (fullW - 16) / 2;
  drawCopyColumn(
    doc,
    theme,
    { x: m, y: top + 2, w: columnW, limit: lastBaseline },
    { label: parts.label, body: parts.body, secondBody: parts.secondBody, note: parts.note },
    { showSource: false },
  );
  drawCopyColumn(
    doc,
    theme,
    { x: m + columnW + 16, y: top + 2, w: columnW, limit: lastBaseline },
    {
      label: parts.bullets?.length || parts.facts?.length ? "Key facts" : "",
      body: "",
      bullets: parts.bullets,
      facts: parts.facts,
      source: parts.source,
    },
    { showSource: true },
  );
}

function drawStudioStaticSpread(
  doc: jsPDF,
  page: PageFormat,
  slotKey: StaticSlotKey,
  slotNumber: number,
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assets: SpreadAssetSet,
  brandColor: RgbTuple,
  brandMutedText: RgbTuple,
) {
  const theme = offerTheme;
  const projectName = readText(snapshot.project, "name") || "Development";
  const developerName = readText(snapshot.project, "developer_name") || projectName;
  const location = readText(snapshot.project, "location");
  const currency = readText(snapshot.project, "currency") || "USD";
  const devEmail = readText(snapshot.project, "developer_email");
  const devPhone = readText(snapshot.project, "developer_phone");
  const disclaimer = readText(snapshot.project, "disclaimer");
  // The brochure's own paragraphs fill a spread the operator has not written yet.
  const baseDossier = readDossier(snapshot.project);
  const developerCopy = applyDeveloperCopy(
    baseDossier,
    slotKey,
    snapshot.project as unknown as Record<string, unknown>,
  );
  const dossier: typeof baseDossier = developerCopy.dossier as typeof baseDossier;
  const hotline = dossier.hotline || devPhone;
  const website = printableWebsite(dossier.website);
  // No invented hospitality partner: an unnamed brand prints as a description.
  const hotelBrand = dossier.hotel_brand?.trim() || "";
  const source = developerCopy.sources.length
    ? `the developer's brochure, ${developerCopy.sources.join(" | ")}`
    : undefined;

  const slotImg = (path: string | null | undefined): LoadedImage | null =>
    path ? (assets.slotImgs[path] ?? null) : null;
  // The section mark names the part of the proposal the page belongs to, not the page
  // itself: the running head already carries the page's own title.
  const eyebrowFor = (key: StaticSlotKey): string => {
    const slot = PROPOSAL_SLOTS.find((candidate) => candidate.key === key);
    if (!slot) return "";
    // The section mark names the chapter, never a number: the folio in the running foot
    // is the only page number in the document, so no two numbering systems can disagree.
    return CHAPTERS[key] ?? slot.title;
  };
  const base: Pick<SpreadSpec, "eyebrow" | "subtitle" | "source"> = {
    eyebrow: eyebrowFor(slotKey),
    subtitle: subtitleLine(location, projectName),
    source,
  };

  if (slotKey === "cover") {
    drawCoverPage(doc, page, offer, snapshot, assets, theme);
    return;
  }

  if (slotKey === "tagline") {
    // A full-bleed brand field. The tagline is the developer's own line about their own
    // project, so it is the largest thing in the document after the cover's project name.
    fill(doc, 0, 0, page.w, page.h, theme.color.brandDeep);
    const tagline = (dossier.tagline || projectName).trim();
    const sub = (dossier.tagline_subtitle || locationWithoutName(location, projectName)).trim();
    tracked(doc, theme, projectName, page.w / 2, 58, {
      size: 8,
      color: themeMutedOnBrand(),
      charSpace: 1.6,
      align: "center",
      maxWidth: page.w - 80,
    });
    hairline(doc, page.w / 2 - 14, 64, page.w / 2 + 14, 64, themeRuleOnBrand(), 0.4);
    const size = tagline.length > 90 ? 24 : tagline.length > 55 ? 28 : 32;
    useFont(doc, theme, "light", size);
    doc.setTextColor(...theme.color.white);
    const lines = doc.splitTextToSize(tagline, page.w - 90) as string[];
    const lineHeight = size * 0.3528 * 1.15;
    const blockTop = page.h / 2 - 6 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((text, index) => {
      doc.text(text, page.w / 2, blockTop + index * lineHeight, { align: "center" });
    });
    if (sub) {
      typeLine(doc, theme, sub, page.w / 2, blockTop + lines.length * lineHeight + 8, {
        size: theme.size.lead,
        color: themeMutedOnBrand(),
        align: "center",
        maxWidth: page.w - 80,
      });
    }
    return;
  }

  if (slotKey === "apartments_render") {
    // A full-width render: the picture is the page, with its own caption beneath it.
    const img = slotImg(dossier.apartments_render_image_path) ?? assets.masterImg;
    // A caption names the picture above it. With no picture it is a sentence about
    // nothing, and it may name another development's brochure.
    const caption = img ? (dossier.apartments_render_caption ?? "").trim() : "";
    const top = PAGE.contentTop + 4;
    if (img) {
      const boxH = PAGE.contentBottom - top - (caption ? 16 : 0);
      // The render keeps its own proportions, so the mat never shows as a band beside it.
      let boxW = CONTENT_W;
      if (img.width > 0 && img.height > 0) {
        const ratio = img.width / img.height;
        if (ratio * boxH < CONTENT_W) boxW = ratio * boxH;
      }
      plate(
        doc,
        theme,
        img,
        { x: PAGE.margin + (CONTENT_W - boxW) / 2, y: top, w: boxW, h: boxH },
        { matte: null },
      );
      if (caption) {
        paragraph(doc, theme, caption, PAGE.margin, PAGE.contentBottom - 7, CONTENT_W * 0.66, {
          size: theme.size.micro,
          role: "italic",
          color: theme.color.muted,
          leading: 3.6,
          maxLines: 2,
        });
      }
      return;
    }
    drawEditorialSpread(
      doc,
      page,
      {
        ...base,
        title: "Residential Apartments",
        label: "The homes",
        body: caption,
        image: null,
      },
      theme,
    );
    return;
  }

  switch (slotKey) {
    case "overview":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: dossier.overview_title || `Welcome to ${projectName}`,
          hero: true,
          subtitle: `${locationWithoutName(location, projectName)} · A master-planned community by ${developerName}`,
          label: "",
          body: dossier.overview_text || "",
          bullets: readStringArray(dossier.overview_highlights),
          image:
            slotImg(dossier.overview_image_path) ??
            assets.unnumberedMasterImg ??
            assets.masterImg,
        },
        theme,
      );
      return;

    case "location": {
      const landmarks = Array.isArray(dossier.landmarks) ? dossier.landmarks.slice(0, 5) : [];
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Location & Connectivity",
          subtitle: subtitleLine(location, projectName),
          label: "Where it is",
          body: dossier.location_text || "",
          image: slotImg(dossier.location_map_path),
          facts: landmarks.map((landmark) => [landmark.name, landmark.travelTime] as [string, string]),
        },
        theme,
      );
      return;
    }

    case "facilities":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Facilities & Amenities",
          label: "Inside the master plan",
          body: dossier.facilities_intro || "",
          image: slotImg(dossier.facilities_image_path),
        },
        theme,
      );
      return;

    case "access": {
      const routes = readStringArray(dossier.access_roads);
      // The 5-10-15 principle prints as the developer's own diagram on the walkable-city
      // page, so this spread does not restate it as rows of our own.
      const gates = Number(dossier.entry_points_count ?? 0);
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Site Access & Entry Points",
          fullHeight: true,
          label: "Getting in",
          // The brochure counts four routes and never names one, so the page does not
          // repeat a number it cannot back. What it can print is the brochure's own line
          // about how the site connects, with its page cited.
          body: [
            "BADYA is well connected, the focal point between the existing and extensions West of Cairo.",
            (routes.length
              ? routes.join("\n")
              : ((dossier as unknown as Record<string, string | undefined>)["access_routes_note"] ?? "")
            )
              .split(/\n+/)
              .filter((line) => !/^\s*\d+\s*mins?\b/i.test(line))
              .filter((line) => !/accessible from \d+ different routes/i.test(line))
              .join("\n")
              .replace(
                /,\s*following the 5-10-15 principle where you are always:\s*$/i,
                " and follows the 5-10-15 principle.",
              ),
          ]
            .filter(Boolean)
            .join("\n\n"),
          note: dossier.access_disclaimer || "",
          image:
            slotImg(
              (dossier as unknown as Record<string, string | undefined>)["unnumbered_master_plan_path"],
            ) ?? assets.unnumberedMasterImg,
          facts: gates > 0 ? ([["Dedicated gates", String(gates)]] as Array<[string, string]>) : [],
        },
        theme,
      );
      return;
    }

    case "business_dining":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "The Walkable City",
          label: "The city on foot",
          body: dossier.business_park_text || "",
          secondBody: dossier.fb_outlets || "",
          image: slotImg(dossier.business_dining_image_path),
        },
        theme,
      );
      return;

    case "entertainment":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Entertainment District",
          label: "Entertainment",
          body: dossier.entertainment_area_text || "",
          secondBody: dossier.entertainment_outlets || "",
          image: slotImg(dossier.entertainment_image_path),
        },
        theme,
      );
      return;

    case "clubhouse":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Residential Clubhouse",
          label: "For residents",
          body: dossier.clubhouse_text || "",
          image: slotImg(dossier.clubhouse_image_path),
        },
        theme,
      );
      return;

    case "pools_gym": {
      const gymContent = Boolean(
        (typeof dossier.pools_gym_text === "string" &&
          /gym|fitness|training|weights|cardio/i.test(dossier.pools_gym_text)) ||
          readStringArray(dossier.pools_gym_highlights).some((item) =>
            /gym|fitness|training|weights|cardio/i.test(item),
          ),
      );
      const wording = poolsWording({
        hasGymContent: gymContent,
        hasPoolImage: Boolean(dossier.pools_gym_image_path),
      });
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: wording.title,
          subtitle: wording.subtitle,
          label: wording.heading,
          body: dossier.pools_gym_text || "",
          bullets: readStringArray(dossier.pools_gym_highlights),
          image: slotImg(dossier.pools_gym_image_path),
        },
        theme,
      );
      return;
    }

    case "lounges_coworking":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Lounges & Coworking Spaces",
          label: "The workspace",
          body: dossier.lounges_coworking_text || "",
          bullets: readStringArray(
            (dossier as unknown as Record<string, unknown>)["lounges_coworking_highlights"],
          ),
          image: slotImg(dossier.lounges_coworking_image_path),
        },
        theme,
      );
      return;

    case "restaurants_cafes":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Clubhouse Restaurants & Cafés",
          label: "Dining inside the clubhouses",
          body: dossier.restaurants_cafes_text || "",
          image: slotImg(dossier.restaurants_cafes_image_path),
        },
        theme,
      );
      return;

    case "building_render":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Building Architectural Elevation",
          label: "Front elevation",
          body: dossier.building_render_caption || "",
          image: slotImg(dossier.building_render_image_path),
          facts: [
            ["Building", `Building ${snapshot.building.code}`],
            ...(snapshot.unit.finishing ? ([["Finishing", snapshot.unit.finishing]] as Array<[string, string]>) : []),
            ...(snapshot.unit.deliveryPeriod
              ? ([["Delivery", formatDate(snapshot.unit.deliveryPeriod)]] as Array<[string, string]>)
              : []),
          ],
        },
        theme,
      );
      return;

    case "interior_intro":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Interior Architecture",
          label: "Interior design philosophy",
          body: dossier.interior_intro_text || "",
          image: slotImg(dossier.interior_intro_image_path),
        },
        theme,
      );
      return;

    case "interior_features":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: "Interior Features & Materiality",
          label: "Finishes",
          body: dossier.interior_features_text || "",
          bullets: readStringArray(dossier.interior_features),
          image: slotImg(dossier.interior_features_image_path),
        },
        theme,
      );
      return;

    case "branded_apartments":
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title:
            dossier.branded_apartments_title ||
            (hotelBrand ? `${hotelBrand} Branded Apartments` : "Branded Residences"),
          subtitle: hotelBrand
            ? `Serviced residential living managed with ${hotelBrand}`
            : "Serviced residential living",
          label: "Hotel-serviced residence privileges",
          body: dossier.branded_apartments_text || "",
          bullets: readStringArray(dossier.branded_apartments_features),
          image:
            slotImg(dossier.branded_apartments_image_path) ?? slotImg(dossier.hotel_image_path),
          partner: hotelBrand || undefined,
        },
        theme,
      );
      return;

    case "about_developer": {
      // The page a buyer reads second: who is behind the project, before any of it is
      // described. It prints the developer's own record as the brochure states it, with
      // the advisor a client would call, and nothing the brochure does not say.
      drawSpreadTitle(
        doc,
        page,
        developerName,
        "Listed Egyptian developer, established 1997",
        eyebrowFor("about_developer"),
      );
      const m = PAGE.margin;
      const top = PAGE.contentTop + 26;
      const bottom = PAGE.contentBottom;
      const fullW = page.w - m * 2;
      const panelW = fullW * 0.32;
      const panelX = page.w - m - panelW;
      const colW = fullW - panelW - 18;

      fill(doc, panelX, top, panelW, bottom - top, theme.color.brandDeep);
      let py = top + 15;
      tracked(doc, theme, "Your advisor", panelX + 11, py, {
        size: theme.size.eyebrow,
        color: themeMutedOnBrand(),
        charSpace: 0.6,
      });
      py += 9;
      if (offer.agent_name?.trim()) {
        useFont(doc, theme, "light", 16);
        doc.setTextColor(...theme.color.white);
        const nameLines = doc.splitTextToSize(offer.agent_name.trim(), panelW - 22) as string[];
        nameLines.forEach((line, index) => doc.text(line, panelX + 11, py + index * 6.6));
        py += (nameLines.length - 1) * 6.6 + 9;
      }
      const advisorContact = (offer.agent_contact || devPhone || "").trim();
      if (advisorContact) {
        typeLine(doc, theme, advisorContact, panelX + 11, py, {
          size: theme.size.small,
          color: themeMutedOnBrand(),
          maxWidth: panelW - 22,
        });
        py += 7;
      }
      hairline(doc, panelX + 11, py + 4, panelX + panelW - 11, py + 4, themeRuleOnBrand(), 0.3);
      py += 14;
      const reference = offer.id ? `#${offer.id.slice(0, 8).toUpperCase()}` : "";
      const panelRows: Array<[string, string]> = [
        ...(offer.client_name?.trim()
          ? ([["Prepared for", offer.client_name.trim()]] as Array<[string, string]>)
          : []),
        // The client's own contact details, in the panel that already names them.
        ...(offer.client_email?.trim()
          ? ([["Email", offer.client_email.trim()]] as Array<[string, string]>)
          : []),
        ...(offer.client_phone?.trim()
          ? ([["Phone", offer.client_phone.trim()]] as Array<[string, string]>)
          : []),
        ...(reference ? ([["Reference", reference]] as Array<[string, string]>) : []),
        ...(offer.valid_until
          ? ([["Valid until", formatDate(offer.valid_until)]] as Array<[string, string]>)
          : []),
      ];
      for (const [label, value] of panelRows) {
        if (py > bottom - 16) break;
        tracked(doc, theme, label, panelX + 11, py, {
          size: theme.size.micro,
          color: themeMutedOnBrand(),
        });
        typeLine(doc, theme, value, panelX + 11, py + 5, {
          size: theme.size.small,
          role: "bold",
          color: theme.color.white,
          maxWidth: panelW - 22,
        });
        py += 12;
      }

      drawCopyColumn(
        doc,
        theme,
        { x: m, y: top + 2, w: colW, limit: bottom - 12 },
        {
          // The company, not the amenity: the sports club has its own spread on the pools
          // and gym page, so nothing about it is counted twice here.
          label: "The company",
          body: [
            "Palm Hills Developments is a joint stock company established in 1997 and listed on the Egyptian Exchange under the ticker PHDC: admitted to the exchange in 2006 and floated in 2008.",
            "Badya is a revenue-sharing co-development with the New Urban Communities Authority. NUCA contributes the land, 12.6 million sqm in West Cairo, and the external infrastructure; Palm Hills carries the financing, construction, development, internal infrastructure, marketing and sales. NUCA takes a 26% revenue share plus built area in kind, and around 40,000 residential units are planned at an investment cost of about EGP 150bn.",
          ].join("\n\n"),
          note: "Sources: Palm Hills Developments investor relations and 1Q2026 earnings release, 20 May 2026; EGX disclosures; Forbes Middle East, June 2025.",
          facts: [
            ["Land bank, 1Q2026", "46m sqm"],
            ["Backlog", "EGP 263bn"],
            ["FY2025 new sales", "EGP 215bn, up 42%"],
            ["FY2025 revenue", "EGP 36.2bn"],
            ["Units delivered", "About 20,000"],
            ["Forbes Middle East, 2025", "Ranked 20th in Egypt"],
          ],
        },
        { showSource: false },
      );
      return;
    }

    default: {
      // A slot with no content of its own still gets the header and an honest empty state,
      // rather than a blank page the reader has to interpret.
      drawEditorialSpread(
        doc,
        page,
        {
          ...base,
          title: PROPOSAL_SLOTS.find((candidate) => candidate.key === slotKey)?.title ?? "Project",
          label: "Not provided",
          body: "The developer's brochure does not carry copy for this section.",
          image: null,
        },
        theme,
      );
      return;
    }
  }
}

/** "7 December 2026": the document's date, written the way its copy is written. */
function docDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/** "15 Dec 2026": the compact form, for tables. */
function docDateShort(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/** A unit fact as a label above a figure, laid out in a grid. */
function drawFactGrid(
  doc: jsPDF,
  theme: Theme,
  cells: Array<[string, string]>,
  box: { x: number; y: number; w: number; cols: number; rowHeight?: number },
): number {
  const colW = box.w / box.cols;
  const rowHeight = box.rowHeight ?? 15;
  cells.forEach(([label, value], index) => {
    const col = index % box.cols;
    const row = Math.floor(index / box.cols);
    factCell(doc, theme, label, value, box.x + col * colW, box.y + row * rowHeight, {
      width: colW - 6,
      valueSize: theme.size.h3 + 0.4,
    });
  });
  return box.y + Math.ceil(cells.length / box.cols) * rowHeight;
}

/**
 * The unit on the plan: what the buyer is being offered, as figures.
 *
 * Where the developer publishes no numbered site plan - Palm Hills does not - the page
 * says so and points at the unnumbered master plan instead of asserting a document that
 * does not exist.
 */
function drawUnitMasterPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  masterImg: LoadedImage | null,
  brandColor: RgbTuple,
) {
  const theme = offerTheme;
  const m = PAGE.margin;
  const projectName = readText(snapshot.project, "name") || "Property Offer";
  const currency = readText(snapshot.project, "currency") || "USD";
  const rawUnit = snapshot.unit as unknown as Record<string, unknown>;
  const hasNumberedPlan = Boolean(masterImg);

  drawSpreadTitle(
    doc,
    page,
    hasNumberedPlan ? "Your Unit on the Numbered Master Plan" : "Your Unit in the Development",
    `${projectName} · Building ${snapshot.building.code} · Unit ${snapshot.unit.code}`,
    "18 · Per unit",
  );

  const leftW = 122;
  const top = PAGE.contentTop + 26;
  tracked(doc, theme, "Unit", m, top + 6, { size: theme.size.eyebrow, color: theme.color.brand });
  useFont(doc, theme, "light", 26);
  doc.setTextColor(...theme.color.ink);
  doc.text(snapshot.unit.code || "—", m, top + 18);
  hairline(doc, m, top + 24, m + leftW, top + 24, theme.color.ruleStrong, 0.4);

  const cells: Array<[string, string]> = (
    [
      ["Building", `Building ${snapshot.building.code}`],
      ["Floor", snapshot.unit.floor || ""],
      ["Door number", snapshot.unit.unitNumber || ""],
      ["Total area", `${snapshot.unit.area} m²`],
      ["Bedrooms", bedroomsValue(snapshot.unit.bedrooms)],
      ["Bathrooms", rawUnit["bathrooms"] ? String(rawUnit["bathrooms"]) : ""],
      [
        "Terrace",
        rawUnit["terraceArea"] ?? rawUnit["terrace_area"]
          ? `${rawUnit["terraceArea"] ?? rawUnit["terrace_area"]} m²`
          : "",
      ],
      ["Finishing", snapshot.unit.finishing || ""],
      ["Delivery", snapshot.unit.deliveryPeriod ? docDate(snapshot.unit.deliveryPeriod) : ""],
    ] as Array<[string, string]>
  ).filter(([, value]) => String(value ?? "").trim().length > 0);

  drawFactGrid(doc, theme, cells, { x: m, y: top + 36, w: leftW, cols: 3, rowHeight: 16 });

  // The plan, or an honest statement that there is no numbered one to show.
  const planX = m + leftW + 18;
  const planW = page.w - m - planX;
  if (masterImg) {
    const box = { x: planX, y: top, w: planW, h: PAGE.contentBottom - top - 34 };
    plate(doc, theme, masterImg, box, { matte: theme.color.tint });
    if (snapshot.building.master_plan_x !== null && snapshot.building.master_plan_y !== null) {
      const sized = fitInside(masterImg.width, masterImg.height, box.w, box.h);
      const imgX = box.x + (box.w - sized.w) / 2;
      const imgY = box.y + (box.h - sized.h) / 2;
      const pinX = imgX + ((snapshot.building.master_plan_x ?? 0) / 100) * sized.w;
      const pinY = imgY + ((snapshot.building.master_plan_y ?? 0) / 100) * sized.h;
      doc.setFillColor(...theme.color.white);
      doc.circle(pinX, pinY, 5.4, "F");
      doc.setFillColor(...theme.color.brand);
      doc.circle(pinX, pinY, 4.2, "F");
      tracked(doc, theme, snapshot.building.code, pinX, pinY + 1.1, {
        size: 6,
        color: theme.color.white,
        align: "center",
        charSpace: 0.2,
      });
    }
  } else {
    const noteTop = top;
    fill(doc, planX, noteTop, planW, 46, theme.color.tint);
    tracked(doc, theme, "Site plan", planX + 9, noteTop + 12, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
    });
    // The buyer's question is where the unit is, not whether our pin is placed. The
    // note says what is not published yet and where the plan they can look at is;
    // "not pinned" is the tool talking to itself inside a client's document.
    const planPageNumber = printedPageNumbers.get("access");
    paragraph(
      doc,
      theme,
      planPageNumber
        ? `The numbered site plan for this development is not published yet. The development's master plan is on page ${planPageNumber}.`
        : "The numbered site plan for this development is not published yet.",
      planX + 9,
      noteTop + 21,
      planW - 18,
      { size: theme.size.small, color: theme.color.body, leading: 4.4 },
    );
  }

  // The price sits under the panel rather than pinned to the foot of the other column:
  // the two columns then end together and the page reads as one composition, not as a
  // column that lost its content.
  const priceY = masterImg ? PAGE.contentBottom - 26 : top + 46 + 15;
  hairline(doc, planX, priceY, planX + planW, priceY, theme.color.rule, 0.3);
  tracked(doc, theme, "Standard list price", planX, priceY + 7, {
    size: theme.size.eyebrow,
    color: theme.color.muted,
  });
  useFont(doc, theme, "bold", 16);
  doc.setTextColor(...theme.color.ink);
  doc.text(formatCurrency(snapshot.unit.listPrice, currency), planX, priceY + 17);
}

/**
 * A floor-plan page that breaks carries the spread's own number and says it is continued,
 * so it does not read as a page with no spread at all.
 */
/**
 * What the floor-plan plate says when the unit type has no drawing to show.
 *
 * The page stays and the frame stays with it: the sequence is the product, so a
 * missing drawing is answered in words the buyer can act on, not by dropping a page
 * and renumbering the rest.
 */
export const FLOOR_PLAN_ON_REQUEST_CAPTION =
  "Floor plans for this unit type are available on request.";

export function floorPlanCaption(hasDrawing: boolean): string | undefined {
  return hasDrawing ? undefined : FLOOR_PLAN_ON_REQUEST_CAPTION;
}

function floorPlanContinuationLabel(spreadLabel: string | undefined): string | undefined {
  if (!spreadLabel) return undefined;
  const spread = spreadLabel.replace(/\s*\/\s*\d+\s*$/, "");
  return `${spread} · Floor plan, continued`;
}

/**
 * The floor plan: the drawing, the dimensions the developer published, and the unit's
 * own row in the typical specification.
 */
function drawFloorPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  floorImg: LoadedImage | null,
  brandColor: RgbTuple,
  spreadLabel?: string,
): number {
  const theme = offerTheme;
  const m = PAGE.margin;
  const buildingTypeName = readText(snapshot.buildingType, "name") || "Architectural unit layout";
  const top = PAGE.contentTop + 26;
  const bottom = PAGE.contentBottom;
  let continuations = 0;

  const header = (continued: boolean) => {
    drawSpreadTitle(
      doc,
      page,
      continued ? "Floor Plan & Dimensions (continued)" : "Floor Plan & Dimensions",
      continued
        ? `Unit ${snapshot.unit.code} · room dimensions`
        : `${buildingTypeName} · Unit ${snapshot.unit.code} · ${snapshot.unit.area} m²`,
      "19 · Per unit",
    );
  };

  header(false);

  const imageW = (page.w - m * 2) * 0.56;
  const boxH = bottom - top;
  // The plate takes the drawing's own proportions, so the mat never shows as a stray
  // strip down one side of the picture.
  let boxW = imageW;
  if (floorImg && floorImg.width > 0 && floorImg.height > 0) {
    const ratio = floorImg.width / floorImg.height;
    if (ratio * boxH < imageW) boxW = ratio * boxH;
  }
  plate(
    doc,
    theme,
    floorImg,
    { x: m, y: top, w: boxW, h: boxH },
    { caption: floorPlanCaption(Boolean(floorImg)) },
  );

  const rawUnit = snapshot.unit as unknown as Record<string, unknown>;
  const readAny = (source: unknown, ...keys: string[]): unknown => {
    const record = (source ?? {}) as Record<string, unknown>;
    for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
    return undefined;
  };
  const terraceVal =
    readAny(rawUnit, "terraceArea", "terrace_area") ??
    readAny(snapshot.buildingType, "terraceArea", "terrace_area");
  const dressingVal = describeFeature(
    readAny(rawUnit, "dressingRoom", "dressing_room") ??
      readAny(snapshot.buildingType, "dressingRoom", "dressing_room"),
  );
  const bathroomsVal =
    readAny(rawUnit, "bathrooms", "bathroomCount") ??
    readAny(snapshot.buildingType, "bathrooms", "bathroomCount");

  const panelX = m + boxW + 16;
  const panelW = page.w - m - panelX;

  // Three figures across the head of the column.
  const highlights: Array<[string, string]> = [
    ["Terrace", typeof terraceVal === "number" ? `${terraceVal} m²` : describeFeature(terraceVal)],
    ["Dressing room", dressingVal],
    [
      "Bathrooms",
      typeof bathroomsVal === "number" ? String(bathroomsVal) : describeFeature(bathroomsVal),
    ],
  ];
  // The middle figure carries the longest label and value, so it gets the wider cell.
  const statWeights = [0.3, 0.4, 0.3];
  let statX = panelX;
  highlights.forEach(([label, value], index) => {
    const statW = panelW * statWeights[index]!;
    factCell(doc, theme, label, value, statX, top + 6, {
      width: statW - 5,
      valueSize: theme.size.h3,
    });
    statX += statW;
  });
  hairline(doc, panelX, top + 16, panelX + panelW, top + 16, theme.color.ruleStrong, 0.4);

  let y = top + 26;
  const unitRooms = readAny(rawUnit, "roomDimensions", "room_dimensions");
  const typeRooms = readAny(snapshot.buildingType, "roomDimensions", "room_dimensions");
  const rawRooms = (Array.isArray(unitRooms) ? unitRooms : null) ?? (Array.isArray(typeRooms) ? typeRooms : null);
  const rooms = (Array.isArray(rawRooms) ? rawRooms : []) as RoomDimension[];

  const drawRoomRows = () => {
    for (const room of rooms) {
      const label = String(room.room ?? "").trim();
      const value = String(room.dimensions ?? "").trim();
      if (!label && !value) continue;
      if (y + 7 > bottom - 34) break;
      hairline(doc, panelX, y - 4.2, panelX + panelW, y - 4.2, theme.color.rule, 0.2);
      typeLine(doc, theme, label, panelX, y + 1.4, {
        size: theme.size.small,
        color: theme.color.body,
        maxWidth: panelW * 0.42,
      });
      typeLine(doc, theme, value, panelX + panelW, y + 1.4, {
        size: theme.size.small,
        role: "bold",
        color: theme.color.ink,
        align: "right",
        maxWidth: panelW * 0.55,
      });
      y += 6.6;
    }
  };

  if (rooms.length > 0) {
    tracked(doc, theme, "Room dimensions", panelX, y, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
    });
    y += 8;
    drawRoomRows();
    y += 5;
  }

  // The unit's own row first, then the type's typical rows.
  const specs = Array.isArray(snapshot.buildingType?.["specifications"])
    ? (snapshot.buildingType["specifications"] as Array<Record<string, unknown>>)
    : [];
  const rows = specificationRows(specs, {
    floor: snapshot.unit.floor,
    area: snapshot.unit.area,
    bedrooms: snapshot.unit.bedrooms,
  });
  if (rows.length > 0) {
    tracked(doc, theme, "Typical specifications", panelX, y, {
      size: theme.size.eyebrow,
      color: theme.color.brand,
    });
    y += 7;
    const colX = [panelX, panelX + panelW * 0.42, panelX + panelW * 0.74];
    tableHeader(
      doc,
      theme,
      panelX,
      y - 4,
      panelW,
      6,
      [
        { key: "floor", label: "Floor", x: colX[0]!, align: "left" },
        { key: "area", label: "Area", x: colX[1]!, align: "left" },
        { key: "beds", label: "Beds", x: colX[2]!, align: "left" },
      ],
      { fillColor: theme.color.tint, textColor: theme.color.muted },
    );
    y += 2;
    rows.forEach((row, index) => {
      tableRow(
        doc,
        theme,
        panelX,
        y,
        panelW,
        6,
        [
          { text: row[0]!, x: colX[0]!, align: "left", maxWidth: panelW * 0.4 },
          { text: row[1]!, x: colX[1]!, align: "left" },
          { text: row[2]!, x: colX[2]!, align: "left" },
        ],
        { band: index % 2 === 1 },
      );
      y += 6;
    });
  }

  return continuations;
}

/**
 * The payment summary: what the unit costs, and what the chosen schedule adds up to.
 */
function drawPaymentComparisonFallbackSpread(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  brandColor: RgbTuple,
) {
  const theme = offerTheme;
  const m = PAGE.margin;
  const currency = readText(snapshot.project, "currency") || "USD";
  drawSpreadTitle(
    doc,
    page,
    "Standard List Price",
    `Unit ${snapshot.unit.code} · the price, and what the chosen schedule comes to`,
    "21 · Payment summary",
  );

  const top = PAGE.contentTop + 26;
  const colW = (page.w - m * 2 - 18) / 2;
  const leftX = m;
  const rightX = m + colW + 18;

  // Left: the price as the developer splits it.
  tracked(doc, theme, "Price build-up", leftX, top + 6, {
    size: theme.size.eyebrow,
    color: theme.color.brand,
  });
  const split = priceBreakdown(snapshot.unit);
  const garage = snapshot.unit.garagePrice > 0;
  const unit = snapshot.unit as unknown as Record<string, unknown>;
  const clubFee = Number(unit["clubFee"] ?? 0);
  const maintenanceAmount = snapshot.plans[0]?.calculation.maintenanceAmount ?? 0;
  const priceRows: Array<[string, string, boolean]> = split
    ? [
        ["Base price", formatCurrency(split.base, currency), false],
        ["Finishing", formatCurrency(split.finishing, currency), false],
        ["Standard list price", formatCurrency(split.total, currency), true],
      ]
    : [["Standard list price", formatCurrency(snapshot.unit.listPrice, currency), true]];
  if (garage) priceRows.push(["Garage", formatCurrency(snapshot.unit.garagePrice, currency), false]);
  if (clubFee > 0) priceRows.push(["Club membership", formatCurrency(clubFee, currency), false]);
  if (maintenanceAmount > 0) {
    priceRows.push(["Maintenance deposit", formatCurrency(maintenanceAmount, currency), false]);
  }
  let y = top + 14;
  // The rows that make up the list price, then the rows charged on top of it. A rule
  // between the two groups is what stops five amounts in one column reading as one sum.
  const priceGroupRows = split ? 3 : 1;
  const hasSecondGroup = priceRows.length > priceGroupRows;
  for (const [index, [label, value, strong]] of priceRows.entries()) {
    if (index === priceGroupRows && hasSecondGroup) y += 3.4;
    if (strong) hairline(doc, leftX, y - 4.4, leftX + colW, y - 4.4, theme.color.ruleStrong, 0.4);
    typeLine(doc, theme, label, leftX, y + 1.6, {
      size: theme.size.small,
      role: strong ? "bold" : "text",
      color: strong ? theme.color.ink : theme.color.body,
      maxWidth: colW * 0.6,
    });
    typeLine(doc, theme, value, leftX + colW, y + 1.6, {
      size: theme.size.small,
      role: strong ? "bold" : "text",
      color: strong ? theme.color.ink : theme.color.body,
      align: "right",
    });
    y += 8;
    // The row that ends the list-price group closes with one stronger rule instead of its
    // own hairline, so the break is a single line rather than two set close together.
    const closesGroup = hasSecondGroup && index + 1 === priceGroupRows;
    hairline(
      doc,
      leftX,
      y - 3.4,
      leftX + colW,
      y - 3.4,
      closesGroup ? theme.color.ruleStrong : theme.color.rule,
      closesGroup ? 0.3 : 0.2,
    );
  }
  // The two halves of the list price, to scale: base price and finishing.
  if (split && split.total > 0) {
    const barY = y + 7;
    const baseW = Math.max(0, Math.min(colW, colW * (split.base / split.total)));
    fill(doc, leftX, barY, baseW, 3, theme.color.brand);
    fill(doc, leftX + baseW, barY, colW - baseW, 3, theme.color.brandSoft);
    const basePct = Math.round((split.base / split.total) * 100);
    tracked(doc, theme, `Base price ${basePct}%`, leftX, barY + 9, {
      size: theme.size.micro,
      color: theme.color.muted,
      maxWidth: Math.max(12, baseW - 2),
    });
    tracked(doc, theme, `Finishing ${100 - basePct}%`, leftX + colW, barY + 9, {
      size: theme.size.micro,
      color: theme.color.muted,
      align: "right",
      maxWidth: Math.max(12, colW - baseW - 2),
    });
    y = barY + 12;
  }
  const captionEnd = paragraph(
    doc,
    theme,
    extraCostsCaption(),
    leftX,
    y + 5,
    colW,
    { size: theme.size.micro, role: "italic", color: theme.color.muted, leading: 3.6, maxLines: 3 },
  );

  // The operator's own rows: parking, or anything else the developer charges outside
  // the price. A row that repeats a line above is left out, because the computed line
  // owns that number and the page states each one once.
  const extraCosts = splitExtraCosts(normaliseExtraCosts(snapshot.extraCosts), {
    club: clubFee,
    maintenance: maintenanceAmount,
  }).printed;
  let extraY = captionEnd + 8;
  for (const cost of extraCosts) {
    if (extraY > PAGE.contentBottom - 6) {
      throw new Error(
        `Layout overflow: ${extraCosts.length} costs charged outside the price do not fit the summary page. Nothing was saved. Report this offer rather than sending it.`,
      );
    }
    typeLine(doc, theme, cost.label, leftX, extraY, {
      size: theme.size.small,
      color: theme.color.body,
      maxWidth: colW * 0.7,
    });
    typeLine(doc, theme, formatCurrency(cost.amount, currency), leftX + colW, extraY, {
      size: theme.size.small,
      color: theme.color.body,
      align: "right",
    });
    extraY += 8;
    hairline(doc, leftX, extraY - 3.4, leftX + colW, extraY - 3.4, theme.color.rule, 0.2);
  }

  // Right: what the selected schedule asks for.
  const plan = snapshot.plans[0];
  tracked(doc, theme, "Selected schedule", rightX, top + 6, {
    size: theme.size.eyebrow,
    color: theme.color.brand,
  });
  if (plan) {
    let ry = top + 14;
    const rowsToPrint: Array<[string, string]> = [
      ["Plan", plan.plan.name],
      ...(plan.plan.discountPercent > 0
        ? ([[
            "Discount",
            `${plan.plan.discountPercent}%`,
          ]] as Array<[string, string]>)
        : []),
      ["Unit price", formatCurrency(plan.calculation.planPrice, currency)],
      ["Payments", scheduleCounts(plan.calculation.installments)],
      [
        "Down payment",
        `${plan.calculation.installments[0]?.percentage.toFixed(2) ?? "0"}% · ${formatCurrency(
          plan.calculation.installments[0]?.totalAmount ?? 0,
          currency,
        )}`,
      ],
    ];
    for (const [label, value] of rowsToPrint) {
      hairline(doc, rightX, ry - 4.4, rightX + colW, ry - 4.4, theme.color.rule, 0.2);
      tracked(doc, theme, label, rightX, ry + 1.6, {
        size: theme.size.micro,
        color: theme.color.muted,
        maxWidth: colW * 0.4,
      });
      paragraph(doc, theme, value, rightX + colW * 0.46, ry + 1.6, colW * 0.54, {
        size: theme.size.small,
        role: "bold",
        color: theme.color.ink,
        leading: 4.2,
        maxLines: 2,
      });
      ry += value.length > 46 ? 13 : 8;
    }
    const total = plan.calculation.installments.reduce((sum, row) => sum + row.totalAmount, 0);
    hairline(doc, rightX, ry + 1, rightX + colW, ry + 1, theme.color.ruleStrong, 0.4);
    tracked(doc, theme, "Scheduled total", rightX, ry + 8, {
      size: theme.size.eyebrow,
      color: theme.color.muted,
    });
    useFont(doc, theme, "bold", 13);
    doc.setTextColor(...theme.color.ink);
    doc.text(formatCurrency(total, currency), rightX, ry + 18);

    // When the money lands: the first and last payments of the chosen plan.
    const schedule = plan.calculation.installments;
    const firstDate = schedule[0]?.date;
    const lastDate = schedule[schedule.length - 1]?.date;
    if (firstDate && lastDate) {
      const years = Math.round(
        (new Date(lastDate).getTime() - new Date(firstDate).getTime()) / (365.25 * 24 * 3600 * 1000),
      );
      const trioY = ry + 34;
      hairline(doc, rightX, trioY - 8, rightX + colW, trioY - 8, theme.color.rule, 0.2);
      const trio: Array<[string, string]> = [
        ["First payment", docDateShort(firstDate)],
        ["Final payment", docDateShort(lastDate)],
        ["Term", `${years} ${years === 1 ? "year" : "years"}`],
      ];
      const trioW = colW / 3;
      trio.forEach(([label, value], index) => {
        factCell(doc, theme, label, value, rightX + index * trioW, trioY, {
          width: trioW - 4,
          valueSize: theme.size.h3,
        });
      });
    }
  }
}

export function continuationLabel(
  spreadLabel: string | undefined,
  position: number,
  total: number,
  section = "Payment schedule",
): string {
  const spread = spreadLabel ? spreadLabel.replace(/\s*\/\s*\d+\s*$/, "") : "";
  const continuation = `${section}, continued ${position} of ${total}`;
  return spread ? `${spread} · ${continuation}` : continuation;
}

/** "estimated" when the percentage is ours; nothing when the developer stated it. */
function maintenanceMarker(snapshot: OfferSnapshotInput): string {
  const qualifier = maintenanceQualifier(
    ((snapshot.unit as unknown as Record<string, unknown>)["maintenanceSource"] as never) ?? null,
  );
  return qualifier ? ` (${qualifier})` : "";
}

function frequencyNote(plan: PaymentPlan & { termsSource?: string | null }): string {
  const months = plan.monthsBetweenInstallments;
  const word =
    months === 1
      ? "monthly"
      : months === 3
        ? "quarterly"
        : months === 6
          ? "half-yearly"
          : months === 12
            ? "yearly"
            : `every ${months} months`;
  const qualifier = termQualifier((plan.termsSource as never) ?? null);
  return qualifier ? `  ·  ${word} (${qualifier})` : `  ·  ${word}`;
}

/**
 * A payment schedule.
 *
 * The terms are set across the head of the page, and the schedule itself runs in three
 * columns, which is what lets a twelve-year quarterly plan - fifty payments - sit on one
 * page instead of four. A reader can see the whole commitment at once.
 */
function drawPaymentPlanSpread(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  plan: PaymentPlan,
  calculation: PaymentCalculation,
  label: string,
  brandColor: RgbTuple,
  deliveryTint: RgbTuple,
  spreadLabel?: string,
) {
  const theme = offerTheme;
  const m = PAGE.margin;
  const currency = readText(snapshot.project, "currency") || "USD";
  const subtitle =
    label === "A"
      ? "Longer payment schedule"
      : label === "B"
        ? "Shorter payment schedule"
        : "Additional payment schedule";
  drawSpreadTitle(doc, page, `Payment Plan ${label}`, `${plan.name} · ${subtitle}`, `${label === "B" ? 21 : 20} · Per offer`);

  const top = PAGE.contentTop + 26;
  const rows = calculation.installments;
  const down = rows[0];
  const handover = rows.find((row) => row.deliveryMilestone);
  const instalments = rows.filter((row) => !row.deliveryMilestone && row !== down);
  const instalmentAmounts = instalments.map((row) => row.totalAmount);
  const total = rows.reduce((sum, row) => sum + row.totalAmount, 0);

  const terms: Array<[string, string]> = [
    ["Unit price", formatCurrency(calculation.planPrice, currency)],
    [
      "Down payment",
      down ? `${down.percentage.toFixed(2)}% · ${formatCurrency(down.totalAmount, currency)}` : "—",
    ],
    [
      "Instalments",
      instalments.length > 0
        ? instalmentHeadline(instalmentAmounts, (amount) => formatCurrency(amount, currency))
        : "—",
    ],
    ["Handover", handover ? docDateShort(handover.date) : "—"],
    ["Scheduled total", formatCurrency(total, currency)],
  ];
  const termW = (page.w - m * 2) / terms.length;
  terms.forEach(([label_, value], index) => {
    factCell(doc, theme, label_, value, m + index * termW, top + 6, {
      width: termW - 6,
      valueSize: theme.size.h3,
    });
  });
  hairline(doc, m, top + 16, page.w - m, top + 16, theme.color.ruleStrong, 0.4);

  const noteY = top + 22;
  const noteWidth = page.w - m * 2;
  const noteOptions = {
    size: theme.size.micro,
    color: theme.color.muted,
    leading: 3.4,
    maxLines: 3,
  };
  // Which payment falls at handover, in words, so nobody counts the column. The line
  // below follows whatever height the note actually takes instead of assuming one
  // line, so a longer note cannot run into the table underneath it.
  const noteBottom = paragraph(
    doc,
    theme,
    [
      `${plan.discountPercent}% discount`,
      scheduleSummary(calculation.installments) + frequencyNote(plan),
      `Maintenance reserve ${formatCurrency(calculation.maintenanceAmount, currency)} (separate lump sum)${maintenanceMarker(snapshot)}`,
      handoverWords(calculation.installments),
    ]
      .filter(Boolean)
      .join("   ·   "),
    m,
    noteY,
    noteWidth,
    noteOptions,
  );

  // His own words, when he typed any, on their own line and word for word. A plan with
  // no note prints exactly where it printed before.
  const termsNote = (plan.termsNote ?? "").trim();
  const noteEndsAt = termsNote
    ? paragraph(doc, theme, termsNote, m, noteBottom + 3.4, noteWidth, noteOptions)
    : noteBottom;

  // The same table, read left to right and then down. Three columns hold a fifty-payment
  // plan; a longer one gets a fourth or fifth column rather than a continuation page.
  const tableTop = noteEndsAt + 7;
  const tableBottom = PAGE.contentBottom - 7;
  const headerH = 6;
  const rowHeight = 5.2;
  const perBlock = Math.max(1, Math.floor((tableBottom - tableTop - headerH) / rowHeight));
  const columns = Math.min(5, Math.max(3, Math.ceil(rows.length / perBlock)));
  const gutter = columns >= 5 ? 7 : 10;
  const blockW = (page.w - m * 2 - gutter * (columns - 1)) / columns;
  const capacity = perBlock * columns;
  const printed = rows.slice(0, capacity);

  printed.forEach((row, index) => {
    const block = Math.floor(index / perBlock);
    const rowIndex = index % perBlock;
    const x = m + block * (blockW + gutter);
    const y = tableTop + headerH + rowIndex * rowHeight;
    if (rowIndex === 0) {
      tableHeader(
        doc,
        theme,
        x,
        tableTop,
        blockW,
        headerH,
        [
          { key: "n", label: "#", x: x + 2, align: "left" },
          { key: "d", label: "Due", x: x + 11, align: "left", maxWidth: blockW * 0.34 },
          { key: "a", label: "Amount", x: x + blockW - 2, align: "right", maxWidth: blockW * 0.4 },
        ],
        { fillColor: theme.color.brand },
      );
    }
    const special = row === down || row.deliveryMilestone;
    tableRow(
      doc,
      theme,
      x,
      y,
      blockW,
      rowHeight,
      [
        {
          text: row.deliveryMilestone ? "H/O" : row === down ? "DP" : String(index + 1),
          x: x + 2,
          align: "left",
          role: special ? "bold" : "text",
          color: special ? theme.color.brand : theme.color.muted,
        },
        {
          text: docDateShort(row.date),
          x: x + 11,
          align: "left",
          role: special ? "bold" : "text",
          color: special ? theme.color.ink : theme.color.body,
        },
        {
          text: formatCurrency(row.totalAmount, currency),
          x: x + blockW - 2,
          align: "right",
          role: special ? "bold" : "text",
          color: theme.color.ink,
        },
      ],
      { fillColor: special ? deliveryTint : undefined, band: !special && index % 2 === 1 },
    );
    // The down payment and the handover are the two rows a buyer looks for first.
    if (special) fill(doc, x, y, 1, rowHeight, theme.color.brand);
    if (index === capacity - 1 && rows.length > capacity) {
      // Never silently drop payments: say how many are not on the page.
      paragraph(
        doc,
        theme,
        `${rows.length - capacity} later payments are not shown on this page.`,
        m,
        PAGE.contentBottom - 2.5,
        page.w - m * 2,
        { size: theme.size.micro, color: theme.color.muted, leading: 3.2, maxLines: 1 },
      );
    }
  });

  paragraph(
    doc,
    theme,
    printed.length < rows.length
      ? `Showing ${printed.length} of ${rows.length} payments.`
      : "DP down payment on signing · H/O handover milestone, no payment due.",
    m,
    PAGE.contentBottom - 4,
    page.w - m * 2,
    { size: theme.size.micro, color: theme.color.muted, leading: 3.2, maxLines: 1 },
  );
  drawGeneratedFooter(doc, page, currentOfferRef.offer, brandColor, spreadLabel);
}

// Mutable ref so the paginated table helper can stamp footers on overflow
// pages without threading the offer through every call.
const currentOfferRef: { offer: OfferRecord } = { offer: {} as OfferRecord };
/**
 * The workspace profile name, for the footer credit when the offer names no agent.
 * Kept beside the current offer so the running foot can reach it without threading
 * a parameter through every page it draws.
 */
const preparedByRef: { name?: string | undefined } = {};

/**
 * The company's branding for the document being built, and its logo once loaded.
 *
 * Set once per build and read by the cover and the running foot, the same way the
 * preparer's name is. A null branding means the company has set nothing, and then
 * nothing on any page changes.
 */
const companyBrandingRef: {
  branding: CompanyBranding | null;
  logoImg: LoadedImage | null;
} = { branding: null, logoImg: null };

/**
 * How many spreads this document actually prints. The 23 is the sequence's fixed
 * length, so a client copy with pages dropped must not claim to have 23 spreads.
 */
let printedSpreadTotal: number = PROPOSAL_SLOTS.length;

/**
 * True when the client copy dropped spreads, so the sequence's own numbers no longer
 * describe the document. The eyebrow loses its stale number and the footer counts
 * spreads in the order a reader turns them.
 */
let sequenceShrank = false;

/**
 * Where each spread actually landed in this document. A cross-reference to another page
 * is computed from this, never from the sequence index: the client copy drops spreads, so
 * "the master plan is on page 6" was naming a page that does not exist.
 */
const printedPageNumbers = new Map<string, number>();

/**
 * The lowest baseline drawn on each page. The document instruments its own text calls so
 * the guard sees every block, including the ones on spreads nobody has rebuilt yet.
 */
const pageTextBottom = new Map<number, number>();

/**
 * Page furniture - the footer's own labels, the spread badge, the full-bleed strip - sits
 * below the footer line on purpose. Those calls are marked while they draw so the document
 * assertion exempts them by identity. Exempting by position would also hide body copy that
 * had overflowed into the same band, which is the defect the assertion exists to catch.
 */
let chromeTextDepth = 0;
function chromeText<T>(draw: () => T): T {
  chromeTextDepth += 1;
  try {
    return draw();
  } finally {
    chromeTextDepth -= 1;
  }
}

/**
 * A hard ceiling on the pages one offer may produce. A layout bug that keeps opening pages
 * used to run until the browser gave up, which reads as a dead button rather than a failure.
 * This turns that into a named error the operator can report.
 */
const MAX_OFFER_PAGES = 60;

/**
 * Blocks that could not fit even on a fresh page and were placed on it anyway. Placing them
 * keeps the export finite; recording them keeps the overflow visible instead of silent.
 */
let forcedBlocks = 0;

/** Open the next page, or fail loudly once the ceiling is reached. */
function openOfferPage(doc: jsPDF, page: PageFormat): void {
  if (doc.getNumberOfPages() >= MAX_OFFER_PAGES) {
    throw new Error(
      `Layout overflow: the export reached its ${MAX_OFFER_PAGES}-page ceiling. Nothing was saved. Report this offer rather than sending it.`,
    );
  }
  doc.addPage([page.w, page.h], page.w >= page.h ? "landscape" : "portrait");
}

/** The last baseline anything may be drawn on. The footer strip sits below it. */
function contentBottom(page: PageFormat): number {
  return page.h - 22;
}

/**
 * One assertion for the whole document: a block that ends past the footer line fails the
 * render instead of printing over the footer. Every measured block calls it, so this class
 * of defect shows up in a test rather than in a client's PDF.
 */
export function fitsAboveFooter(pageHeight: number, bottom: number): boolean {
  return bottom <= pageHeight - 22 + 0.5;
}

/**
 * The whole-document version of the same rule. Every page's lowest text baseline must clear
 * the footer line, with room for the descenders that hang below a baseline. It runs once,
 * after the last spread, so it covers pages whose layout has not been rebuilt yet.
 */
export function assertTextAboveFooter(
  pageBottoms: Iterable<[number, number]>,
  pageHeight: number,
): void {
  const limit = pageHeight - 22;
  const overflows: string[] = [];
  for (const [pageNumber, bottom] of pageBottoms) {
    const glyphBottom = bottom + 3;
    if (!fitsAboveFooter(pageHeight, glyphBottom)) {
      overflows.push(
        `page ${pageNumber} sets text on a baseline at ${bottom.toFixed(1)}mm (glyph bottom ${glyphBottom.toFixed(1)}mm)`,
      );
    }
  }
  if (overflows.length > 0) {
    // Every page is named, not just the first: fixing one overflow only to meet the next
    // wastes a whole round trip.
    throw new Error(
      `Layout overflow on a ${pageHeight.toFixed(0)}mm page, past the footer line at ${limit.toFixed(1)}mm: ${overflows.join("; ")}.`,
    );
  }
}

function guardWithin(page: PageFormat, bottom: number, label: string): void {
  const limit = contentBottom(page);
  if (bottom > limit + 0.5) {
    throw new Error(
      `Layout overflow: ${label} ends at ${bottom.toFixed(1)}mm, past the footer line at ${limit.toFixed(1)}mm on a ${page.h.toFixed(0)}mm page.`,
    );
  }
}

/**
 * What the running head calls the page it is on.
 *
 * Taken from the slot the page occupies rather than from its position in the file, so a
 * client copy that dropped empty spreads still names each page correctly.
 */
function sectionLabelFor(entry: OfferPagePlanEntry): string {
  if (entry.kind === "brochure" || entry.kind === "studio_spread") {
    const slot = PROPOSAL_SLOTS.find((candidate) => candidate.key === entry.slotKey);
    return slot?.title ?? "";
  }
  switch (entry.kind) {
    case "summary_cover":
      return "Private client proposal";
    case "unit_master_plan":
      return "Per-unit location";
    case "floor_plan":
      return "Floor plan and dimensions";
    case "payment_plan":
      return `Payment plan ${entry.label}`;
    case "payment_plan_comparison":
      return "Payment summary";
    default:
      return "";
  }
}

export async function buildOfferPdfDocument(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
  options: OfferPdfOptions = {},
): Promise<jsPDF> {
  const emptyExportGaps = describeEmptyProposalExport(snapshot);
  if (emptyExportGaps) {
    throw new Error(
      `Cannot export this offer yet: the document would have no project content. ${emptyExportGaps
        .map((gap, index) => `${index + 1}) ${gap.charAt(0).toUpperCase()}${gap.slice(1)}.`)
        .join(" ")} Add what is missing in Projects, then export again.`,
    );
  }

  const loadImage =
    options.imageLoader ??
    ((src: string | undefined, opts: { preserveLossless?: boolean; preserveAlpha?: boolean }) =>
      loadImageAsset(src, opts));

  const brandColor = parseHexColor(readText(snapshot.project, "brand_color")) ?? DEFAULT_BRAND;
  const brandMutedText = mixWithWhite(brandColor, 0.72);
  const deliveryTint = mixWithWhite(brandColor, 0.91);

  const masterPath = readText(snapshot.project, "master_plan_path");
  const unnumberedMasterPath =
    readText(snapshot.project, "unnumbered_master_plan_path") || masterPath;
  const logoPath = readText(snapshot.project, "logo_path");
  // A company that has set nothing carries no branding: the empty object and the
  // missing one mean the same thing here, so a half-filled row cannot half-restyle
  // a document.
  const branding =
    options.branding && !isEmptyBranding(options.branding) ? options.branding : null;
  const projectLogoPath = readText(snapshot.project, "project_logo_path");
  const unitFloorPath = (snapshot.unit as unknown as Record<string, unknown>)["floor_plan_path"];
  const floorPath =
    readText(snapshot.buildingType, "floor_plan_path") ||
    (typeof unitFloorPath === "string" ? unitFloorPath : "");

  const dossier = readDossier(snapshot.project);
  // One rule for what a path is, shared with the signer, so an sb:// slot image is
  // collected, signed and printed exactly like a brochure page.
  const dossierImagePaths = dossierAssetPaths(dossier);

  const brochurePaths = snapshot.includedBrochurePages.map((p) => readText(p, "image_path"));
  const [
    logoImg,
    projectLogoImg,
    masterImg,
    unnumberedMasterImg,
    floorImg,
    slotImgList,
    ...brochureImgs
  ] = await Promise.all([
    loadImage(logoPath ? assetUrls[logoPath] : undefined, {
      preserveLossless: true,
      preserveAlpha: true,
    }),
    loadImage(projectLogoPath ? assetUrls[projectLogoPath] : undefined, {
      preserveLossless: true,
      preserveAlpha: true,
    }),
    loadImage(masterPath ? assetUrls[masterPath] : undefined, {}),
    loadImage(unnumberedMasterPath ? assetUrls[unnumberedMasterPath] : undefined, {}),
    loadImage(floorPath ? assetUrls[floorPath] : undefined, { preserveLossless: true }),
    Promise.all(
      dossierImagePaths.map((p) => loadImage(assetUrls[p] ?? (p.startsWith("/") ? p : undefined), {})),
    ),
    ...brochurePaths.map((path) => loadImage(path ? assetUrls[path] : undefined, {})),
  ]);

  // The company's logo is its own slot: it is printed on the cover's foot, never
  // over the developer's mark in the head band.
  const companyLogoImg = branding?.logoPath
    ? await loadImage(assetUrls[branding.logoPath], {
        preserveLossless: true,
        preserveAlpha: true,
      })
    : null;
  companyBrandingRef.branding = branding;
  companyBrandingRef.logoImg = companyLogoImg;

  const slotImgs: Record<string, LoadedImage | null> = {};
  dossierImagePaths.forEach((p, idx) => {
    slotImgs[p] = slotImgList[idx] ?? null;
  });

  const spreadAssets: SpreadAssetSet = {
    logoImg,
    projectLogoImg,
    masterImg,
    unnumberedMasterImg,
    floorImg,
    slotImgs,
  };

  const fullProposal = Boolean(snapshot.fullProposal);
  const pagePlan = buildOfferPagePlan(snapshot.includedBrochurePages, snapshot.plans, {
    fullProposal,
  });
  const page = resolvePageFormat(brochureImgs);
  const orientation = page.w >= page.h ? "landscape" : "portrait";

  const doc = new jsPDF({ orientation, unit: "mm", format: [page.w, page.h], compress: true });
  // The document's own typeface, embedded. If it cannot be registered the export runs in
  // Helvetica: a worse-looking document, never a broken one.
  const brandColors = resolveBrandingColors(branding, readText(snapshot.project, "brand_color"));
  offerTheme = createTheme(brandColors.brand, brandColors.accent);
  await registerPdfFonts(doc, offerTheme);
  pageChrome.logoImg = logoImg;
  pageChrome.developerName = readText(snapshot.project, "developer_name");
  pageChrome.projectName = readText(snapshot.project, "name");
  pageChrome.section = "";
  currentOfferRef.offer = offer;
  preparedByRef.name = options.preparedBy;

  // Every text call records its baseline, so the footer assertion covers every spread -
  // including the ones whose layout has not been rebuilt yet.
  pageTextBottom.clear();
  forcedBlocks = 0;
  const rawText = doc.text.bind(doc);
  const rawSplit = doc.splitTextToSize.bind(doc);
  // Wrapped copy grows downward from its first baseline, so the recorded bottom is the last
  // line's baseline. Without this a paragraph could start above the line and finish under it.
  const textLineCount = (text: unknown, maxWidth?: number): number => {
    const parts = Array.isArray(text) ? text.map((part) => String(part)) : [String(text)];
    if (maxWidth == null) return parts.length;
    let lines = 0;
    for (const part of parts) {
      const split = rawSplit(part, maxWidth) as string[];
      lines += Math.max(1, split.length);
    }
    return lines;
  };
  doc.text = ((text: unknown, x: number, y: number, options?: unknown) => {
    const maxWidth = (options as { maxWidth?: number } | undefined)?.maxWidth;
    // jsPDF reports its line height in points; the page is drawn in millimetres.
    const lineHeightMm = doc.getLineHeight() / doc.internal.scaleFactor;
    const baseline = y + (textLineCount(text, maxWidth) - 1) * lineHeightMm;
    if (chromeTextDepth === 0) {
      const pageNumber = doc.getNumberOfPages();
      pageTextBottom.set(pageNumber, Math.max(pageTextBottom.get(pageNumber) ?? 0, baseline));
    }
    return (rawText as unknown as (t: unknown, x: number, y: number, o?: unknown) => jsPDF)(
      text,
      x,
      y,
      options,
    );
  }) as typeof doc.text;

  let firstPage = true;
  const openPage = () => {
    if (firstPage) {
      firstPage = false;
    } else {
      openOfferPage(doc, page);
    }
  };

  const mode = options.mode ?? "client";
  drawPlaceholderFrames = mode === "draft";
  const projectRecord = snapshot.project as unknown as Record<string, unknown>;
  let droppedSpreads = 0;

  // What prints is decided once, up front, so the footer's denominator is the number
  // of spreads a reader actually holds - not the sequence's fixed length.
  // A path is not a picture: a spread whose only content is an image that did not load
  // would print as a blank page, so the filter below sees those paths as empty.
  const loadedAssetPaths = new Set(
    Object.entries(slotImgs)
      .filter(([, img]) => Boolean(img))
      .map(([path]) => path),
  );
  // "The picture is missing" and "I could not fetch the picture" are different facts.
  // A stored path with no URL at all is the second: the caller has no way to reach the
  // asset, so the spread is not judged on it. A path that had a URL and still failed is
  // a broken asset in the operator's project, and the spread keeps its frame rather than
  // vanishing from a proposal that is about to be sent.
  const unreachable = (path: string): boolean =>
    !assetUrls[path] && !path.startsWith("data:") && !path.startsWith("/");
  const filterDossier: Record<string, unknown> = { ...(dossier as unknown as Record<string, unknown>) };
  const apartmentsPath = String(filterDossier["apartments_render_image_path"] ?? "");
  for (const [key, value] of Object.entries(filterDossier)) {
    if (key.endsWith("_path") && typeof value === "string" && unreachable(value)) {
      filterDossier[key] = "";
    }
  }
  // A caption captions the picture above it, so with no picture it is not content.
  if (apartmentsPath && unreachable(apartmentsPath)) {
    filterDossier["apartments_render_caption"] = "";
  }
  const printedPlan = pagePlan.filter((entry) => {
    if (mode !== "client") return true;
    if (entry.kind === "studio_spread") {
      return slotHasSourcedContent(entry.slotKey, filterDossier, {
        projectLogoPath: readText(projectRecord, "project_logo_path") || null,
        masterPlanPath:
          readText(projectRecord, "master_plan_path") ||
          readText(projectRecord, "unnumbered_master_plan_path") ||
          null,
        developerCopy: developerCopyApplies(projectRecord),
      });
    }
    // A brochure page that failed to load is not a page: drop it like any unsourced spread.
    if (entry.kind === "brochure") {
      return brochurePageSurvivesClientCopy(mode, Boolean(brochureImgs[entry.pageIndex]));
    }
    return true;
  });
  const omitted = pagePlan.filter((entry) => !printedPlan.includes(entry));
  droppedSpreads = omitted.length;
  // The coverage note is a page of the document, so it is counted in the folio: a reader
  // who holds a file numbered 1 / 16 must be able to turn to page 16.
  printedSpreadTotal = printedPlan.length + (omitted.length > 0 ? 1 : 0);
  sequenceShrank = printedPlan.length !== pagePlan.length;

  printedPageNumbers.clear();
  for (const entry of printedPlan) {
    openPage();
    // Every page carries the same running head, except the cover, which is its own
    // full-page composition.
    const isCover = entry.kind === "studio_spread" && entry.slotKey === "cover";
    if (!isCover) {
      pageChrome.section = sectionLabelFor(entry);
      drawMasthead(doc, page);
    }
    if (entry.kind === "studio_spread") {
      // The unit page points at the master plan on the access spread; only record that
      // page when the spread really carries the plan.
      if (entry.slotKey !== "access" || spreadAssets.unnumberedMasterImg) {
        printedPageNumbers.set(entry.slotKey, doc.getNumberOfPages());
      }
    }
    const spreadLabel = fullProposal
      ? `Spread ${printedPlan.indexOf(entry) + 1} / ${printedSpreadTotal}`
      : undefined;
    switch (entry.kind) {
      case "brochure": {
        // A brochure page is a plate on the page, not the page itself: the developer's
        // spread keeps its own proportions inside A4, on a pale mat, under the running
        // head and above the running foot that tie it to the rest of the document.
        plate(
          doc,
          offerTheme,
          brochureImgs[entry.pageIndex] ?? null,
          {
            x: PAGE.margin,
            y: PAGE.contentTop - 2,
            w: CONTENT_W,
            h: PAGE.contentBottom - PAGE.contentTop - 10,
          },
          {
            matte: offerTheme.color.tint,
            caption: "This brochure page could not be loaded.",
          },
        );
        // A plate is the developer's own page, and it says so the same way on all four.
        paragraph(
          doc,
          offerTheme,
          "The developer's brochure, reproduced here in full.",
          PAGE.margin,
          PAGE.contentBottom - 4,
          CONTENT_W * 0.7,
          {
            size: offerTheme.size.micro,
            role: "italic",
            color: offerTheme.color.muted,
            leading: 3.4,
            maxLines: 1,
          },
        );
        // A plate is a page of the same document, so it carries the same foot: without
        // it the folio skips every brochure page and the reader loses their place.
        drawGeneratedFooter(doc, page, offer, brandColor, spreadLabel);
        break;
      }
      case "studio_spread":
        drawStudioStaticSpread(
          doc,
          page,
          entry.slotKey,
          printedPlan.indexOf(entry) + 1,
          offer,
          snapshot,
          spreadAssets,
          brandColor,
          brandMutedText,
        );
        // The cover is its own composition and the tagline is a full-bleed brand field;
        // every other spread carries the document's running foot, so the reader always
        // knows which page they hold and who prepared it.
        if (entry.slotKey !== "cover") {
          drawGeneratedFooter(doc, page, offer, brandColor, spreadLabel, entry.slotKey === "tagline");
        }
        break;
      case "summary_cover":
        drawCoverPage(doc, page, offer, snapshot, spreadAssets, offerTheme);
        break;
      case "unit_master_plan":
        drawUnitMasterPlanPage(doc, page, snapshot, masterImg, brandColor);
        drawGeneratedFooter(doc, page, offer, brandColor, spreadLabel);
        break;
      case "floor_plan":
        const planContinuations = drawFloorPlanPage(
          doc,
          page,
          snapshot,
          floorImg,
          brandColor,
          spreadLabel,
        );
        drawGeneratedFooter(
          doc,
          page,
          offer,
          brandColor,
          planContinuations > 0 ? floorPlanContinuationLabel(spreadLabel) : spreadLabel,
        );
        break;
      case "payment_plan": {
        const schedule = snapshot.plans[entry.planIndex];
        if (schedule) {
          drawPaymentPlanSpread(
            doc,
            page,
            snapshot,
            schedule.plan,
            schedule.calculation,
            entry.label,
            brandColor,
            deliveryTint,
            spreadLabel,
          );
        }
        break;
      }
      case "payment_plan_comparison":
        drawPaymentComparisonFallbackSpread(doc, page, snapshot, brandColor);
        drawGeneratedFooter(doc, page, offer, brandColor, spreadLabel);
        break;
    }
  }

  // The file says what it does not contain. A reader who counts pages must never have to
  // guess whether a spread was dropped or never existed.
  if (omitted.length > 0) {
    openPage();
    pageChrome.section = "Coverage";
    drawMasthead(doc, page);
    drawCoverageNote(
      doc,
      page,
      offerTheme,
      coverageGaps(pagePlan, printedPlan),
      printedPlan.length,
      pagePlan.length,
    );
    drawGeneratedFooter(
      doc,
      page,
      offer,
      brandColor,
      `Spread ${printedSpreadTotal} / ${printedSpreadTotal}`,
    );
  }

  // One assertion for the whole document: no page may carry text below its footer line.
  // It fails the render, with the page number and the measurements, rather than shipping a
  // page whose copy sits on the footer.
  assertTextAboveFooter(pageTextBottom, page.h);

  // How many spreads came out, so the operator is told rather than left to count.
  (doc as unknown as { droppedSpreads?: number }).droppedSpreads = droppedSpreads;
  (doc as unknown as { forcedBlocks?: number }).forcedBlocks = forcedBlocks;
  return doc;
}

/** Blocks placed on a page they did not fit, so the operator is not told a clean story. */
export function forcedBlockCount(doc: jsPDF): number {
  return (doc as unknown as { forcedBlocks?: number }).forcedBlocks ?? 0;
}

export function droppedSpreadCount(doc: jsPDF): number {
  return (doc as unknown as { droppedSpreads?: number }).droppedSpreads ?? 0;
}

/**
 * The offer PDF as a file, built by the same path as the download.
 *
 * Sending to WhatsApp needs the bytes, not a save dialog, and the two must be
 * the same document: one builder, so what the client opens cannot differ from
 * what the operator downloaded.
 */
export async function buildOfferPdfFile(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
  options: OfferPdfOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const doc = await buildOfferPdfDocument(offer, snapshot, assetUrls, options);
  const unitSlug = snapshot.unit.code.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const clientSlug = offer.client_name.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "Client";
  const filename = `Offer-${unitSlug}-${clientSlug}.pdf`;
  return { blob: doc.output("blob"), filename };
}

export async function downloadOfferPdf(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
  options: OfferPdfOptions = {},
): Promise<string> {
  const { blob, filename } = await buildOfferPdfFile(offer, snapshot, assetUrls, options);
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    URL.revokeObjectURL(url);
  }
  return filename;
}

export async function buildInventoryPdfDocument(
  project: Project,
  units: Unit[],
  buildings: Building[],
  buildingTypes: BuildingType[],
  logoSrc?: string | null,
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const W = 297;
  const H = 210;
  const M = 14;
  const CW = W - M * 2;
  const brandColor = parseHexColor(project.brand_color ?? "") ?? DEFAULT_BRAND;
  const mutedHeader = mixWithWhite(brandColor, 0.72);
  const logoImg = await loadImageAsset(logoSrc ?? undefined, {
    preserveLossless: true,
    preserveAlpha: true,
  });

  doc.setFillColor(...brandColor);
  doc.rect(0, 0, W, 30, "F");

  let textX = M;
  if (logoImg) {
    const sized = fitRect(logoImg.width, logoImg.height, 20, 18);
    const ly = (30 - sized.h) / 2;
    doc.setFillColor(...WHITE);
    doc.roundedRect(M - 1, ly - 1, sized.w + 2, sized.h + 2, 1.5, 1.5, "F");
    doc.addImage(logoImg.dataUrl, logoImg.format, M, ly, sized.w, sized.h);
    textX = M + sized.w + 6;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...mutedHeader);
  doc.text("AVAILABILITY & PRICE SHEET", textX, 11.5);
  doc.setFontSize(15);
  doc.setTextColor(...WHITE);
  doc.text(project.name, textX, 20);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...mutedHeader);
  doc.text(
    [project.developer_name, project.location].filter(Boolean).join("  ·  ") || "Inventory Report",
    textX,
    25.5,
  );
  doc.text(`Issued ${formatDate(new Date().toISOString().slice(0, 10))}`, W - M, 14, {
    align: "right",
  });
  doc.text(`Currency: ${project.currency}`, W - M, 20, { align: "right" });

  // KPI strip
  const availUnits = units.filter((u) => u.status === "available");
  const reservedCount = units.filter((u) => u.status === "reserved").length;
  const soldCount = units.filter((u) => u.status === "sold").length;
  const availTotal = availUnits.reduce((sum, u) => sum + u.list_price, 0);

  let y = 36;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(M, y, CW, 14, 1.5, 1.5, "FD");
  const stats: Array<[string, string]> = [
    ["Listed Units", String(units.length)],
    ["Available", `${availUnits.length} (${formatCurrency(availTotal, project.currency)})`],
    ["Reserved", String(reservedCount)],
    ["Sold", String(soldCount)],
  ];
  const statW = CW / 4;
  stats.forEach(([label, val], idx) => {
    const sx = M + 4 + idx * statW;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label, sx, y + 5.2);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(val, sx, y + 10.5, { maxWidth: statW - 6 });
  });
  y += 19;

  const buildingMap = new Map(buildings.map((b) => [b.id, b]));
  const typeMap = new Map(buildingTypes.map((t) => [t.id, t]));

  const drawTableHeader = (currY: number): number => {
    doc.setFillColor(...brandColor);
    doc.rect(M, currY, CW, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(...WHITE);
    doc.text("Unit", M + 3, currY + 5.3);
    doc.text("Bldg", M + 28, currY + 5.3);
    doc.text("Floor-Plan Type", M + 44, currY + 5.3);
    doc.text("Floor", M + 98, currY + 5.3);
    doc.text("Area", M + 124, currY + 5.3, { align: "right" });
    doc.text("Beds", M + 138, currY + 5.3, { align: "right" });
    doc.text("Finishing", M + 144, currY + 5.3);
    doc.text("Delivery", M + 182, currY + 5.3);
    doc.text("List Price", M + 232, currY + 5.3, { align: "right" });
    doc.text("Garage", M + 258, currY + 5.3, { align: "right" });
    doc.text("Status", M + CW - 3, currY + 5.3, { align: "right" });
    return currY + 8;
  };

  y = drawTableHeader(y);

  for (const unit of units) {
    if (y > H - 22) {
      doc.addPage();
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(`${project.name} · Availability Sheet (continued)`, M, 14);
      y = drawTableHeader(19);
    }
    const bldg = buildingMap.get(unit.building_id);
    const typeId = unit.building_type_id ?? bldg?.building_type_id ?? null;
    const bType = typeId ? typeMap.get(typeId) : undefined;

    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.rect(M, y, CW, 7.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(unit.code, M + 3, y + 4.9, { maxWidth: 23 });
    doc.setFont("helvetica", "normal");
    doc.text(bldg?.code ?? "—", M + 28, y + 4.9, { maxWidth: 14 });
    doc.setTextColor(...MUTED);
    doc.text(bType?.name ?? "Standard", M + 44, y + 4.9, { maxWidth: 52 });
    doc.text(unit.floor || "—", M + 98, y + 4.9, { maxWidth: 14 });
    doc.setTextColor(...INK);
    doc.text(`${unit.area} m²`, M + 124, y + 4.9, { align: "right" });
    // A blank cell where the sheet states no count, never a 0.
    doc.text(bedroomsValue(unit.bedrooms), M + 138, y + 4.9, { align: "right" });
    doc.setTextColor(...MUTED);
    doc.text(unit.finishing || "—", M + 144, y + 4.9, { maxWidth: 35 });
    doc.text(unit.delivery_period || "—", M + 182, y + 4.9, { maxWidth: 24 });
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...INK);
    doc.text(formatCurrency(unit.list_price, project.currency), M + 232, y + 4.9, {
      align: "right",
    });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...MUTED);
    doc.text(
      unit.garage_price > 0 ? formatCurrency(unit.garage_price, project.currency) : "—",
      M + 258,
      y + 4.9,
      { align: "right" },
    );
    const statusColor: RgbTuple =
      unit.status === "available"
        ? [22, 128, 84]
        : unit.status === "reserved"
          ? [180, 110, 16]
          : [185, 50, 50];
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...statusColor);
    doc.text(unit.status.toUpperCase(), M + CW - 3, y + 4.9, { align: "right" });
    y += 7.2;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.line(M, H - 12, W - M, H - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(
      `${project.developer_name || project.name}  ·  ${[project.developer_email, project.developer_phone].filter(Boolean).join(" · ") || "Official Availability Sheet"}`,
      M,
      H - 7,
    );
    doc.text(`Page ${p} of ${totalPages}`, W - M, H - 7, { align: "right" });
  }
  return doc;
}

export async function downloadInventoryPdf(
  project: Project,
  units: Unit[],
  buildings: Building[],
  buildingTypes: BuildingType[],
  logoSrc?: string | null,
): Promise<string> {
  const doc = await buildInventoryPdfDocument(project, units, buildings, buildingTypes, logoSrc);
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "inventory";
  const filename = `${slug}-availability-sheet.pdf`;
  doc.save(filename);
  return filename;
}

export async function buildPaymentPlansPdfDocument(
  project: Project,
  plans: PlanRecord[],
  sampleUnit: Unit | null,
  logoSrc?: string | null,
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const brandColor = parseHexColor(project.brand_color ?? "") ?? DEFAULT_BRAND;
  const mutedHeader = mixWithWhite(brandColor, 0.72);
  const logoImg = await loadImageAsset(logoSrc ?? undefined, {
    preserveLossless: true,
    preserveAlpha: true,
  });

  doc.setFillColor(...brandColor);
  doc.rect(0, 0, PAGE_W, 34, "F");

  let textX = MARGIN;
  if (logoImg) {
    const sized = fitRect(logoImg.width, logoImg.height, 22, 20);
    const ly = (34 - sized.h) / 2;
    doc.setFillColor(...WHITE);
    doc.roundedRect(MARGIN - 1, ly - 1, sized.w + 2, sized.h + 2, 1.5, 1.5, "F");
    doc.addImage(logoImg.dataUrl, logoImg.format, MARGIN, ly, sized.w, sized.h);
    textX = MARGIN + sized.w + 6;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...mutedHeader);
  doc.text("PAYMENT PLANS & SCHEDULE GUIDE", textX, 13);
  doc.setFontSize(15);
  doc.setTextColor(...WHITE);
  doc.text(project.name, textX, 22);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...mutedHeader);
  doc.text(
    sampleUnit
      ? `Illustrative calculation on Unit ${sampleUnit.code} (${formatCurrency(sampleUnit.list_price, project.currency)})`
      : `Currency: ${project.currency}`,
    textX,
    28,
  );

  let y = 44;
  const offerUnit: OfferUnit | null = sampleUnit
    ? {
        id: sampleUnit.id,
        code: sampleUnit.code,
        floor: sampleUnit.floor,
        unitNumber: sampleUnit.unit_number,
        area: sampleUnit.area,
        bedrooms: sampleUnit.bedrooms,
        finishing: sampleUnit.finishing,
        deliveryPeriod: sampleUnit.delivery_period,
        status: sampleUnit.status,
        listPrice: sampleUnit.list_price,
        garagePrice: sampleUnit.garage_price,
        priceValidUntil: sampleUnit.price_valid_until,
        maintenancePercent: sampleUnit.maintenance_percent,
        maintenanceBase: sampleUnit.maintenance_base,
      }
    : null;

  for (const plan of plans) {
    if (y > PAGE_H - 64) {
      doc.addPage();
      drawHeaderBand(doc, `${project.name} · Payment Plans`, "Continued");
      y = 42;
    }

    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(MARGIN, y, CONTENT_W, 13, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(plan.name, MARGIN + 4, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...MUTED);
    doc.text(
      `${plan.discount_percent}% discount  ·  Every ${plan.months_between_installments} month(s)  ·  Starts ${formatDate(plan.start_date)}`,
      MARGIN + 4,
      y + 10.5,
    );
    y += 15;

    const schedule = offerUnit
      ? buildPaymentSchedule(offerUnit, {
          name: plan.name,
          discountPercent: plan.discount_percent,
          startDate: plan.start_date,
          monthsBetweenInstallments: plan.months_between_installments,
          scheduleRows: plan.schedule_rows,
          garageInstallments: plan.garage_installments,
          validityStart: plan.validity_start,
          validityEnd: plan.validity_end,
        })
      : null;

    if (schedule) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);
      doc.text(
        `Sample Unit ${sampleUnit!.code}: Plan Price ${formatCurrency(schedule.planPrice, project.currency)}  ·  Maintenance ${formatCurrency(schedule.maintenanceAmount, project.currency)}  ·  ${schedule.installments.length} installments`,
        MARGIN,
        y,
      );
      y += 4;

      doc.setFillColor(...brandColor);
      doc.rect(MARGIN, y, CONTENT_W, 7, "F");
      doc.setFontSize(7.8);
      doc.setTextColor(...WHITE);
      doc.text("#", MARGIN + 3, y + 4.8);
      doc.text("Installment", MARGIN + 12, y + 4.8);
      doc.text("Due Date", MARGIN + 82, y + 4.8);
      doc.text("Share", MARGIN + 114, y + 4.8, { align: "right" });
      doc.text("Total", MARGIN + CONTENT_W - 3, y + 4.8, { align: "right" });
      y += 7;

      for (const inst of schedule.installments) {
        if (y > PAGE_H - 25) {
          doc.addPage();
          drawHeaderBand(doc, `Payment Plans · ${plan.name}`, "Continued");
          y = 42;
        }
        doc.setFillColor(...WHITE);
        doc.setDrawColor(...BORDER);
        doc.rect(MARGIN, y, CONTENT_W, 6.5, "FD");
        doc.setFont("helvetica", inst.deliveryMilestone ? "bold" : "normal");
        doc.setFontSize(8);
        doc.setTextColor(...INK);
        doc.text(String(inst.number), MARGIN + 3, y + 4.4);
        doc.text(
          inst.deliveryMilestone ? `${inst.label} (Delivery)` : inst.label,
          MARGIN + 12,
          y + 4.4,
          { maxWidth: 66 },
        );
        doc.setTextColor(...MUTED);
        doc.text(formatDate(inst.date), MARGIN + 82, y + 4.4);
        doc.setTextColor(...INK);
        doc.text(`${inst.percentage.toFixed(2)}%`, MARGIN + 114, y + 4.4, { align: "right" });
        doc.text(formatCurrency(inst.totalAmount, project.currency), MARGIN + CONTENT_W - 3, y + 4.4, {
          align: "right",
        });
        y += 6.5;
      }
      y += 8;
    } else {
      for (const row of plan.schedule_rows) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(...INK);
        doc.text(
          `• ${row.label}: ${row.remainder ? "Remainder" : `${row.percentage ?? 0}%`} over ${row.installments} installment(s)${row.deliveryMilestone ? " [Delivery]" : ""}`,
          MARGIN + 3,
          y,
        );
        y += 5;
      }
      y += 6;
    }
  }

  stampRunningHeadersAndFooters(
    doc,
    project.name,
    sampleUnit?.code ?? "All Plans",
    project.developer_name || "Sales Team",
    new Date().toISOString().slice(0, 10),
  );
  return doc;
}

export async function downloadPaymentPlansPdf(
  project: Project,
  plans: PlanRecord[],
  sampleUnit: Unit | null,
  logoSrc?: string | null,
): Promise<string> {
  const doc = await buildPaymentPlansPdfDocument(project, plans, sampleUnit, logoSrc);
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "plans";
  const filename = `${slug}-payment-plans.pdf`;
  doc.save(filename);
  return filename;
}
