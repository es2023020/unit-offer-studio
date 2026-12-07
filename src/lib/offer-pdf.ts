import { advisorLine, salesDeskLine, trackRecordItems } from "@/lib/offer-copy";
import { extraCostsCaption, normaliseExtraCosts } from "@/lib/offer-extra-costs";
import { priceBreakdown } from "@/lib/price-breakdown";
import { poolsWording, renderDisclaimer } from "@/lib/render-labels";
import { brochurePageSurvivesClientCopy, slotHasSourcedContent } from "@/lib/proposal-sourced";
import { maintenanceQualifier, termQualifier, termsNote } from "@/lib/term-provenance";
import { printableDossier } from "@/lib/dossier-sources";
import { dossierAssetPaths } from "@/lib/asset-paths";
import { applyDeveloperCopy, DEVELOPER_PARAGRAPHS, developerAmenityLine } from "@/lib/developer-copy";
import { stripInventedCopy } from "@/lib/offer-legacy-copy";
import { renderRowLabel, scheduleCounts, scheduleSummary } from "@/lib/schedule-labels";
import { describeFeature, specificationRows } from "@/lib/offer-specs";
import { jsPDF } from "jspdf";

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
import { buildOfferPagePlan, type StaticSlotKey } from "@/lib/proposal-sequence";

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
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = PAGE_H - 11;

const DEFAULT_BRAND: RgbTuple = [26, 60, 52];
const INK: RgbTuple = [24, 32, 29];
const MUTED: RgbTuple = [96, 110, 105];
const BORDER: RgbTuple = [218, 224, 220];
const SURFACE: RgbTuple = [245, 247, 244];
const WHITE: RgbTuple = [255, 255, 255];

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
 * The final document matches the brochure's own page size and orientation so
 * imported spreads and generated pages sit side by side without letterboxing
 * surprises. With no brochure pages we default to a landscape A4 spread.
 */
function resolvePageFormat(brochureImages: Array<LoadedImage | null>): PageFormat {
  const first = brochureImages.find((img): img is LoadedImage => Boolean(img));
  if (!first) return { w: LONG_SIDE_MM, h: 210 };
  const ratio = first.height / first.width;
  if (first.width >= first.height) {
    return { w: LONG_SIDE_MM, h: Math.round(LONG_SIDE_MM * ratio * 10) / 10 };
  }
  return { w: Math.round((LONG_SIDE_MM / ratio) * 10) / 10, h: LONG_SIDE_MM };
}

function drawFullBleedImage(doc: jsPDF, img: LoadedImage, page: PageFormat) {
  doc.setFillColor(...WHITE);
  doc.rect(0, 0, page.w, page.h, "F");
  const sized = fitRect(img.width, img.height, page.w, page.h);
  const x = (page.w - sized.w) / 2;
  const y = (page.h - sized.h) / 2;
  doc.addImage(img.dataUrl, img.format, x, y, sized.w, sized.h);
}

function drawSpreadSpine(doc: jsPDF, page: PageFormat) {
  const midX = page.w / 2;
  doc.setDrawColor(232, 236, 233);
  doc.setLineWidth(0.2);
  doc.line(midX, 8, midX, page.h - 14);
}

function drawGeneratedFooter(
  doc: jsPDF,
  page: PageFormat,
  offer: OfferRecord,
  brandColor: RgbTuple,
  spreadLabel?: string,
) {
  const parts = [
    `Prepared exclusively for ${offer.client_name}`,
    `Ref #${offer.id.slice(0, 8).toUpperCase()}`,
    `Issued ${formatDate(offer.offer_date)}`,
    `Valid until ${formatDate(offer.valid_until)}`,
  ];
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(14, page.h - 12, page.w - 14, page.h - 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  chromeText(() => {
    doc.text(parts.join("   ·   "), page.w / 2, page.h - 7.5, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...brandColor);
    doc.text("UNIT OFFER", 14, page.h - 7.5);
    if (spreadLabel) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(spreadLabel, page.w - 14, page.h - 7.5, { align: "right" });
    }
  });
}

function drawSpreadTitle(
  doc: jsPDF,
  page: PageFormat,
  title: string,
  subtitle: string,
  eyebrow?: string,
) {
  if (eyebrow) {
    const label = sequenceShrank ? eyebrow.replace(/^\s*\d+\s*·\s*/, "") : eyebrow;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), 14, 10.5);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(title, 14, eyebrow ? 17 : 16);
  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text(subtitle, 14, eyebrow ? 22.5 : 22);
  }
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.line(14, 26, page.w - 14, 26);
}

// One disclaimer line per page, however many renders the page carries.
const disclaimedPages = new WeakMap<jsPDF, Set<number>>();

