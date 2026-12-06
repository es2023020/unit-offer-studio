import { jsPDF } from "jspdf";

import {
  formatCurrency,
  formatDate,
  type Building,
  type BuildingType,
  type OfferRecord,
  type PlanRecord,
  type Project,
  type Unit,
} from "@/lib/app-data";
import {
  buildPaymentSchedule,
  type OfferSnapshotInput,
  type OfferUnit,
  type PaymentCalculation,
  type PaymentPlan,
} from "@/lib/offer-engine";
import { buildOfferPagePlan } from "@/lib/proposal-sequence";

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

function drawGeneratedFooter(
  doc: jsPDF,
  page: PageFormat,
  offer: OfferRecord,
  brandColor: RgbTuple,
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
  doc.text(parts.join("   ·   "), page.w / 2, page.h - 7.5, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...brandColor);
  doc.text("UNIT OFFER", 14, page.h - 7.5);
}

function drawSpreadTitle(doc: jsPDF, page: PageFormat, title: string, subtitle: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(title, 14, 16);
  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text(subtitle, 14, 22);
  }
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.line(14, 26, page.w - 14, 26);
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
  items.forEach(([label, val], idx) => {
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
      ["Finishing", snapshot.unit.finishing || "Per specification"],
      ["Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
      ["Standard Price", formatCurrency(snapshot.unit.listPrice, currency)],
    ],
    19,
    boxY + 9,
    page.w - 38,
    3,
  );
}

function drawUnitMasterPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  masterImg: LoadedImage | null,
  brandColor: RgbTuple,
) {
  const projectName = readText(snapshot.project, "name") || "Property Offer";
  drawSpreadTitle(
    doc,
    page,
    "Your Unit on the Master Plan",
    `${projectName} · Building ${snapshot.building.code} · Unit ${snapshot.unit.code}`,
  );

  const imageW = page.w * 0.62;
  const imageH = page.h - 46;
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
  } else {
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(imageX, imageY, imageW, imageH * 0.6, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    doc.text("Master site plan image not attached.", imageX + imageW / 2, imageY + imageH * 0.3, {
      align: "center",
    });
  }

  // Unit callout panel on the right half.
  const panelX = page.w * 0.68;
  const panelW = page.w - 14 - panelX;
  const panelY = 40;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(panelX, panelY, panelW, 86, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("UNIT CALLOUT", panelX + 5, panelY + 8);
  doc.setFont("times", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...INK);
  doc.text(snapshot.unit.code, panelX + 5, panelY + 19);
  drawSpecCells(
    doc,
    [
      ["Floor", snapshot.unit.floor || "—"],
      ["Door Number", snapshot.unit.unitNumber || "—"],
      ["Total Area", `${snapshot.unit.area} m²`],
      ["Bedrooms", String(snapshot.unit.bedrooms)],
      ["Finishing", snapshot.unit.finishing || "—"],
      ["Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
    ],
    panelX + 5,
    panelY + 30,
    panelW - 10,
    2,
  );

  if (pinPoint) {
    const anchorX = panelX;
    const anchorY = panelY + 12;
    doc.setDrawColor(...brandColor);
    doc.setLineWidth(0.6);
    doc.line(pinPoint.x, pinPoint.y, anchorX, anchorY);
    doc.setFillColor(...WHITE);
    doc.circle(pinPoint.x, pinPoint.y, 5.6, "F");
    doc.setFillColor(...brandColor);
    doc.circle(pinPoint.x, pinPoint.y, 4.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...WHITE);
    doc.text(snapshot.building.code, pinPoint.x, pinPoint.y + 1.1, { align: "center" });
  }
}

function drawFloorPlanPage(
  doc: jsPDF,
  page: PageFormat,
  snapshot: OfferSnapshotInput,
  floorImg: LoadedImage | null,
  brandColor: RgbTuple,
) {
  const buildingTypeName = readText(snapshot.buildingType, "name") || "Architectural unit layout";
  drawSpreadTitle(
    doc,
    page,
    "Floor Plan",
    `${buildingTypeName} · Unit ${snapshot.unit.code} · ${snapshot.unit.area} m²`,
  );

  const imageW = page.w * 0.62;
  const imageH = page.h - 46;
  if (floorImg) {
    const sized = fitRect(floorImg.width, floorImg.height, imageW, imageH);
    const drawX = 14 + (imageW - sized.w) / 2;
    const drawY = 32 + (imageH - sized.h) / 2;
    doc.setDrawColor(...BORDER);
    doc.rect(drawX - 0.5, drawY - 0.5, sized.w + 1, sized.h + 1);
    doc.addImage(floorImg.dataUrl, floorImg.format, drawX, drawY, sized.w, sized.h);
  } else {
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(14, 36, imageW, imageH * 0.6, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    doc.text(
      "No floor plan drawing was attached for this building type.",
      14 + imageW / 2,
      36 + imageH * 0.3,
      { align: "center" },
    );
  }

  // Spec table on the right half, from the building-type specifications.
  const panelX = page.w * 0.68;
  const panelW = page.w - 14 - panelX;
  let ty = 38;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("SPECIFICATIONS", panelX, ty);
  ty += 5;

  const specs = Array.isArray(snapshot.buildingType?.["specifications"])
    ? (snapshot.buildingType["specifications"] as Array<Record<string, unknown>>)
    : [];
  const rows: Array<[string, string, string]> = specs.map((spec) => [
    String(spec["floor"] ?? "—"),
    spec["area"] !== undefined ? `${spec["area"]} m²` : "—",
    spec["bedrooms"] !== undefined ? String(spec["bedrooms"]) : "—",
  ]);
  if (!rows.length) {
    rows.push([
      snapshot.unit.floor || "Typical",
      `${snapshot.unit.area} m²`,
      String(snapshot.unit.bedrooms),
    ]);
  }

  const colX = [panelX, panelX + panelW * 0.4, panelX + panelW * 0.72];
  doc.setFillColor(...brandColor);
  doc.rect(panelX, ty, panelW, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...WHITE);
  doc.text("Floor", colX[0]! + 2, ty + 4.8);
  doc.text("Area", colX[1]! + 2, ty + 4.8);
  doc.text("Beds", colX[2]! + 2, ty + 4.8);
  ty += 7;
  rows.slice(0, 12).forEach((row) => {
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.rect(panelX, ty, panelW, 7, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(row[0], colX[0]! + 2, ty + 4.8, { maxWidth: panelW * 0.38 });
    doc.text(row[1], colX[1]! + 2, ty + 4.8);
    doc.text(row[2], colX[2]! + 2, ty + 4.8);
    ty += 7;
  });

  ty += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...brandColor);
  doc.text("THIS UNIT", panelX, ty);
  ty += 6;
  drawSpecCells(
    doc,
    [
      ["Unit", snapshot.unit.code],
      ["Finishing", snapshot.unit.finishing || "—"],
      ["Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
    ],
    panelX,
    ty,
    panelW,
    1,
  );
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
) {
  const currency = readText(snapshot.project, "currency") || "USD";
  const subtitle =
    label === "A"
      ? "Longer payment schedule"
      : label === "B"
        ? "Shorter payment schedule"
        : "Additional payment schedule";
  drawSpreadTitle(
    doc,
    page,
    `Payment Plan ${label} · ${plan.name}`,
    `${subtitle} · Unit ${snapshot.unit.code}`,
  );

  let y = 32;
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.rect(14, y, page.w - 28, 11, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text(plan.name, 17, y + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(
    `${plan.discountPercent}% discount  ·  Discounted Unit Price: ${formatCurrency(calculation.planPrice, currency)}  ·  ${calculation.installments.length} installments`,
    page.w - 17,
    y + 7,
    { align: "right" },
  );
  y += 13;

  const tableW = page.w - 28;
  const cols = {
    num: 16,
    label: 24,
    date: page.w * 0.42,
    share: page.w * 0.55,
    unit: page.w * 0.68,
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
    doc.text("Garage", cols.garage, currY + 5, { align: "right" });
    doc.text("Total", cols.total, currY + 5, { align: "right" });
    return currY + 7.5;
  };

  y = drawTableHeader(y);
  for (const row of calculation.installments) {
    if (y > page.h - 26) {
      drawGeneratedFooter(doc, page, currentOfferRef.offer, brandColor);
      doc.addPage([page.w, page.h], page.w >= page.h ? "landscape" : "portrait");
      drawSpreadTitle(
        doc,
        page,
        `Payment Plan ${label} · ${plan.name} (continued)`,
        `Unit ${snapshot.unit.code}`,
      );
      y = drawTableHeader(32);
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
    doc.text(String(row.number), cols.num, y + 4.8);
    const labelText = row.deliveryMilestone ? `${row.label} (Delivery)` : row.label;
    doc.text(labelText, cols.label, y + 4.8, { maxWidth: cols.date - cols.label - 4 });
    doc.setTextColor(...MUTED);
    doc.text(formatDate(row.date), cols.date, y + 4.8);
    doc.setTextColor(...INK);
    doc.text(`${row.percentage.toFixed(2)}%`, cols.share, y + 4.8, { align: "right" });
    doc.text(formatCurrency(row.amount, currency), cols.unit, y + 4.8, { align: "right" });
    doc.text(
      row.garageAmount > 0 ? formatCurrency(row.garageAmount, currency) : "—",
      cols.garage,
      y + 4.8,
      { align: "right" },
    );
    doc.setFont("helvetica", "bold");
    doc.text(formatCurrency(row.totalAmount, currency), cols.total, y + 4.8, { align: "right" });
    y += 7;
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
  doc.text(formatCurrency(sumGarage, currency), cols.garage, y + 5.4, { align: "right" });
  doc.text(formatCurrency(sumTotal, currency), cols.total, y + 5.4, { align: "right" });
  y += 11;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(
    `Maintenance Reserve (separate lump sum): ${formatCurrency(calculation.maintenanceAmount, currency)}`,
    14,
    y,
  );
}

// Mutable ref so the paginated table helper can stamp footers on overflow
// pages without threading the offer through every call.
const currentOfferRef: { offer: OfferRecord } = { offer: {} as OfferRecord };

export async function buildOfferPdfDocument(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
  options: OfferPdfOptions = {},
): Promise<jsPDF> {
  const loadImage =
    options.imageLoader ??
    ((src: string | undefined, opts: { preserveLossless?: boolean; preserveAlpha?: boolean }) =>
      loadImageAsset(src, opts));

  const currency = readText(snapshot.project, "currency") || "USD";
  void currency;
  const brandColor = parseHexColor(readText(snapshot.project, "brand_color")) ?? DEFAULT_BRAND;
  const brandMutedText = mixWithWhite(brandColor, 0.72);
  const deliveryTint = mixWithWhite(brandColor, 0.91);

  const masterPath = readText(snapshot.project, "master_plan_path");
  const logoPath = readText(snapshot.project, "logo_path");
  const unitFloorPath = (snapshot.unit as unknown as Record<string, unknown>)["floor_plan_path"];
  const floorPath =
    readText(snapshot.buildingType, "floor_plan_path") ||
    (typeof unitFloorPath === "string" ? unitFloorPath : "");

  const brochurePaths = snapshot.includedBrochurePages.map((p) => readText(p, "image_path"));
  const [logoImg, masterImg, floorImg, ...brochureImgs] = await Promise.all([
    loadImage(logoPath ? assetUrls[logoPath] : undefined, {
      preserveLossless: true,
      preserveAlpha: true,
    }),
    loadImage(masterPath ? assetUrls[masterPath] : undefined, {}),
    loadImage(floorPath ? assetUrls[floorPath] : undefined, { preserveLossless: true }),
    ...brochurePaths.map((path) => loadImage(path ? assetUrls[path] : undefined, {})),
  ]);

  const pagePlan = buildOfferPagePlan(snapshot.includedBrochurePages, snapshot.plans);
  const page = resolvePageFormat(brochureImgs);
  const orientation = page.w >= page.h ? "landscape" : "portrait";

  const doc = new jsPDF({ orientation, unit: "mm", format: [page.w, page.h], compress: true });
  currentOfferRef.offer = offer;

  let firstPage = true;
  const openPage = () => {
    if (firstPage) {
      firstPage = false;
    } else {
      doc.addPage([page.w, page.h], orientation);
    }
  };

  for (const entry of pagePlan) {
    openPage();
    switch (entry.kind) {
      case "brochure": {
        const img = brochureImgs[entry.pageIndex];
        if (img) {
          drawFullBleedImage(doc, img, page);
        } else {
          // Slot had no loadable image: leave a clean branded placeholder.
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
      case "summary_cover":
        drawSummaryCoverPage(doc, page, offer, snapshot, logoImg, brandColor, brandMutedText);
        break;
      case "unit_master_plan":
        drawUnitMasterPlanPage(doc, page, snapshot, masterImg, brandColor);
        drawGeneratedFooter(doc, page, offer, brandColor);
        break;
      case "floor_plan":
        drawFloorPlanPage(doc, page, snapshot, floorImg, brandColor);
        drawGeneratedFooter(doc, page, offer, brandColor);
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
          );
          drawGeneratedFooter(doc, page, offer, brandColor);
        }
        break;
      }
    }
  }

  return doc;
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
