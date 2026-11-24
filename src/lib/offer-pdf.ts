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
import { buildPaymentSchedule, type OfferSnapshotInput, type OfferUnit } from "@/lib/offer-engine";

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

export async function buildOfferPdfDocument(
  offer: OfferRecord,
  snapshot: OfferSnapshotInput,
  assetUrls: Record<string, string>,
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });

  const projectName = readText(snapshot.project, "name") || "Property Offer";
  const developerName = readText(snapshot.project, "developer_name") || projectName;
  const location = readText(snapshot.project, "location");
  const currency = readText(snapshot.project, "currency") || "USD";
  const disclaimer = readText(snapshot.project, "disclaimer");
  const developerEmail = readText(snapshot.project, "developer_email");
  const developerPhone = readText(snapshot.project, "developer_phone");
  const masterPath = readText(snapshot.project, "master_plan_path");
  const logoPath = readText(snapshot.project, "logo_path");
  const floorPath = readText(snapshot.buildingType, "floor_plan_path");
  const buildingTypeName = readText(snapshot.buildingType, "name") || "Architectural unit layout";

  const brandColor = parseHexColor(readText(snapshot.project, "brand_color")) ?? DEFAULT_BRAND;
  const brandMutedText = mixWithWhite(brandColor, 0.72);
  const deliveryTint = mixWithWhite(brandColor, 0.91);

  // Preload visual assets cleanly in parallel (preserve lossless PNG for architectural floor plans & transparent logos)
  const brochurePaths = snapshot.includedBrochurePages.map((p) => readText(p, "image_path"));
  const [logoImg, masterImg, floorImg, ...brochureImgs] = await Promise.all([
    loadImageAsset(logoPath ? assetUrls[logoPath] : undefined, {
      preserveLossless: true,
      preserveAlpha: true,
    }),
    loadImageAsset(masterPath ? assetUrls[masterPath] : undefined),
    loadImageAsset(floorPath ? assetUrls[floorPath] : undefined, { preserveLossless: true }),
    ...brochurePaths.map((path) => loadImageAsset(path ? assetUrls[path] : undefined)),
  ]);

  // =========================================================================
  // PAGE 1: COVER & EXECUTIVE PROPOSAL SUMMARY
  // =========================================================================
  doc.setFillColor(...brandColor);
  doc.rect(0, 0, PAGE_W, 44, "F");

  let headerTextX = MARGIN;
  if (logoImg) {
    const sizedLogo = fitRect(logoImg.width, logoImg.height, 26, 24);
    const logoBoxY = (44 - sizedLogo.h) / 2;
    doc.setFillColor(...WHITE);
    doc.roundedRect(MARGIN - 1, logoBoxY - 1, sizedLogo.w + 2, sizedLogo.h + 2, 1.5, 1.5, "F");
    doc.addImage(logoImg.dataUrl, logoImg.format, MARGIN, logoBoxY, sizedLogo.w, sizedLogo.h);
    headerTextX = MARGIN + sizedLogo.w + 7;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...brandMutedText);
  doc.text("OFFICIAL UNIT PROPOSAL", headerTextX, 16);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16.5);
  doc.setTextColor(...WHITE);
  doc.text(developerName, headerTextX, 26, { maxWidth: 96 });

  if (location) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...brandMutedText);
    doc.text(location, headerTextX, 33, { maxWidth: 96 });
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...brandMutedText);
  doc.text(`Ref #${offer.id.slice(0, 8).toUpperCase()}`, PAGE_W - MARGIN, 16, { align: "right" });
  doc.text(`Issued ${formatDate(offer.offer_date)}`, PAGE_W - MARGIN, 24, { align: "right" });
  doc.text(`Valid until ${formatDate(offer.valid_until)}`, PAGE_W - MARGIN, 30, { align: "right" });
  const offerStatus = offer.status ?? "sent";
  if (offerStatus !== "sent") {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...WHITE);
    doc.text(`STATUS: ${offerStatus.toUpperCase()}`, PAGE_W - MARGIN, 36.5, { align: "right" });
  }

  let y = 58;
  doc.setFont("times", "bold");
  doc.setFontSize(26);
  doc.setTextColor(...INK);
  doc.text(projectName, MARGIN, y);
  y += 9;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  doc.setTextColor(...MUTED);
  doc.text(`Prepared exclusively for ${offer.client_name}`, MARGIN, y);
  y += 6;

  const clientContact = [offer.client_email, offer.client_phone].filter(Boolean).join("  ·  ");
  if (clientContact) {
    doc.setFontSize(9.5);
    doc.text(clientContact, MARGIN, y);
    y += 5;
  }
  y += 6;

  // Property summary box
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(MARGIN, y, CONTENT_W, 44, 2, 2, "FD");

  const colW = CONTENT_W / 4;
  const specRows: Array<[string, string]> = [
    ["Unit Code", snapshot.unit.code],
    ["Building", `Building ${snapshot.building.code}`],
    ["Floor / Door", `${snapshot.unit.floor || "—"} / ${snapshot.unit.unitNumber || "—"}`],
    ["Area / Layout", `${snapshot.unit.area} m² · ${snapshot.unit.bedrooms} bd`],
    ["Finishing", snapshot.unit.finishing || "Per specification"],
    ["Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
    ["Standard Price", formatCurrency(snapshot.unit.listPrice, currency)],
    [
      "Parking / Garage",
      snapshot.unit.garagePrice > 0
        ? formatCurrency(snapshot.unit.garagePrice, currency)
        : "Not included",
    ],
  ];

  specRows.forEach(([label, val], idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cellX = MARGIN + 5 + col * colW;
    const cellY = y + 9 + row * 19;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label, cellX, cellY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(val, cellX, cellY + 5.5, { maxWidth: colW - 7 });
  });

  y += 52;

  // Optional advisor note (guarded against overflowing footer)
  if (offer.note.trim()) {
    const noteLines = doc.splitTextToSize(offer.note.trim(), CONTENT_W - 10) as string[];
    const noteBoxH = Math.max(16, noteLines.length * 5 + 10);
    if (y + noteBoxH > PAGE_H - 36) {
      doc.addPage();
      drawHeaderBand(doc, "Advisor Note", `${projectName} · Unit ${snapshot.unit.code}`);
      y = 42;
    }
    doc.setDrawColor(...BORDER);
    doc.setFillColor(...WHITE);
    doc.roundedRect(MARGIN, y, CONTENT_W, noteBoxH, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...brandColor);
    doc.text("ADVISOR NOTE", MARGIN + 5, y + 6.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(noteLines, MARGIN + 5, y + 12);
    y += noteBoxH + 8;
  }

  // Decision-ready Payment Plan Comparison Table on Cover (with overflow pagination)
  const drawCoverOptionsHeader = (currY: number): number => {
    doc.setFillColor(...brandColor);
    doc.rect(MARGIN, currY, CONTENT_W, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...WHITE);
    doc.text("Payment Option", MARGIN + 3, currY + 5.3);
    doc.text("Disc.", MARGIN + 60, currY + 5.3, { align: "right" });
    doc.text("Down Payment", MARGIN + 92, currY + 5.3, { align: "right" });
    doc.text("At Delivery", MARGIN + 123, currY + 5.3, { align: "right" });
    doc.text("Unit + Garage", MARGIN + 154, currY + 5.3, { align: "right" });
    doc.text("Maint.", MARGIN + CONTENT_W - 3, currY + 5.3, { align: "right" });
    return currY + 8;
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text("Included Payment Options", MARGIN, y);
  y += 4;
  y = drawCoverOptionsHeader(y);

  for (const { plan, calculation } of snapshot.plans) {
    if (y > PAGE_H - 54) {
      doc.addPage();
      drawHeaderBand(
        doc,
        "Included Payment Options (continued)",
        `${projectName} · Unit ${snapshot.unit.code}`,
      );
      y = drawCoverOptionsHeader(42);
    }

    const firstInst = calculation.installments[0];
    const deliveryInst = calculation.installments.find((item) => item.deliveryMilestone);
    const totalWithGarage = calculation.planPrice + calculation.garagePrice;

    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.rect(MARGIN, y, CONTENT_W, 10.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    doc.setTextColor(...INK);
    doc.text(plan.name, MARGIN + 3, y + 4.8, { maxWidth: 46 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`${calculation.installments.length} installments`, MARGIN + 3, y + 8.8);

    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(`${plan.discountPercent}%`, MARGIN + 60, y + 6.2, { align: "right" });
    doc.text(
      firstInst ? formatCurrency(firstInst.totalAmount, currency) : "—",
      MARGIN + 92,
      y + 6.2,
      { align: "right" },
    );
    doc.text(
      deliveryInst ? formatCurrency(deliveryInst.totalAmount, currency) : "—",
      MARGIN + 123,
      y + 6.2,
      { align: "right" },
    );
    doc.setFont("helvetica", "bold");
    doc.text(formatCurrency(totalWithGarage, currency), MARGIN + 154, y + 6.2, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(
      formatCurrency(calculation.maintenanceAmount, currency),
      MARGIN + CONTENT_W - 3,
      y + 6.2,
      { align: "right" },
    );
    y += 10.5;
  }

  // Cover bottom advisor card (place on current cover page if space permits, else cleanly pinned)
  const advisorY = Math.max(y + 8, PAGE_H - 44);
  if (advisorY <= PAGE_H - 22) {
    doc.setDrawColor(...BORDER);
    doc.line(MARGIN, advisorY, PAGE_W - MARGIN, advisorY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text("Sales Advisor", MARGIN, advisorY + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(offer.agent_name || "Sales Representative", MARGIN, advisorY + 11.5);
    if (offer.agent_contact) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(offer.agent_contact, MARGIN, advisorY + 16.5);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text("Developer Office", PAGE_W / 2 + 8, advisorY + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(developerName, PAGE_W / 2 + 8, advisorY + 11.5);
    const devContact = [developerEmail, developerPhone].filter(Boolean).join("  ·  ");
    if (devContact) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(devContact, PAGE_W / 2 + 8, advisorY + 16.5, { maxWidth: CONTENT_W / 2 - 8 });
    }
  }

  // =========================================================================
  // BROCHURE PAGES (if included)
  // =========================================================================
  brochureImgs.forEach((img, idx) => {
    if (!img) return;
    doc.addPage();
    const pageMeta = snapshot.includedBrochurePages[idx];
    const pageTag = readText(pageMeta ?? null, "page_type") || "overview";
    drawHeaderBand(doc, `${projectName} · Brochure`, `Section: ${pageTag}`);
    const maxW = CONTENT_W;
    const maxH = PAGE_H - 60;
    const sized = fitRect(img.width, img.height, maxW, maxH);
    const drawX = MARGIN + (maxW - sized.w) / 2;
    const drawY = 40 + (maxH - sized.h) / 2;
    doc.addImage(img.dataUrl, img.format, drawX, drawY, sized.w, sized.h);
  });

  // =========================================================================
  // MASTER PLAN & LOCATION PAGE
  // =========================================================================
  doc.addPage();
  drawHeaderBand(
    doc,
    "Site Location & Unit Specifications",
    `Building ${snapshot.building.code}  ·  Unit ${snapshot.unit.code}`,
  );

  let mapBottomY = 42;
  if (masterImg) {
    const maxMapW = CONTENT_W;
    const maxMapH = 162;
    const sized = fitRect(masterImg.width, masterImg.height, maxMapW, maxMapH);
    const mapX = MARGIN + (maxMapW - sized.w) / 2;
    const mapY = 40;
    doc.setDrawColor(...BORDER);
    doc.rect(mapX - 0.5, mapY - 0.5, sized.w + 1, sized.h + 1);
    doc.addImage(masterImg.dataUrl, masterImg.format, mapX, mapY, sized.w, sized.h);

    if (snapshot.building.master_plan_x !== null && snapshot.building.master_plan_y !== null) {
      const pinX = mapX + (snapshot.building.master_plan_x / 100) * sized.w;
      const pinY = mapY + (snapshot.building.master_plan_y / 100) * sized.h;
      doc.setFillColor(...WHITE);
      doc.circle(pinX, pinY, 5.4, "F");
      doc.setFillColor(...brandColor);
      doc.circle(pinX, pinY, 4.4, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...WHITE);
      doc.text(snapshot.building.code, pinX, pinY + 1.1, { align: "center" });
    }
    mapBottomY = mapY + sized.h + 10;
  } else {
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(MARGIN, 42, CONTENT_W, 80, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    doc.text("Master site plan image not attached.", PAGE_W / 2, 82, { align: "center" });
    mapBottomY = 132;
  }

  // Unit Spec Details below master plan
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(MARGIN, mapBottomY, CONTENT_W, 38, 2, 2, "FD");
  const detailItems: Array<[string, string]> = [
    ["Unit Code", snapshot.unit.code],
    ["Building", `Building ${snapshot.building.code}`],
    ["Floor", snapshot.unit.floor || "—"],
    ["Door Number", snapshot.unit.unitNumber || "—"],
    ["Total Area", `${snapshot.unit.area} m²`],
    ["Bedrooms", String(snapshot.unit.bedrooms)],
    ["Finishing", snapshot.unit.finishing || "—"],
    ["Estimated Delivery", snapshot.unit.deliveryPeriod || "To be confirmed"],
  ];
  detailItems.forEach(([label, val], idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cellX = MARGIN + 5 + col * colW;
    const cellY = mapBottomY + 8 + row * 17;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label, cellX, cellY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(val, cellX, cellY + 5, { maxWidth: colW - 7 });
  });

  // =========================================================================
  // ARCHITECTURAL FLOOR PLAN PAGE (lossless PNG)
  // =========================================================================
  doc.addPage();
  drawHeaderBand(
    doc,
    "Architectural Floor Plan",
    `${buildingTypeName}  ·  ${snapshot.unit.area} m²`,
  );
  if (floorImg) {
    const maxW = CONTENT_W;
    const maxH = PAGE_H - 70;
    const sized = fitRect(floorImg.width, floorImg.height, maxW, maxH);
    const drawX = MARGIN + (maxW - sized.w) / 2;
    const drawY = 42 + (maxH - sized.h) / 2;
    doc.setDrawColor(...BORDER);
    doc.rect(drawX - 0.5, drawY - 0.5, sized.w + 1, sized.h + 1);
    doc.addImage(floorImg.dataUrl, floorImg.format, drawX, drawY, sized.w, sized.h);
  } else {
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(MARGIN, 46, CONTENT_W, 120, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    doc.text("No floor plan drawing was attached for this building type.", PAGE_W / 2, 106, {
      align: "center",
    });
  }

  // =========================================================================
  // PAYMENT SCHEDULE PAGES (auto-paginated)
  // =========================================================================
  doc.addPage();
  drawHeaderBand(doc, "Payment Schedules", `Unit ${snapshot.unit.code}  ·  Currency: ${currency}`);
  let sy = 42;

  const drawScheduleTableHeader = (currY: number): number => {
    doc.setFillColor(...brandColor);
    doc.rect(MARGIN, currY, CONTENT_W, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...WHITE);
    doc.text("#", MARGIN + 3, currY + 5);
    doc.text("Installment", MARGIN + 12, currY + 5);
    doc.text("Due Date", MARGIN + 78, currY + 5);
    doc.text("Share", MARGIN + 106, currY + 5, { align: "right" });
    doc.text("Unit Payment", MARGIN + 134, currY + 5, { align: "right" });
    doc.text("Garage", MARGIN + 157, currY + 5, { align: "right" });
    doc.text("Total", MARGIN + CONTENT_W - 3, currY + 5, { align: "right" });
    return currY + 7.5;
  };

  for (const { plan, calculation } of snapshot.plans) {
    if (sy > PAGE_H - 55) {
      doc.addPage();
      drawHeaderBand(doc, "Payment Schedules (continued)", `Unit ${snapshot.unit.code}`);
      sy = 42;
    }

    // Plan header strip
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(MARGIN, sy, CONTENT_W, 11, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(plan.name, MARGIN + 3.5, sy + 7);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(
      `${plan.discountPercent}% discount  ·  Discounted Unit Price: ${formatCurrency(calculation.planPrice, currency)}`,
      MARGIN + CONTENT_W - 3.5,
      sy + 7,
      { align: "right" },
    );
    sy += 12.5;

    sy = drawScheduleTableHeader(sy);

    for (const row of calculation.installments) {
      if (sy > PAGE_H - 28) {
        doc.addPage();
        drawHeaderBand(
          doc,
          `Payment Schedule · ${plan.name}`,
          `Unit ${snapshot.unit.code} (continued)`,
        );
        sy = 42;
        sy = drawScheduleTableHeader(sy);
      }

      if (row.deliveryMilestone) {
        doc.setFillColor(...deliveryTint);
      } else {
        doc.setFillColor(...WHITE);
      }
      doc.setDrawColor(...BORDER);
      doc.rect(MARGIN, sy, CONTENT_W, 7, "FD");

      doc.setFont("helvetica", row.deliveryMilestone ? "bold" : "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...INK);
      doc.text(String(row.number), MARGIN + 3, sy + 4.8);
      const labelText = row.deliveryMilestone ? `${row.label} (Delivery)` : row.label;
      doc.text(labelText, MARGIN + 12, sy + 4.8, { maxWidth: 63 });
      doc.setTextColor(...MUTED);
      doc.text(formatDate(row.date), MARGIN + 78, sy + 4.8);
      doc.setTextColor(...INK);
      doc.text(`${row.percentage.toFixed(2)}%`, MARGIN + 106, sy + 4.8, { align: "right" });
      doc.text(formatCurrency(row.amount, currency), MARGIN + 134, sy + 4.8, { align: "right" });
      doc.text(
        row.garageAmount > 0 ? formatCurrency(row.garageAmount, currency) : "—",
        MARGIN + 157,
        sy + 4.8,
        { align: "right" },
      );
      doc.setFont("helvetica", "bold");
      doc.text(formatCurrency(row.totalAmount, currency), MARGIN + CONTENT_W - 3, sy + 4.8, {
        align: "right",
      });
      sy += 7;
    }

    const sumPrincipal = calculation.installments.reduce((s, r) => s + r.amount, 0);
    const sumGarage = calculation.installments.reduce((s, r) => s + r.garageAmount, 0);
    const sumTotal = calculation.installments.reduce((s, r) => s + r.totalAmount, 0);

    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...BORDER);
    doc.rect(MARGIN, sy, CONTENT_W, 8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text("Schedule Total", MARGIN + 12, sy + 5.4);
    doc.text(formatCurrency(sumPrincipal, currency), MARGIN + 134, sy + 5.4, { align: "right" });
    doc.text(formatCurrency(sumGarage, currency), MARGIN + 157, sy + 5.4, { align: "right" });
    doc.text(formatCurrency(sumTotal, currency), MARGIN + CONTENT_W - 3, sy + 5.4, {
      align: "right",
    });
    sy += 11;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(
      `Maintenance Reserve (separate lump sum): ${formatCurrency(calculation.maintenanceAmount, currency)}`,
      MARGIN,
      sy,
    );
    sy += 10;
  }

  // =========================================================================
  // FINAL PAGE: TERMS, LEGAL DISCLAIMER & SIGN-OFF
  // =========================================================================
  doc.addPage();
  drawHeaderBand(doc, "Important Information & Terms", `${developerName}  ·  ${projectName}`);

  let ty = 44;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text("Legal Disclaimer & Conditions", MARGIN, ty);
  ty += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED);
  const disclaimerText =
    disclaimer ||
    "All prices, unit specifications, and installment schedules in this proposal are subject to final contract confirmation.";
  const disclaimerLines = doc.splitTextToSize(disclaimerText, CONTENT_W) as string[];
  doc.text(disclaimerLines, MARGIN, ty);
  ty += disclaimerLines.length * 5 + 14;

  // Contact boxes
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(MARGIN, ty, CONTENT_W / 2 - 4, 38, 2, 2, "FD");
  doc.roundedRect(MARGIN + CONTENT_W / 2 + 4, ty, CONTENT_W / 2 - 4, 38, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...brandColor);
  doc.text("DEVELOPER OFFICE", MARGIN + 5, ty + 8);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(developerName, MARGIN + 5, ty + 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  if (developerEmail) doc.text(developerEmail, MARGIN + 5, ty + 22);
  if (developerPhone) doc.text(developerPhone, MARGIN + 5, ty + 28);

  const rightX = MARGIN + CONTENT_W / 2 + 9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...brandColor);
  doc.text("SALES ADVISOR", rightX, ty + 8);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(offer.agent_name || "Sales Representative", rightX, ty + 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  if (offer.agent_contact) doc.text(offer.agent_contact, rightX, ty + 22);
  doc.text(`Valid through ${formatDate(offer.valid_until)}`, rightX, ty + 28);

  stampRunningHeadersAndFooters(
    doc,
    projectName,
    snapshot.unit.code,
    offer.client_name,
    offer.offer_date,
  );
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