function drawRenderDisclaimerOnce(doc: jsPDF) {
  const pageNumber = doc.getCurrentPageInfo().pageNumber;
  let seen = disclaimedPages.get(doc);
  if (!seen) {
    seen = new Set<number>();
    disclaimedPages.set(doc, seen);
  }
  if (seen.has(pageNumber)) return;
  seen.add(pageNumber);
  const height = doc.internal.pageSize.getHeight();
  const width = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  chromeText(() => doc.text(renderDisclaimer(), width - 14, height - 15, { align: "right" }));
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
 * Explains why a full 23-spread proposal export would come out with nothing in
 * it, or returns null when the document has real content. A tagged brochure
 * image or any filled-in 23-page content (the dossier the studio spreads print,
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
    `no spread images are uploaded for ${projectName} (open Projects → 23-page proposal dossier studio, then "Edit 23-page content")`,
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

function drawSummaryCoverPage(
  doc: jsPDF,
  page: PageFormat,
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  logoImg: LoadedImage | null,
  brandColor: RgbTuple,
  brandMutedText: RgbTuple,
) {
  const projectName = readText(snapshot.project, "name") || "Property Offer";
  const developerName = readText(snapshot.project, "developer_name") || projectName;
  const location = readText(snapshot.project, "location");
  const currency = readText(snapshot.project, "currency") || "USD";

  doc.setFillColor(...brandColor);
  doc.rect(0, 0, page.w, 34, "F");

  let headerTextX = 14;
  if (logoImg) {
    const sizedLogo = fitRect(logoImg.width, logoImg.height, 24, 20);
    const logoBoxY = (34 - sizedLogo.h) / 2;
    doc.setFillColor(...WHITE);
    doc.roundedRect(13, logoBoxY - 1, sizedLogo.w + 2, sizedLogo.h + 2, 1.5, 1.5, "F");
    doc.addImage(logoImg.dataUrl, logoImg.format, 14, logoBoxY, sizedLogo.w, sizedLogo.h);
    headerTextX = 14 + sizedLogo.w + 7;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandMutedText);
  doc.text("OFFICIAL UNIT PROPOSAL", headerTextX, 13);
  doc.setFontSize(15);
  doc.setTextColor(...WHITE);
  doc.text(developerName, headerTextX, 22, { maxWidth: 120 });
  if (location) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...brandMutedText);
    doc.text(location, headerTextX, 28.5, { maxWidth: 120 });
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...brandMutedText);
  doc.text(`Ref #${offer.id.slice(0, 8).toUpperCase()}`, page.w - 14, 13, { align: "right" });
  doc.text(`Issued ${formatDate(offer.offer_date)}`, page.w - 14, 20, { align: "right" });
  doc.text(`Valid until ${formatDate(offer.valid_until)}`, page.w - 14, 27, { align: "right" });

  const centerY = page.h * 0.38;
  doc.setFont("times", "bold");
  doc.setFontSize(34);
  doc.setTextColor(...INK);
  doc.text(projectName, 14, centerY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(13);
  doc.setTextColor(...MUTED);
  doc.text(`Prepared exclusively for ${offer.client_name}`, 14, centerY + 10);

  const boxY = page.h - 66;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(14, boxY, page.w - 28, 36, 2, 2, "FD");
  drawSpecCells(
    doc,
    [
      ["Unit Code", snapshot.unit.code],
      ["Floor / Door", `${snapshot.unit.floor || "—"} / ${snapshot.unit.unitNumber || "—"}`],
      ["Area / Layout", `${snapshot.unit.area} m² · ${snapshot.unit.bedrooms} bd`],
      ["Finishing", snapshot.unit.finishing || "—"],
      ["Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
      ["Standard Price", formatCurrency(snapshot.unit.listPrice, currency)],
    ],
    19,
    boxY + 9,
    page.w - 38,
    3,
  );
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
  const website = dossier.website;
  // No invented hospitality partner: an unnamed brand prints as a description.
  const hotelBrand = dossier.hotel_brand?.trim() || "";

  const midX = page.w / 2;
  const leftX = 14;
  const leftW = midX - 22;
  const rightX = midX + 8;
  const rightW = page.w - 14 - rightX;
  const spreadBadge = `Spread ${slotNumber} / ${printedSpreadTotal}`;

  const slotImg = (path: string | null | undefined): LoadedImage | null =>
    path ? (assets.slotImgs[path] ?? null) : null;

  if (slotKey === "cover") {
    // Left half: Developer logo, hotline, website + client dossier block
    doc.setFillColor(...SURFACE);
    doc.rect(0, 0, midX, page.h, "F");
    // Right half: Brand color panel with project logo & title
    doc.setFillColor(...brandColor);
    doc.rect(midX, 0, midX, page.h, "F");

    let devY = 24;
    if (assets.logoImg) {
      const sized = fitRect(assets.logoImg.width, assets.logoImg.height, 44, 24);
      doc.setFillColor(...WHITE);
      doc.roundedRect(leftX, devY, sized.w + 4, sized.h + 4, 2, 2, "F");
      doc.addImage(assets.logoImg.dataUrl, assets.logoImg.format, leftX + 2, devY + 2, sized.w, sized.h);
      devY += sized.h + 12;
    } else {
      doc.setFillColor(...brandColor);
      doc.roundedRect(leftX, devY, 16, 16, 2, 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(...WHITE);
      doc.text(brandInitials(developerName), leftX + 8, devY + 10.5, {
        align: "center",
      });
      devY += 24;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...brandColor);
    doc.text("DEVELOPER", leftX, devY);
    doc.setFont("times", "bold");
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    doc.text(developerName, leftX, devY + 7, { maxWidth: leftW });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    if (hotline) doc.text(`Hotline: ${hotline}`, leftX, devY + 20);
    if (website) doc.text(`Website: ${website}`, leftX, devY + 26);
    if (devEmail) doc.text(`Email: ${devEmail}`, leftX, devY + 32);

    // Client summary box at bottom of left half
    const cBoxY = page.h - 68;
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(leftX, cBoxY, leftW, 50, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...brandColor);
    doc.text("PRIVATE CLIENT PROPOSAL", leftX + 5, cBoxY + 8);
    doc.setFont("times", "bold");
    doc.setFontSize(15);
    doc.setTextColor(...INK);
    doc.text(offer.client_name, leftX + 5, cBoxY + 16, { maxWidth: leftW - 10 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(`Unit ${snapshot.unit.code} · Building ${snapshot.building.code}`, leftX + 5, cBoxY + 24);
    doc.text(
      `List Price ${formatCurrency(snapshot.unit.listPrice, currency)} · ${snapshot.unit.area} m²`,
      leftX + 5,
      cBoxY + 30,
    );
    doc.text(
      `Ref #${offer.id.slice(0, 8).toUpperCase()} · Valid until ${formatDate(offer.valid_until)}`,
      leftX + 5,
      cBoxY + 41,
    );

    // Right half: Project logo + Project title
    const pLogo = assets.projectLogoImg ?? assets.logoImg;
    let rightY = 36;
    if (pLogo) {
      const sized = fitRect(pLogo.width, pLogo.height, 48, 28);
      doc.setFillColor(...WHITE);
      doc.roundedRect(rightX, rightY, sized.w + 6, sized.h + 6, 2, 2, "F");
      doc.addImage(pLogo.dataUrl, pLogo.format, rightX + 3, rightY + 3, sized.w, sized.h);
      rightY += sized.h + 18;
    } else {
      doc.setDrawColor(...brandMutedText);
      doc.roundedRect(rightX, rightY, 22, 22, 2, 2, "D");
      doc.setFont("times", "bold");
      doc.setFontSize(14);
      doc.setTextColor(...WHITE);
      doc.text(brandInitials(projectName), rightX + 11, rightY + 14, {
        align: "center",
      });
      rightY += 34;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...brandMutedText);
    doc.text("OFFICIAL RESIDENCE DOSSIER", rightX, rightY);
    doc.setFont("times", "bold");
    doc.setFontSize(30);
    doc.setTextColor(...WHITE);
    const titleLines = doc.splitTextToSize(projectName, rightW) as string[];
    doc.text(titleLines, rightX, rightY + 12);
    const afterTitleY = rightY + 12 + titleLines.length * 11;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(...brandMutedText);
    doc.text(location, rightX, afterTitleY + 2, { maxWidth: rightW });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...brandMutedText);
    chromeText(() => doc.text(spreadBadge, page.w - 14, page.h - 10, { align: "right" }));
    return;
  }

  if (slotKey === "tagline") {
    doc.setFillColor(...brandColor);
    doc.rect(0, 0, page.w, page.h, "F");
    doc.setDrawColor(...brandMutedText);
    doc.setLineWidth(0.3);
    doc.rect(12, 12, page.w - 24, page.h - 24);
    const tagline = dossier.tagline || projectName;
    const sub = dossier.tagline_subtitle || `${projectName} · ${location}`;
    doc.setFont("times", "bold");
    doc.setFontSize(28);
    doc.setTextColor(...WHITE);
    const lines = doc.splitTextToSize(tagline, page.w - 64) as string[];
    const startY = page.h / 2 - (lines.length * 11) / 2;
    doc.text(lines, page.w / 2, startY, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...brandMutedText);
    doc.text(sub, page.w / 2, startY + lines.length * 11 + 8, { align: "center" });
    doc.setFontSize(7.5);
    chromeText(() => doc.text(spreadBadge, page.w - 18, page.h - 16, { align: "right" }));
    return;
  }

  if (slotKey === "apartments_render") {
    const img = slotImg(dossier.apartments_render_image_path) ?? assets.masterImg;
    if (img) {
      drawFullBleedImage(doc, img, page);
    } else {
      drawImageOrArchitecturalFrame(
        doc,
        null,
        14,
        14,
        page.w - 28,
        page.h - 46,
        brandColor,
        `${projectName} · Residential Apartments Full-Width Render`,
      );
    }
    // A full-bleed page carries its own strip: a footer printed over a photograph
    // cannot be read, so this page states the same facts on the strip instead.
    doc.setFillColor(...brandColor);
    doc.rect(14, page.h - 40, page.w - 28, 24, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...brandMutedText);
    chromeText(() => {
      doc.text("14 · THE HOMES — RESIDENTIAL APARTMENTS", 20, page.h - 32);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...WHITE);
      if (dossier.apartments_render_caption?.trim()) {
        doc.text(dossier.apartments_render_caption, 20, page.h - 25, { maxWidth: page.w - 40 });
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...brandMutedText);
      doc.text(
        [
          `Prepared exclusively for ${offer.client_name}`,
          `Ref #${offer.id.slice(0, 8).toUpperCase()}`,
          `Issued ${formatDate(offer.offer_date)}`,
          `Valid until ${formatDate(offer.valid_until)}`,
          spreadBadge,
        ].join("   ·   "),
        20,
        page.h - 20,
        { maxWidth: page.w - 40 },
      );
    });
    return;
  }

  // Standard editorial two-page spread frame
  doc.setFillColor(...WHITE);
  doc.rect(0, 0, page.w, page.h, "F");
  drawSpreadSpine(doc, page);

  const frameY = 32;
  const frameH = page.h - 50;

  switch (slotKey) {
    case "overview": {
      drawSpreadTitle(
        doc,
        page,
        dossier.overview_title || `Welcome to ${projectName}`,
        `${location} · Master-planned community by ${developerName}`,
        "03 · The Project",
      );
      const overviewImg =
        slotImg(dossier.overview_image_path) ?? assets.unnumberedMasterImg ?? assets.masterImg;
      drawImageOrArchitecturalFrame(
        doc,
        overviewImg,
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        `${projectName} · Architectural Illustration`,
      );
      // With no render to show, the copy is the page: it takes the full width instead of
      // sitting in half a spread next to white space.
      const overviewCol = copyColumn(page, Boolean(overviewImg));
      const textOnly = !overviewImg;
      const copyX = overviewCol.x;
      const copyW = overviewCol.w;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(textOnly ? TEXT_PAGE.label : 9);
      doc.setTextColor(...brandColor);
      doc.text("PROJECT OVERVIEW", copyX, frameY + (textOnly ? TEXT_PAGE.labelGap : 6));
      doc.setFont("helvetica", "normal");
      doc.setFontSize(textOnly ? TEXT_PAGE.body : 9.5);
      doc.setTextColor(...INK);
      const ovLines = doc.splitTextToSize(dossier.overview_text || "", copyW) as string[];
      doc.text(ovLines, copyX, frameY + (textOnly ? TEXT_PAGE.headingGap : 14), {
        lineHeightFactor: textOnly ? 1.5 : 1.15,
      });
      const listY =
        frameY +
        (textOnly
          ? TEXT_PAGE.headingGap + ovLines.length * TEXT_PAGE.leading + 6
          : 18 + ovLines.length * 4.8);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      // A heading with nothing under it is worse than no heading.
      const highlights = readStringArray(dossier.overview_highlights);
      if (highlights.length > 0) {
        doc.text("KEY HIGHLIGHTS", copyX, listY);
        drawBulletList(doc, highlights, copyX, listY + 7, copyW, brandColor);
      }
      break;
    }

    case "location": {
      drawSpreadTitle(
        doc,
        page,
        "Location & Connectivity",
        `${projectName} · ${location}`,
        "04 · Where It Is",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.location_map_path),
        leftX,
        frameY,
        leftW,
        frameH * 0.56,
        brandColor,
        `${location} · Strategic Connectivity Map`,
      );
      // Travel times cards below map on left half
      const lmY = frameY + frameH * 0.56 + 6;
      const landmarks = Array.isArray(dossier.landmarks) ? dossier.landmarks.slice(0, 4) : [];
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("TRAVEL TIMES TO KEY LANDMARKS", leftX, lmY);
      landmarks.forEach((lm, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cardW = (leftW - 4) / 2;
        const cx = leftX + col * (cardW + 4);
        const cy = lmY + 4 + row * 22;
        doc.setFillColor(...SURFACE);
        doc.setDrawColor(...BORDER);
        doc.roundedRect(cx, cy, cardW, 19, 1.5, 1.5, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.setTextColor(...brandColor);
        doc.text(lm.travelTime, cx + 4, cy + 7.5);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(...INK);
        doc.text(lm.name, cx + 4, cy + 13.5, { maxWidth: cardW - 8 });
      });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...brandColor);
      doc.text("DISTRICT PROFILE", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      const locLines = doc.splitTextToSize(dossier.location_text || "", rightW) as string[];
      doc.text(locLines, rightX, frameY + 14);
      break;
    }

    case "facilities": {
      drawSpreadTitle(
        doc,
        page,
        "Facilities & Amenities",
        "What surrounds you inside the master plan",
        "05 · Section Opener",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.facilities_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Community Facilities & Lifestyle Render",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...brandColor);
      doc.text("INTEGRATED LIFESTYLE", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.8);
      doc.setTextColor(...INK);
      const facLines = doc.splitTextToSize(dossier.facilities_intro || "", rightW) as string[];
      doc.text(facLines, rightX, frameY + 14);
      // No invented list of what the development contains: the page prints the developer's
      // own paragraph or nothing, and never a spread number.
      if (readStringArray((dossier as unknown as Record<string, unknown>)["facilities_highlights"]).length > 0) {
        drawBulletList(
          doc,
          readStringArray((dossier as unknown as Record<string, unknown>)["facilities_highlights"]),
          rightX,
          frameY + 22 + facLines.length * 5,
          rightW,
          brandColor,
        );
      }
      break;
    }

    case "access": {
      // NOTE: Page 6 MUST show the master plan WITHOUT building numbers!
      drawSpreadTitle(
        doc,
        page,
        "Site Access & Entry Points",
        "Unnumbered master plan next to neighboring developments & road connections",
        "06 · Access & Mobility",
      );
      const accessImg = assets.unnumberedMasterImg ?? assets.masterImg;
      const accessCol = copyColumn(page, Boolean(accessImg));
      drawImageOrArchitecturalFrame(
        doc,
        accessImg,
        leftX,
        frameY,
        leftW,
        frameH - 12,
        brandColor,
        "Unnumbered Master Plan (No Building Numbers)",
        dossier.neighboring_development
          ? `Neighboring context: ${dossier.neighboring_development}`
          : undefined,
      );

      doc.setFillColor(...SURFACE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(accessCol.x, frameY, accessCol.w, 24, 2, 2, "FD");
      // The brochure lists routes, not gates. Four dedicated gates are in no document
      // the developer published, so the card only claims a gate count the operator entered.
      const gateCount = Number(dossier.entry_points_count);
      const hasGateCount = Number.isFinite(gateCount) && gateCount > 0;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...brandColor);
      doc.text(hasGateCount ? "ENTRY POINTS" : "ACCESS ROUTES", accessCol.x + 5, frameY + 8);
      if (hasGateCount) {
        doc.setFont("times", "bold");
        doc.setFontSize(18);
        doc.setTextColor(...INK);
        doc.text(`${gateCount} Dedicated Gates`, accessCol.x + 5, frameY + 18);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(accessImg ? 9 : 11.5);
        doc.setTextColor(...INK);
        const routeLines = doc.splitTextToSize(
          (dossier as unknown as Record<string, unknown>)["access_routes_note"] as string || DEVELOPER_PARAGRAPHS.accessRoutes.text,
          accessCol.w - 10,
        ) as string[];
        doc.text(routeLines, accessCol.x + 5, frameY + 16);
        doc.setFontSize(6.8);
        doc.setTextColor(...MUTED);
        doc.text(DEVELOPER_PARAGRAPHS.accessRoutes.source, accessCol.x + 5, frameY + 18 + routeLines.length * 4);
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      const roadItems = readStringArray(dossier.access_roads);
      if (roadItems.length > 0) doc.text("CONNECTED ROADS & ACCESS POINTS", accessCol.x, frameY + 34);
      const nextY = drawBulletList(
        doc,
        roadItems,
        accessCol.x,
        frameY + 41,
        rightW,
        brandColor,
      );

      const discY = Math.max(nextY + 4, page.h - 48);
      doc.setFillColor(...SURFACE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(rightX, discY, rightW, 28, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text("ACCESS & SITE DISCLAIMER", rightX + 4, discY + 6.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(...MUTED);
      doc.text(dossier.access_disclaimer || disclaimer, rightX + 4, discY + 12, {
        maxWidth: rightW - 8,
      });
      break;
    }

    case "hotel_retail": {
      // NOTE: Explicitly names the hotel brand for each project instead of "world-famous"!
      drawSpreadTitle(
        doc,
        page,
        `Hotel & Retail · ${hotelBrand}`,
        dossier.hotel_rooms ? `${dossier.hotel_rooms} keys` : subtitleLine(location, projectName),
        "07 · Hospitality & Retail",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.hotel_image_path),
        leftX,
        frameY,
        leftW,
        frameH * 0.65,
        brandColor,
        `${hotelBrand} · Hotel & Retail Promenade`,
      );
      doc.setFillColor(...brandColor);
      doc.roundedRect(leftX, frameY + frameH * 0.65 + 5, leftW, 24, 1.5, 1.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...brandMutedText);
      doc.text("NAMED HOTEL PARTNER", leftX + 5, frameY + frameH * 0.65 + 12);
      doc.setFont("times", "bold");
      doc.setFontSize(13.5);
      doc.setTextColor(...WHITE);
      doc.text(hotelBrand, leftX + 5, frameY + frameH * 0.65 + 21, { maxWidth: leftW - 10 });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("HOTEL SERVICES & KEYS", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      doc.text(
        `${hotelBrand}${dossier.hotel_rooms ? ` (${dossier.hotel_rooms} rooms & suites)` : ""} anchors the hospitality zone with dedicated services for residents:`,
        rightX,
        frameY + 13,
        { maxWidth: rightW },
      );
      const afterServices = drawBulletList(
        doc,
        readStringArray(dossier.hotel_services),
        rightX,
        frameY + 26,
        rightW,
        brandColor,
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("RETAIL OUTLETS", rightX, afterServices + 5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      doc.text(dossier.retail_outlets || "", rightX, afterServices + 12, { maxWidth: rightW });
      break;
    }

    case "business_dining": {
      drawSpreadTitle(
        doc,
        page,
        "Business Park & Dining",
        subtitleLine(location, projectName),
        "08 · Work & Dining",
      );
      const bdImg = slotImg(dossier.business_dining_image_path);
      const bdCol = copyColumn(page, Boolean(bdImg));
      drawImageOrArchitecturalFrame(
        doc,
        bdImg,
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Business Park & Dining Promenade Render",
      );
      const bdText = !bdImg;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(bdText ? TEXT_PAGE.label : 8.5);
      doc.setTextColor(...brandColor);
      doc.text("BUSINESS PARK", bdCol.x, frameY + (bdText ? TEXT_PAGE.labelGap : 6));
      doc.setFont("helvetica", "normal");
      doc.setFontSize(bdText ? TEXT_PAGE.body : 9.2);
      doc.setTextColor(...INK);
      const bpLines = doc.splitTextToSize(dossier.business_park_text || "", bdCol.w) as string[];
      doc.text(bpLines, bdCol.x, frameY + (bdText ? TEXT_PAGE.headingGap : 13), {
        lineHeightFactor: bdText ? 1.5 : 1.15,
      });

      const fbY =
        frameY +
        (bdText ? TEXT_PAGE.headingGap + bpLines.length * TEXT_PAGE.leading + 8 : 20 + bpLines.length * 4.8);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      // A heading with nothing under it is a hole in a client document.
      if ((dossier.fb_outlets || "").trim()) {
        doc.text("FOOD & BEVERAGE OUTLETS", bdCol.x, fbY);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.2);
        doc.setTextColor(...INK);
        doc.text(dossier.fb_outlets || "", bdCol.x, fbY + 7, { maxWidth: bdCol.w });
      }
      break;
    }

    case "entertainment": {
      drawSpreadTitle(
        doc,
        page,
        "Entertainment District",
        subtitleLine(location, projectName),
        "09 · Leisure & Culture",
      );
      const entImg = slotImg(dossier.entertainment_image_path);
      const entCol = copyColumn(page, Boolean(entImg));
      drawImageOrArchitecturalFrame(
        doc,
        entImg,
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Entertainment Area & Outlets Render",
      );
      const entText = !entImg;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(entText ? TEXT_PAGE.label : 8.5);
      doc.setTextColor(...brandColor);
      doc.text("ENTERTAINMENT AREA", entCol.x, frameY + (entText ? TEXT_PAGE.labelGap : 6));
      doc.setFont("helvetica", "normal");
      doc.setFontSize(entText ? TEXT_PAGE.body : 9.2);
      doc.setTextColor(...INK);
      const eaLines = doc.splitTextToSize(dossier.entertainment_area_text || "", entCol.w) as string[];
      doc.text(eaLines, entCol.x, frameY + (entText ? TEXT_PAGE.headingGap : 13), {
        lineHeightFactor: entText ? 1.5 : 1.15,
      });

      const outY =
        frameY +
        (entText ? TEXT_PAGE.headingGap + eaLines.length * TEXT_PAGE.leading + 8 : 20 + eaLines.length * 4.8);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      if ((dossier.entertainment_outlets || "").trim()) {
        doc.text("VENUES & OUTLETS", entCol.x, outY);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.2);
        doc.setTextColor(...INK);
        doc.text(dossier.entertainment_outlets || "", entCol.x, outY + 7, { maxWidth: entCol.w });
      }
      break;
    }

    case "clubhouse": {
      drawSpreadTitle(
        doc,
        page,
        "Residential Clubhouse",
        subtitleLine(location, projectName),
        "10 · Apartments Clubhouse",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.clubhouse_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Residential Apartments Clubhouse Render",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("PRIVATE RESIDENT SANCTUARY", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(dossier.clubhouse_text || "", rightX, frameY + 14, { maxWidth: rightW });
      drawSpecCells(
        doc,
        [
          ["Access", "Residents & Private Guests"],
          ["Zone", "Apartments Precinct"],
          ["Wellness", "Pools, Spa & Fitness"],
          ["Social", "Lounges, Dining & Coworking"],
        ],
        rightX,
        frameY + 62,
        rightW,
        2,
      );
      break;
    }

    case "pools_gym": {
      // The title and the label describe what is actually on this spread. A pool
      // photograph and no fitness content makes it "Pools", not "Pools & Fitness".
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
      drawSpreadTitle(doc, page, wording.title, wording.subtitle, "11 · Clubhouse Wellness");
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.pools_gym_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        wording.label,
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      const poolHighlights = readStringArray(dossier.pools_gym_highlights);
      const poolText = (dossier.pools_gym_text || "").trim();
      if (poolText.length > 0 || poolHighlights.length > 0) {
        doc.text(wording.heading, rightX, frameY + 6);
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.4);
      doc.setTextColor(...INK);
      const pgLines = doc.splitTextToSize(poolText, rightW) as string[];
      doc.text(pgLines, rightX, frameY + 14);
      drawBulletList(
        doc,
        poolHighlights,
        rightX,
        frameY + 22 + pgLines.length * 4.8,
        rightW,
        brandColor,
      );
      break;
    }

    case "lounges_coworking": {
      drawSpreadTitle(
        doc,
        page,
        "Lounges & Coworking Spaces",
        subtitleLine(location, projectName),
        "12 · Clubhouse Work & Social",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.lounges_coworking_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Resident Lounges & Coworking Render",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("WORK & GATHER IN CALM", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(dossier.lounges_coworking_text || "", rightX, frameY + 14, { maxWidth: rightW });
      if (readStringArray((dossier as unknown as Record<string, unknown>)["lounges_coworking_highlights"]).length > 0) {
        drawBulletList(
          doc,
          readStringArray((dossier as unknown as Record<string, unknown>)["lounges_coworking_highlights"]),
          rightX,
          frameY + 52,
          rightW,
          brandColor,
        );
      }
      break;
    }

    case "restaurants_cafes": {
      drawSpreadTitle(
        doc,
        page,
        "Clubhouse Restaurants & Cafés",
        subtitleLine(location, projectName),
        "13 · Clubhouse Culinary",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.restaurants_cafes_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Clubhouse Restaurants & Cafés Render",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("DINING INSIDE THE CLUBHOUSES", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(dossier.restaurants_cafes_text || "", rightX, frameY + 14, { maxWidth: rightW });
      break;
    }

    case "building_render": {
      drawSpreadTitle(
        doc,
        page,
        "Building Architectural Elevation",
        "Front view of the residential apartment building",
        "15 · Exterior Elevation",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.building_render_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Front View of Apartment Building",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("FRONT ELEVATION & FACADE", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(dossier.building_render_caption || "", rightX, frameY + 14, { maxWidth: rightW });
      drawSpecCells(
        doc,
        [
          ["Building", `Building ${snapshot.building.code}`],
          ["Delivery", snapshot.unit.deliveryPeriod || "Scheduled"],
          ["Finishing", snapshot.unit.finishing || "—"],
          ["Parking", "Underground Resident Bays"],
        ],
        rightX,
        frameY + 56,
        rightW,
        2,
      );
      break;
    }

    case "interior_intro": {
      drawSpreadTitle(
        doc,
        page,
        "Interior Architecture",
        subtitleLine(location, projectName),
        "16 · The Homes — Interior",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.interior_intro_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Interior Living Space Render",
      );
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("INTERIOR DESIGN PHILOSOPHY", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.8);
      doc.setTextColor(...INK);
      doc.text(dossier.interior_intro_text || "", rightX, frameY + 14, { maxWidth: rightW });
      break;
    }

    case "interior_features": {
      drawSpreadTitle(
        doc,
        page,
        "Interior Features & Materiality",
        subtitleLine(location, projectName),
        "17 · Interior Specification",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.interior_features_image_path),
        leftX,
        frameY,
        leftW,
        frameH,
        brandColor,
        "Interior Finish & Natural Wood Materiality",
      );
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.2);
      doc.setTextColor(...INK);
      const ifLines = doc.splitTextToSize(dossier.interior_features_text || "", rightW) as string[];
      doc.text(ifLines, rightX, frameY + 6);
      const features = readStringArray(dossier.interior_features);
      let fy = frameY + 12 + ifLines.length * 4.8;
      features.slice(0, 4).forEach((feat) => {
        doc.setFillColor(...SURFACE);
        doc.setDrawColor(...BORDER);
        doc.roundedRect(rightX, fy, rightW, 18, 1.5, 1.5, "FD");
        doc.setFillColor(...brandColor);
        doc.rect(rightX, fy, 2.5, 18, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.6);
        doc.setTextColor(...INK);
        doc.text(feat, rightX + 6, fy + 8, { maxWidth: rightW - 10 });
        fy += 21;
      });
      break;
    }

    case "branded_apartments": {
      // NOTE: Fixed Page 22 — clean, balanced editorial spread with visual & zero duplicated text!
      drawSpreadTitle(
        doc,
        page,
        dossier.branded_apartments_title || (hotelBrand ? `${hotelBrand} Branded Apartments` : "Branded Residences"),
        hotelBrand ? `Serviced residential living managed with ${hotelBrand}` : "Serviced residential living",
        "22 · Closing — Branded Residences",
      );
      drawImageOrArchitecturalFrame(
        doc,
        slotImg(dossier.branded_apartments_image_path) ?? slotImg(dossier.hotel_image_path),
        leftX,
        frameY,
        leftW,
        frameH * 0.72,
        brandColor,
        hotelBrand ? `${hotelBrand} · Branded Residences Showcase` : "Branded Residences Showcase",
      );
      doc.setFillColor(...brandColor);
      doc.roundedRect(leftX, frameY + frameH * 0.72 + 5, leftW, 20, 1.5, 1.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...brandMutedText);
      doc.text("HOSPITALITY MANAGEMENT PARTNER", leftX + 5, frameY + frameH * 0.72 + 12);
      doc.setFont("times", "bold");
      doc.setFontSize(12);
      doc.setTextColor(...WHITE);
      doc.text(hotelBrand, leftX + 5, frameY + frameH * 0.72 + 19);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("HOTEL-SERVICED RESIDENCE PRIVILEGES", rightX, frameY + 6);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.4);
      doc.setTextColor(...INK);
      const baLines = doc.splitTextToSize(dossier.branded_apartments_text || "", rightW) as string[];
      doc.text(baLines, rightX, frameY + 14);
      drawBulletList(
        doc,
        readStringArray(dossier.branded_apartments_features),
        rightX,
        frameY + 22 + baLines.length * 4.8,
        rightW,
        brandColor,
      );
      break;
    }

    case "about_developer": {
      drawSpreadTitle(
        doc,
        page,
        `About ${developerName}`,
        "Company history, track record & official sales contact",
        "23 · Closing — About the Developer",
      );
      if (assets.logoImg) {
        const sized = fitRect(assets.logoImg.width, assets.logoImg.height, 42, 20);
        doc.addImage(assets.logoImg.dataUrl, assets.logoImg.format, leftX, frameY, sized.w, sized.h);
      }
      const histY = assets.logoImg ? frameY + 26 : frameY + 4;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("COMPANY HISTORY & DELIVERY PHILOSOPHY", leftX, histY);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.4);
      doc.setTextColor(...INK);
      const histLines = doc.splitTextToSize(
        dossier.developer_history?.trim() || "Not provided",
        leftW,
      ) as string[];

      // The sales desk card is sized by its own copy. It used to be a fixed 34mm box, which
      // printed the disclaimer over its own bottom edge and onto the footer whenever the
      // project's wording ran longer than the fixture's.
      const cardPadX = 4;
      const cardTextW = leftW - 8;
      const leading = (pt: number) => (pt * 1.15 * 25.4) / 72;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const deskLines = doc.splitTextToSize(
        salesDeskLine({ hotline, website }),
        cardTextW,
      ) as string[];
      const advisorLines = doc.splitTextToSize(
        advisorLine({
          name: offer.agent_name,
          contact: offer.agent_contact || devEmail,
        }),
        cardTextW,
      ) as string[];
      doc.setFontSize(7.4);
      const disclaimerLines = doc.splitTextToSize(disclaimer, cardTextW) as string[];
      const deskH = deskLines.length * leading(8.5);
      const advisorH = advisorLines.length * leading(8.5);
      const disclaimerH = disclaimerLines.length * leading(7.4);
      const cardH = 17 + deskH + advisorH + disclaimerH;
      const cardBottom = contentBottom(page) - 1;
      const contactY = cardBottom - cardH;
      guardWithin(page, cardBottom, "Sales desk card");

      // The history runs into whatever room is left above the card; copy that does not fit is
      // cut with an ellipsis rather than allowed to collide with it.
      const histTop = histY + 7;
      const histRoom = contactY - 4 - histTop;
      const maxHistLines = Math.max(0, Math.floor(histRoom / leading(9.4)) + 1);
      if (histLines.length > maxHistLines) {
        const kept = histLines.slice(0, maxHistLines);
        if (kept.length > 0) {
          kept[kept.length - 1] = ellipsize(doc, `${kept[kept.length - 1]} …`, leftW);
        }
        histLines.length = 0;
        histLines.push(...kept);
      }
      if (histLines.length > 0) doc.text(histLines, leftX, histTop);

      doc.setFillColor(...SURFACE);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(leftX, contactY, leftW, cardH, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...brandColor);
      doc.text("SALES DESK & ADVISOR", leftX + cardPadX, contactY + 6);
      let cardY = contactY + 6 + leading(8);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);
      doc.text(deskLines, leftX + cardPadX, cardY);
      cardY += deskH + 2;
      doc.text(advisorLines, leftX + cardPadX, cardY);
      cardY += advisorH + 3;
      doc.setFontSize(7.4);
      doc.setTextColor(...MUTED);
      doc.text(disclaimerLines, leftX + cardPadX, cardY);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...brandColor);
      doc.text("PROVEN TRACK RECORD", rightX, frameY + 4);
      const track = trackRecordItems(dossier.developer_track_record);
      track.forEach((item, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cardW = (rightW - 5) / 2;
        const cx = rightX + col * (cardW + 5);
        const cy = frameY + 10 + row * 34;
        doc.setFillColor(...SURFACE);
        doc.setDrawColor(...BORDER);
        doc.roundedRect(cx, cy, cardW, 29, 2, 2, "FD");
        doc.setFont("times", "bold");
        doc.setFontSize(20);
        doc.setTextColor(...brandColor);
        doc.text(item.metric, cx + 5, cy + 13);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.2);
        doc.setTextColor(...INK);
        doc.text(item.label, cx + 5, cy + 20.5, { maxWidth: cardW - 10 });
      });
      break;
    }
  }

  // A page carrying the developer's words says which brochure page they came from.
  if (developerCopy.sources.length > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    // A credit line, not body copy: it sits in the footer band by design, so it is held to
    // one line rather than allowed to wrap down onto the footer rule.
    const credit = doc.splitTextToSize(
      `Quoted from the developer's brochure: ${developerCopy.sources.join(" | ")}`,
      page.w - 28,
    ) as string[];
    chromeText(() => doc.text(credit[0] ?? "", 14, page.h - 14, { maxWidth: page.w - 28 }));
  }

  drawGeneratedFooter(doc, page, offer, brandColor, spreadBadge);
}

function drawUnitMasterPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  masterImg: LoadedImage | null,
  brandColor: RgbTuple,
) {
  const projectName = readText(snapshot.project, "name") || "Property Offer";
  const currency = readText(snapshot.project, "currency") || "USD";
  const rawUnit = snapshot.unit as unknown as Record<string, unknown>;
  drawSpreadSpine(doc, page);
  // A page cannot claim a numbered plan the project does not have. Palm Hills
  // publishes none, so a real offer was asserting a document that does not exist.
  const hasNumberedPlan = Boolean(masterImg);
  drawSpreadTitle(
    doc,
    page,
    hasNumberedPlan ? "Your Unit on the Numbered Master Plan" : "Your Unit in the Development",
    `${projectName} · Building ${snapshot.building.code} · Unit ${snapshot.unit.code}`,
    "18 · Per-Unit Location Callout",
  );

  const imageW = page.w / 2 - 22;
  const imageH = page.h - 60;
  const imageX = 14;
  const imageY = 32;

  let pinPoint: { x: number; y: number } | null = null;
  if (masterImg) {
    const sized = fitRect(masterImg.width, masterImg.height, imageW, imageH);
    const mapX = imageX + (imageW - sized.w) / 2;
    const mapY = imageY + (imageH - sized.h) / 2;
    doc.setDrawColor(...BORDER);
    doc.rect(mapX - 0.5, mapY - 0.5, sized.w + 1, sized.h + 1);
    doc.addImage(masterImg.dataUrl, masterImg.format, mapX, mapY, sized.w, sized.h);
    if (snapshot.building.master_plan_x !== null && snapshot.building.master_plan_y !== null) {
      pinPoint = {
        x: mapX + (snapshot.building.master_plan_x / 100) * sized.w,
        y: mapY + (snapshot.building.master_plan_y / 100) * sized.h,
      };
    }
  }

  // With a plan, the callout sits beside it. Without one, the callout takes the left
  // column and the note and the amenity paragraph take the right, so nothing has to be
  // pushed under a panel that already fills the page.
  const specCells = (
    [
      ["Building", `Building ${snapshot.building.code}`],
      ["Floor", snapshot.unit.floor || ""],
      ["Door Number", snapshot.unit.unitNumber || ""],
      ["Total Area", `${snapshot.unit.area} m²`],
      ["Bedrooms", String(snapshot.unit.bedrooms)],
      ["Bathrooms", rawUnit["bathrooms"] ? String(rawUnit["bathrooms"]) : ""],
      ["Terrace", rawUnit["terraceArea"] || rawUnit["terrace_area"] ? `${rawUnit["terraceArea"] ?? rawUnit["terrace_area"]} m²` : ""],
      ["Finishing", snapshot.unit.finishing || ""],
      ["Delivery", snapshot.unit.deliveryPeriod || ""],
      ["Standard Price", formatCurrency(snapshot.unit.listPrice, currency)],
    ] as Array<[string, string]>
  ).filter(([, value]) => String(value ?? "").trim().length > 0);

  const panelY = 36;
  const panelX = masterImg ? page.w / 2 + 8 : 14;
  const panelW = masterImg ? page.w - 14 - panelX : page.w * 0.54 - 14;
  // The page takes its size from the brochure's own aspect ratio, so an offer built on a
  // 16:9 brochure renders on a 167mm-tall page. A two-column callout of five rows needs
  // 123mm there and printed 14mm onto the footer. The grid widens before it overflows.
  const calloutRoom = contentBottom(page) - panelY;
  let calloutCols = 2;
  for (const cols of [2, 3, 4]) {
    if (32 + Math.ceil(specCells.length / cols) * 17 + 6 <= calloutRoom) {
      calloutCols = cols;
      break;
    }
  }
  const specRows = Math.ceil(specCells.length / calloutCols);
  const panelNeeded = 32 + specRows * 17 + 6;
  const panelH = panelNeeded;
  // A callout that cannot fit any grid is placed and counted rather than thrown: the export
  // has to finish, and the operator is told the page is not clean.
  if (panelY + panelH > contentBottom(page)) forcedBlocks += 1;

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(panelX, panelY, panelW, panelH, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("UNIT CALLOUT", panelX + 6, panelY + 9);
  doc.setFont("times", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...INK);
  doc.text(snapshot.unit.code, panelX + 6, panelY + 20);
  drawSpecCells(doc, specCells, panelX + 6, panelY + 32, panelW - 12, calloutCols);

  if (pinPoint) {
    doc.setDrawColor(...brandColor);
    doc.setLineWidth(0.6);
    doc.line(pinPoint.x, pinPoint.y, panelX, panelY + 13);
    doc.setFillColor(...WHITE);
    doc.circle(pinPoint.x, pinPoint.y, 5.6, "F");
    doc.setFillColor(...brandColor);
    doc.circle(pinPoint.x, pinPoint.y, 4.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...WHITE);
    doc.text(snapshot.building.code, pinPoint.x, pinPoint.y + 1.1, { align: "center" });
  }

  // The blocks that explain the callout, in their own column, each measured.
  const sideX = panelX + panelW + 10;
  const sideW = page.w - 14 - sideX;
  let sideY = panelY + 2;

  const planPageNumber = printedPageNumbers.get("access");
  if (!masterImg && planPageNumber) {
    const noteLines = doc.splitTextToSize(
      `The developer has not published a numbered site plan, so this unit is not pinned to one. The development's unnumbered master plan is on page ${planPageNumber}.`,
      sideW,
    ) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(...MUTED);
    doc.text(noteLines, sideX, sideY);
    sideY += noteLines.length * 4.2 + 8;
  }

  const amenity = developerAmenityLine(snapshot.project as unknown as Record<string, unknown>);
  if (amenity) {
    const lines = doc.splitTextToSize(amenity.text, sideW) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    doc.setTextColor(...INK);
    doc.text(lines, sideX, sideY);
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(`Quoted from the developer's brochure: ${amenity.source}`, sideX, sideY + lines.length * 4.2 + 4, {
      maxWidth: sideW,
    });
    sideY += lines.length * 4.2 + 10;
    guardWithin(page, sideY, "the developer's amenities note");
  }
}

/**
 * A floor-plan page that breaks carries the spread's own number and says it is continued,
 * so it does not read as a page with no spread at all.
 */
function floorPlanContinuationLabel(spreadLabel: string | undefined): string | undefined {
  if (!spreadLabel) return undefined;
  const spread = spreadLabel.replace(/\s*\/\s*\d+\s*$/, "");
  return `${spread} · Floor plan, continued`;
}

function drawFloorPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  floorImg: LoadedImage | null,
  brandColor: RgbTuple,
  spreadLabel?: string,
): number {
  // The page a break leaves behind is the spread's own first page, so it carries the plain
  // number; only the pages after it say "continued".
  let planContinuations = 0;
  const breakFooterLabel = () =>
    planContinuations === 0 ? spreadLabel : floorPlanContinuationLabel(spreadLabel);
  const buildingTypeName = readText(snapshot.buildingType, "name") || "Architectural unit layout";
  drawSpreadSpine(doc, page);
  drawSpreadTitle(
    doc,
    page,
    "Architectural Floor Plan & Dimensions",
    `${buildingTypeName} · Unit ${snapshot.unit.code} · ${snapshot.unit.area} m²`,
    "19 · Per-Unit Floor Plan",
  );

  const imageW = page.w / 2 - 22;
  const imageH = page.h - 48;
  if (floorImg) {
    const sized = fitRect(floorImg.width, floorImg.height, imageW, imageH);
    const drawX = 14 + (imageW - sized.w) / 2;
    const drawY = 32 + (imageH - sized.h) / 2;
    doc.setDrawColor(...BORDER);
    doc.rect(drawX - 0.5, drawY - 0.5, sized.w + 1, sized.h + 1);
    doc.addImage(floorImg.dataUrl, floorImg.format, drawX, drawY, sized.w, sized.h);
  } else {
    drawImageOrArchitecturalFrame(
      doc,
      null,
      14,
      32,
      imageW,
      imageH,
      brandColor,
      "Architectural Floor Plan Drawing",
    );
  }

  // Right half: Terrace, Dressing Room, Bathrooms + Room Dimensions + Spec table
  const panelX = page.w / 2 + 8;
  const panelW = page.w - 14 - panelX;
  let ty = 34;

  const rawUnit = snapshot.unit as unknown as Record<string, unknown>;
  // The snapshot's unit carries camelCase keys; the dossier-era reads used snake_case,
  // so every field printed a dash while the data sat there. Read both.
  const readAny = (source: unknown, ...keys: string[]): unknown => {
    const record = (source ?? {}) as Record<string, unknown>;
    for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
    return undefined;
  };
  const terraceVal =
    readAny(rawUnit, "terraceArea", "terrace_area") ??
    readAny(snapshot.buildingType, "terraceArea", "terrace_area");
  // The column holds whatever the sheet had: text, a boolean, or nothing. Printing
  // it raw put "true" in front of a client, and the old fallback invented a room
  // the data never claimed.
  const dressingVal = describeFeature(
    readAny(rawUnit, "dressingRoom", "dressing_room") ??
      readAny(snapshot.buildingType, "dressingRoom", "dressing_room"),
  );
  const bathroomsVal =
    readAny(rawUnit, "bathrooms", "bathroomCount") ??
    readAny(snapshot.buildingType, "bathrooms", "bathroomCount");

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(panelX, ty, panelW, 18, 1.5, 1.5, "FD");
  const highlights: Array<[string, string]> = [
    ["Terrace", typeof terraceVal === "number" ? `${terraceVal} m²` : describeFeature(terraceVal)],
    ["Dressing Room", dressingVal],
    // A blank field prints blank. The count used to be taken from the bedroom count,
    // which put "3 bath" on a unit whose plan shows two bathrooms and a guest toilet.
    ["Bathrooms", typeof bathroomsVal === "number" ? String(bathroomsVal) : describeFeature(bathroomsVal)],
  ];
  const hColW = panelW / 3;
  highlights.forEach(([lbl, val], i) => {
    const hx = panelX + 3 + i * hColW;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(lbl, hx, ty + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...INK);
    doc.text(val, hx, ty + 12.5, { maxWidth: hColW - 4 });
  });
  ty += 23;

  // Room dimensions table
  const unitRooms = readAny(rawUnit, "roomDimensions", "room_dimensions");
  const typeRooms = readAny(snapshot.buildingType, "roomDimensions", "room_dimensions");
  const rawRooms = (Array.isArray(unitRooms) ? unitRooms : null) ?? (Array.isArray(typeRooms) ? typeRooms : null);
  const rooms = (Array.isArray(rawRooms) ? rawRooms : []) as RoomDimension[];
  if (rooms.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...brandColor);
    doc.text("ROOM DIMENSIONS", panelX, ty);
    ty += 4;
    // Every dimension the developer published, not the first six. A table showing
    // six of nine gives the reader no way to know three are missing, so the table
    // continues onto another page instead of truncating.
    // Two measured columns: the label wraps inside its own width, the value wraps inside
    // its own, and the row grows to whichever needs more lines. A long pair like
    // "Master Bedroom 1 - Bathroom - Dressing" with three ranges in the value used to
    // collide in the middle of the row.
    const labelW = panelW * 0.44;
    const valueW = panelW - labelW - 7;
    for (const room of rooms) {
      const labelLines = doc.splitTextToSize(String(room.room ?? ""), labelW) as string[];
      const valueLines = doc.splitTextToSize(String(room.dimensions ?? ""), valueW) as string[];
      const rowH = Math.max(6.2, Math.max(labelLines.length, valueLines.length) * 3.6 + 2.6);
      if (ty + rowH > contentBottom(page)) {
        drawGeneratedFooter(
          doc,
          page,
          currentOfferRef.offer,
          brandColor,
          breakFooterLabel(),
        );
        openOfferPage(doc, page);
        planContinuations += 1;
        drawSpreadTitle(
          doc,
          page,
          "Architectural Floor Plan & Dimensions (continued)",
          `Unit ${snapshot.unit.code} · Room dimensions`,
          "19 · PER-UNIT FLOOR PLAN",
        );
        ty = 32;
        if (ty + rowH > contentBottom(page)) forcedBlocks += 1;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(...brandColor);
        doc.text("ROOM DIMENSIONS (CONTINUED)", panelX, ty);
        ty += 4;
      }
      doc.setFillColor(...WHITE);
      doc.setDrawColor(...BORDER);
      doc.rect(panelX, ty, panelW, rowH, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      // A label that does not fit wraps inside its column instead of running into the value.
      doc.text(labelLines, panelX + 2.5, ty + 4.3, { lineHeightFactor: 1.15 });
      doc.setFont("helvetica", "bold");
      doc.text(valueLines, panelX + panelW - 2.5, ty + 4.3, { align: "right", lineHeightFactor: 1.15 });
      ty += rowH;
    }
    ty += 6;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...brandColor);
  doc.text("TYPICAL SPECIFICATIONS", panelX, ty);
  ty += 4;

  const specs = Array.isArray(snapshot.buildingType?.["specifications"])
    ? (snapshot.buildingType["specifications"] as Array<Record<string, unknown>>)
    : [];
  // The unit's own row first, then the type's typical rows: listing only the type
  // put a 118 m² unit beside the building's 84 m² standard.
  const rows: Array<[string, string, string]> = specificationRows(specs, {
    floor: snapshot.unit.floor,
    area: snapshot.unit.area,
    bedrooms: snapshot.unit.bedrooms,
  });

  const colX = [panelX, panelX + panelW * 0.44, panelX + panelW * 0.74];
  doc.setFillColor(...brandColor);
  doc.rect(panelX, ty, panelW, 6.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(...WHITE);
  doc.text("Floor", colX[0]! + 2, ty + 4.5);
  doc.text("Area", colX[1]! + 2, ty + 4.5);
  doc.text("Beds", colX[2]! + 2, ty + 4.5);
  ty += 6.5;
  for (const row of rows) {
    if (ty + 6.5 > contentBottom(page)) {
      drawGeneratedFooter(
        doc,
        page,
        currentOfferRef.offer,
        brandColor,
        breakFooterLabel(),
      );
      openOfferPage(doc, page);
      planContinuations += 1;
      drawSpreadTitle(
        doc,
        page,
        "Architectural Floor Plan & Dimensions (continued)",
        `Unit ${snapshot.unit.code} · Specification`,
        "19 · PER-UNIT FLOOR PLAN",
      );
      ty = 32;
      if (ty + 6.5 > contentBottom(page)) forcedBlocks += 1;
    }
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.rect(panelX, ty, panelW, 6.5, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(row[0], colX[0]! + 2, ty + 4.5, { maxWidth: panelW * 0.4 });
    doc.text(row[1], colX[1]! + 2, ty + 4.5);
    doc.text(row[2], colX[2]! + 2, ty + 4.5);
    ty += 6.5;
  }

  // No closing block here. Finishing and delivery are already cells in the callout and the
  // unit code is the page header, so the block only ever existed to spill onto a nearly
  // empty page of its own and make the reader turn it.
  return planContinuations;
}

function drawPaymentComparisonFallbackSpread(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  brandColor: RgbTuple,
) {
  const currency = readText(snapshot.project, "currency") || "USD";
  drawSpreadSpine(doc, page);
  drawSpreadTitle(
    doc,
    page,
    "Standard List Price",
    `Unit ${snapshot.unit.code} · Comparison with the full-settlement price`,
    "21 · Per-Offer Payment Summary",
  );
  const leftX = 14;
  const leftW = page.w / 2 - 22;
  const rightX = page.w / 2 + 8;
  const rightW = page.w - 14 - rightX;

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(leftX, 34, leftW, 68, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("SELECTED SCHEDULE SUMMARY", leftX + 6, 44);
  const firstPlan = snapshot.plans[0];
  if (firstPlan) {
    drawSpecCells(
      doc,
      [
        ["Plan Name", firstPlan.plan.name],
        ...(firstPlan.plan.discountPercent > 0
          ? ([["Discount", `${firstPlan.plan.discountPercent}%`]] as Array<[string, string]>)
          : []),
        ["Unit Price", formatCurrency(firstPlan.calculation.planPrice, currency)],
        ...(firstPlan.calculation.garagePrice > 0
          ? ([["Garage", formatCurrency(firstPlan.calculation.garagePrice, currency)]] as Array<[string, string]>)
          : []),

        ["Scheduled payments", scheduleCounts(firstPlan.calculation.installments)],
      ],
      leftX + 6,
      54,
      leftW - 12,
      2,
    );
  }

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(rightX, 34, rightW, 68, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("STANDARD LIST REFERENCE", rightX + 6, 44);
  // Where the developer splits the price, print it split: base plus finishing is
  // the figure beside it. Where there is no split, the single figure stands alone.
  const split = priceBreakdown(snapshot.unit);
  // A zero line is noise dressed as information, the same rule as the garage column
  // on the schedule: a unit with no garage has nothing to say about a garage price.
  const garage = snapshot.unit.garagePrice > 0;
  const referenceRows: Array<[string, string]> = split
    ? [
        ["Base Price", formatCurrency(split.base, currency)],
        ["Finishing", formatCurrency(split.finishing, currency)],
        ["Standard List Price", formatCurrency(split.total, currency)],
        ...(garage ? [["Garage Price", formatCurrency(snapshot.unit.garagePrice, currency)] as [string, string]] : []),
      ]
    : [
        ["Standard List Price", formatCurrency(snapshot.unit.listPrice, currency)],
        ...(garage
          ? ([
              ["Garage Price", formatCurrency(snapshot.unit.garagePrice, currency)],
              ["Combined List + Garage", formatCurrency(snapshot.unit.listPrice + snapshot.unit.garagePrice, currency)],
            ] as Array<[string, string]>)
          : []),
        ["Maintenance Base", `${snapshot.unit.maintenancePercent}%`],
      ];
  drawSpecCells(doc, referenceRows, rightX + 6, 54, rightW - 12, 2);
  drawExtraCostsBlock(doc, page, snapshot, currency, brandColor);
}

/**
 * Costs the developer charges that sit outside the unit price.
 *
 * The 320,000 EGP club membership had no place on the page, so it either vanished
 * from the document or looked as if the unit price covered it. This block carries
 * those figures and states in the same breath that they are not part of the price
 * or the schedule above.
 */
function drawExtraCostsBlock(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  currency: string,
  brandColor: RgbTuple,
) {
  const unit = snapshot.unit as unknown as Record<string, unknown>;
  const clubFee = Number(unit["clubFee"] ?? 0);
  // The price list's column header is provenance for the operator, not something to
  // print at a buyer. The buyer-facing label is what the charge is.
  const clubLabel = "Club membership";
  // The club fee is a real per-unit charge the developer's price list states, so it
  // sits in this block beside the others and never inside the instalment arithmetic.
  // The maintenance deposit belongs here, once: it is charged outside the unit price.
  // The qualifier travels with it so the figure is never asserted on one spread and
  // hedged on another.
  const maintenanceAmount = snapshot.plans[0]?.calculation.maintenanceAmount ?? 0;
  const costs = [
    ...(maintenanceAmount > 0
      ? [{
          label: "Maintenance deposit",
          amount: maintenanceAmount,
          note: maintenanceQualifier(
            ((snapshot.unit as unknown as Record<string, unknown>)["maintenanceSource"] as never) ?? null,
          ) || "",
        }]
      : []),
    ...(clubFee > 0 ? [{ label: clubLabel, amount: clubFee, note: "" as string | null }] : []),
    // The same club membership must never print twice: once from the unit's price-list
    // column and once as an entered cost. Any entered club charge is dropped when the
    // unit carries one, because printing it twice reads as two separate fees.
    ...normaliseExtraCosts(snapshot.extraCosts).filter(
      (cost) =>
        !(clubFee > 0 && /club/i.test(cost.label)) &&
        cost.label !== clubLabel &&
        // The maintenance deposit prints once: the calculated line, or the entered one.
        !(maintenanceAmount > 0 && /maintenance/i.test(cost.label)),
    ),
  ];
  if (costs.length === 0) return;

  const x = 14;
  const width = page.w - 28;
  const rowsTop = 108;
  const rowHeight = 7;
  const captionLines = doc.splitTextToSize(extraCostsCaption(), width - 12) as string[];
  const height = 10 + costs.length * rowHeight + captionLines.length * 4 + 4;
  guardWithin(page, rowsTop + height, "the separately charged costs block");

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(x, rowsTop, width, height, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("CHARGED SEPARATELY BY THE DEVELOPER", x + 6, rowsTop + 8);

  let y = rowsTop + 16;
  doc.setFontSize(8.5);
  for (const cost of costs) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...INK);
    doc.text(cost.label, x + 6, y);
    doc.setFont("helvetica", "normal");
    doc.text(formatCurrency(cost.amount, currency), x + width - 6, y, { align: "right" });
    if (cost.note) {
      doc.setTextColor(...MUTED);
      doc.text(cost.note, x + 6, y + 3.6);
    }
    y += rowHeight;
  }

  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(captionLines, x + 6, y + 1);
}

/**
 * The footer on a page the payment table overflowed onto.
 *
 * It names the spread it belongs to and which continuation it is, and it drops the
 * "/ 23" total: a 50-row plan is 25 pages, and the page a reader is holding should
 * not be told the document is 23 pages long.
 */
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

/**
 * The frequency word, hedged when the sales desk chose it rather than the developer.
 * "12 years quarterly (indicative)" tells the buyer which part is ours without the
 * document disowning the broker's own offer.
 */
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
    months === 1 ? "monthly" : months === 3 ? "quarterly" : months === 6 ? "half-yearly" : months === 12 ? "yearly" : `every ${months} months`;
  const qualifier = termQualifier((plan.termsSource as never) ?? null);
  return qualifier ? `  ·  ${word} (${qualifier})` : `  ·  ${word}`;
}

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
  // A 50-row plan legitimately runs past its spread. The continuation pages say so
  // in their own footer ("continued 2 of 3") and the counter keeps naming the
  // spread, so the document never claims to be 23 pages when it is 25.
  const continuationPages: number[] = [];
  const firstPage = doc.getCurrentPageInfo().pageNumber;
  const currency = readText(snapshot.project, "currency") || "USD";
  const subtitle =
    label === "A"
      ? "Longer payment schedule"
      : label === "B"
        ? "Shorter payment schedule"
        : "Additional payment schedule";
  const eyebrow = label === "A" ? "20 · Per-Offer Payment Plan A" : label === "B" ? "21 · Per-Offer Payment Plan B" : "Per-Offer Payment Plan";
  drawSpreadTitle(
    doc,
    page,
    `Payment Plan ${label} · ${plan.name}`,
    `${subtitle} · Unit ${snapshot.unit.code}`,
    eyebrow,
  );

  let y = 32;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.rect(14, y, page.w - 28, 15, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  // The name gets its own line and its own width: a long plan name used to run into
  // the summary printed on the same baseline.
  doc.text(ellipsize(doc, plan.name, page.w - 34), 17, y + 6.4);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  doc.text(
    `${plan.discountPercent}% discount  ·  Discounted Unit Price: ${formatCurrency(calculation.planPrice, currency)}  ·  ${scheduleSummary(calculation.installments)}${frequencyNote(plan)}`,
    17,
    y + 11.6,
    { maxWidth: page.w - 34 },
  );
  y += 17;

  const tableW = page.w - 28;
  // A unit with no garage showed a column of dashes and a garage total of 0.00,
  // which leaves a client wondering what they are not being charged for. The column
  // only exists when there is a garage charge somewhere in this schedule.
  const showGarage =
    snapshot.unit.garagePrice > 0 || calculation.installments.some((row) => row.garageAmount > 0);
  const cols = showGarage
    ? {
        num: 16,
        label: 24,
        date: page.w * 0.42,
        share: page.w * 0.55,
        unit: page.w * 0.68,
        garage: page.w * 0.81,
        total: page.w - 16,
      }
    : {
        num: 16,
        label: 24,
        date: page.w * 0.42,
        share: page.w * 0.57,
        unit: page.w * 0.74,
        garage: page.w * 0.81,
        total: page.w - 16,
      };

  const drawTableHeader = (currY: number): number => {
    doc.setFillColor(...brandColor);
    doc.rect(14, currY, tableW, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...WHITE);
    doc.text("#", cols.num, currY + 5);
    doc.text("Installment", cols.label, currY + 5);
    doc.text("Due Date", cols.date, currY + 5);
    doc.text("Share", cols.share, currY + 5, { align: "right" });
    doc.text("Unit Payment", cols.unit, currY + 5, { align: "right" });
    if (showGarage) doc.text("Garage", cols.garage, currY + 5, { align: "right" });
    doc.text("Total", cols.total, currY + 5, { align: "right" });
    return currY + 7.5;
  };

  y = drawTableHeader(y);
  let printedRows = 0;
  for (const row of calculation.installments) {
    // The totals row needs 11mm under the last row, so the break reserves it.
    if (y + 11 > contentBottom(page)) {
      openOfferPage(doc, page);
      continuationPages.push(doc.getCurrentPageInfo().pageNumber);
      drawSpreadTitle(
        doc,
        page,
        `Payment Plan ${label} · ${plan.name} (continued)`,
        `Unit ${snapshot.unit.code}`,
        `${eyebrow} · continued`,
      );
      y = drawTableHeader(32);
      if (y + 11 > contentBottom(page)) forcedBlocks += 1;
    }

    if (row.deliveryMilestone) {
      doc.setFillColor(...deliveryTint);
    } else {
      doc.setFillColor(...WHITE);
    }
    doc.setDrawColor(...BORDER);
    doc.rect(14, y, tableW, 7, "FD");

    doc.setFont("helvetica", row.deliveryMilestone ? "bold" : "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...INK);
    // Numbered in print order: the handover row used to take number 2 and print
    // further down, so the column read 1, 3, 4, 5.
    doc.text(row.deliveryMilestone ? "H/O" : String(printedRows + 1), cols.num, y + 4.8);
    // Derived at render, not carried from the row: an offer saved before the label
    // fix still holds "Quarterly instalment 1-16 39/48" in its snapshot, and that
    // must not reach a client because the stored row was never rebuilt.
    const baseLabel = renderRowLabel(row.label);
    const labelText = row.deliveryMilestone ? `${baseLabel} (Delivery)` : baseLabel;
    doc.text(labelText, cols.label, y + 4.8, { maxWidth: cols.date - cols.label - 4 });
    doc.setTextColor(...MUTED);
    doc.text(formatDate(row.date), cols.date, y + 4.8);
    doc.setTextColor(...INK);
    doc.text(`${row.percentage.toFixed(2)}%`, cols.share, y + 4.8, { align: "right" });
    doc.text(formatCurrency(row.amount, currency), cols.unit, y + 4.8, { align: "right" });
    if (showGarage) {
      doc.text(
        row.garageAmount > 0 ? formatCurrency(row.garageAmount, currency) : "—",
        cols.garage,
        y + 4.8,
        { align: "right" },
      );
    }
    doc.setFont("helvetica", "bold");
    doc.text(formatCurrency(row.totalAmount, currency), cols.total, y + 4.8, { align: "right" });
    y += 7;
    if (!row.deliveryMilestone) printedRows += 1;
  }

  const sumPrincipal = calculation.installments.reduce((s, r) => s + r.amount, 0);
  const sumGarage = calculation.installments.reduce((s, r) => s + r.garageAmount, 0);
  const sumTotal = calculation.installments.reduce((s, r) => s + r.totalAmount, 0);

  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.rect(14, y, tableW, 8, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text("Schedule Total", cols.label, y + 5.4);
  doc.text(formatCurrency(sumPrincipal, currency), cols.unit, y + 5.4, { align: "right" });
  if (showGarage) {
    doc.text(formatCurrency(sumGarage, currency), cols.garage, y + 5.4, { align: "right" });
  }
  doc.text(formatCurrency(sumTotal, currency), cols.total, y + 5.4, { align: "right" });
  y += 11;
  guardWithin(page, y, "the payment schedule totals");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(
    `Maintenance Reserve (separate lump sum): ${formatCurrency(calculation.maintenanceAmount, currency)}${maintenanceMarker(snapshot)}`,
    14,
    y,
  );

  // Footers last, once the page count is known. The spread keeps its own label and
  // each continuation says which one it is, so a reader can tell where they are and
  // the document never claims to be 23 pages when it is 25.
  const total = continuationPages.length + 1;
  doc.setPage(firstPage);
  drawGeneratedFooter(doc, page, currentOfferRef.offer, brandColor, spreadLabel);
  continuationPages.forEach((pageNumber, index) => {
    doc.setPage(pageNumber);
    drawGeneratedFooter(
      doc,
      page,
      currentOfferRef.offer,
      brandColor,
      continuationLabel(spreadLabel, index + 2, total),
    );
  });
  doc.setPage(doc.getNumberOfPages());
}

// Mutable ref so the paginated table helper can stamp footers on overflow
// pages without threading the offer through every call.
const currentOfferRef: { offer: OfferRecord } = { offer: {} as OfferRecord };

/**
 * How many spreads this document actually prints. The 23 is the sequence's fixed
 * length, so a client copy with pages dropped must not claim to have 23 spreads.
 */
let printedSpreadTotal = 23;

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

export async function buildOfferPdfDocument(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
  options: OfferPdfOptions = {},
): Promise<jsPDF> {
  const emptyExportGaps = describeEmptyProposalExport(snapshot);
  if (emptyExportGaps) {
    throw new Error(
      `Cannot export this offer yet: the 23-page document would have no project content. ${emptyExportGaps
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
  currentOfferRef.offer = offer;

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
  const printedPlan = pagePlan.filter((entry) => {
    if (mode !== "client") return true;
    if (entry.kind === "studio_spread") {
      return slotHasSourcedContent(entry.slotKey, dossier as unknown as Record<string, unknown>, {
        projectLogoPath: readText(projectRecord, "project_logo_path") || null,
        masterPlanPath:
          readText(projectRecord, "master_plan_path") ||
          readText(projectRecord, "unnumbered_master_plan_path") ||
          null,
      });
    }
    // A brochure page that failed to load is not a page: drop it like any unsourced spread.
    if (entry.kind === "brochure") {
      return brochurePageSurvivesClientCopy(mode, Boolean(brochureImgs[entry.pageIndex]));
    }
    return true;
  });
  droppedSpreads = pagePlan.length - printedPlan.length;
  printedSpreadTotal = printedPlan.length;
  sequenceShrank = printedSpreadTotal !== pagePlan.length;

  printedPageNumbers.clear();
  for (const entry of printedPlan) {
    openPage();
    if (entry.kind === "studio_spread") {
      printedPageNumbers.set(entry.slotKey, doc.getNumberOfPages());
    }
    const spreadLabel = fullProposal
      ? `Spread ${printedPlan.indexOf(entry) + 1} / ${printedSpreadTotal}`
      : undefined;
    switch (entry.kind) {
      case "brochure": {
        const img = brochureImgs[entry.pageIndex];
        if (img) {
          drawFullBleedImage(doc, img, page);
        } else {
          doc.setFillColor(...SURFACE);
          doc.rect(0, 0, page.w, page.h, "F");
          doc.setFont("helvetica", "normal");
          doc.setFontSize(10);
          doc.setTextColor(...MUTED);
          doc.text("Brochure page could not be loaded.", page.w / 2, page.h / 2, {
            align: "center",
          });
        }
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
        break;
      case "summary_cover":
        drawSummaryCoverPage(doc, page, offer, snapshot, logoImg, brandColor, brandMutedText);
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

export async function downloadOfferPdf(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
): Promise<string> {
  const doc = await buildOfferPdfDocument(offer, snapshot, assetUrls);
  const unitSlug = snapshot.unit.code.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const clientSlug = offer.client_name.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "Client";
  const filename = `Offer-${unitSlug}-${clientSlug}.pdf`;
  doc.save(filename);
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
    doc.text(String(unit.bedrooms), M + 138, y + 4.9, { align: "right" });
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
