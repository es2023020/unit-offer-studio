/**
 * The design system for the offer document.
 *
 * Every page of the proposal - the developer's brochure spreads, the studio's own
 * editorial spreads, and the pages generated per unit and per offer - is set from
 * these tokens, so the document reads as one piece of print rather than a brochure
 * with app pages stapled to the back.
 *
 * The rules it encodes:
 *
 * - One page size. A4 landscape, 297 x 210 mm. The brochure pages are letterboxed
 *   into it. The size used to follow whichever brochure image loaded first, so two
 *   offers from the same developer could print at different sizes.
 * - One typeface, four weights. Lato, embedded, so the document looks the same on a
 *   machine that has never installed a font.
 * - One ink. Headlines and figures are near-black, body copy is a soft charcoal, and
 *   labels are a muted grey. The only strong colour is the project's own brand colour,
 *   used for rules, table headers and figures that must be found at a glance.
 * - Hairlines, not boxes. Structure comes from 0.25 mm rules and space, not from
 *   rounded rectangles with grey fills.
 */

import type { jsPDF } from "jspdf";

export type Rgb = [number, number, number];

/** A4 landscape. Everything in this file is millimetres. */
export const PAGE = {
  w: 297,
  h: 210,
  /** Outer margin on all four sides. */
  margin: 18,
  /** Baseline of the running head. */
  masthead: 15,
  /** The hairline under the running head. */
  rule: 19.5,
  /** First baseline a page's content may use. */
  contentTop: 30,
  /** The hairline above the running foot. */
  footerRule: 192,
  /** Baseline of the running foot. */
  footerBaseline: 197,
  /** The lowest baseline content may sit on, leaving the footer its own band. */
  contentBottom: 188,
  /** Column gutter. */
  gutter: 8,
} as const;

export const CONTENT_W = PAGE.w - PAGE.margin * 2;
export const CONTENT_H = PAGE.contentBottom - PAGE.contentTop;

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

export function hexToRgb(hex: string | null | undefined): Rgb | null {
  if (!hex) return null;
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

/** `weightOfB` = 0 returns a, 1 returns b. */
export function mix(a: Rgb, b: Rgb, weightOfB: number): Rgb {
  const w = Math.max(0, Math.min(1, weightOfB));
  return [
    Math.round(a[0] * (1 - w) + b[0] * w),
    Math.round(a[1] * (1 - w) + b[1] * w),
    Math.round(a[2] * (1 - w) + b[2] * w),
  ];
}

export function tint(color: Rgb, weightWhite: number): Rgb {
  return mix(color, WHITE, weightWhite);
}

export function shade(color: Rgb, weightBlack: number): Rgb {
  return mix(color, BLACK, weightBlack);
}

/** Perceived lightness, for choosing readable text over a filled block. */
export function luminance(color: Rgb): number {
  return (0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2]) / 255;
}

/** Ink that stays readable on a filled block. */
export function onColor(color: Rgb): Rgb {
  return luminance(color) > 0.62 ? [26, 30, 29] : WHITE;
}

export type Theme = {
  page: typeof PAGE;
  color: {
    /** Headlines, figures, unit codes. */
    ink: Rgb;
    /** Running body copy. */
    body: Rgb;
    /** Labels, captions, footnotes. */
    muted: Rgb;
    /** Hairlines. */
    rule: Rgb;
    /** A stronger hairline, for table headers and the masthead. */
    ruleStrong: Rgb;
    paper: Rgb;
    /** The very light wash behind summary blocks. */
    tint: Rgb;
    /** The project's own colour. */
    brand: Rgb;
    /** Its darker companion, for full-bleed fields. */
    brandDeep: Rgb;
    /** Its pale companion, for bands and selected rows. */
    brandSoft: Rgb;
    white: Rgb;
  };
  font: {
    /** Running text. */
    text: string;
    /** Display sizes: the cover, section headlines. */
    light: string;
    bold: string;
    italic: string;
    /** True once the embedded typeface is registered. */
    ready: boolean;
  };
  /** Point sizes. */
  size: {
    display: number;
    h1: number;
    h2: number;
    h3: number;
    lead: number;
    body: number;
    small: number;
    micro: number;
    eyebrow: number;
  };
};

const DEFAULT_BRAND: Rgb = [26, 60, 52];

export function createTheme(brandHex?: string | null, accentHex?: string | null): Theme {
  const brand = hexToRgb(brandHex) ?? DEFAULT_BRAND;
  const accent = hexToRgb(accentHex);
  return {
    page: PAGE,
    color: {
      ink: [22, 27, 26],
      body: [48, 56, 54],
      muted: [112, 122, 118],
      rule: [219, 225, 221],
      ruleStrong: [176, 186, 181],
      paper: WHITE,
      tint: [244, 246, 244],
      brand,
      brandDeep: shade(brand, 0.28),
      brandSoft: tint(accent ?? brand, 0.9),
      white: WHITE,
    },
    font: {
      text: "helvetica",
      light: "helvetica",
      bold: "helvetica",
      italic: "helvetica",
      ready: false,
    },
    size: {
      display: 40,
      h1: 21,
      h2: 13,
      h3: 9.6,
      lead: 10.4,
      body: 9.2,
      small: 8,
      micro: 6.8,
      eyebrow: 6.8,
    },
  };
}

const FONT_FILES = {
  regular: "Lato-Regular.ttf",
  bold: "Lato-Bold.ttf",
  italic: "Lato-Italic.ttf",
  light: "Lato-Light.ttf",
} as const;

let fontsRegistered = false;

/**
 * Register the embedded typeface on this document.
 *
 * Falls back to the built-in Helvetica when the font data cannot be loaded, so a
 * failure here degrades the typeface and never the document: the export still runs,
 * the footer assertion still holds, and nothing silently disappears.
 */
export async function registerPdfFonts(doc: jsPDF, theme: Theme): Promise<boolean> {
  if (fontsRegistered) {
    theme.font = {
      text: "Lato",
      light: "Lato Light",
      bold: "Lato",
      italic: "Lato",
      ready: true,
    };
    return true;
  }
  try {
    const { PDF_FONT_DATA } = await import("@/lib/pdf-font-data");
    doc.addFileToVFS(FONT_FILES.regular, PDF_FONT_DATA.regular);
    doc.addFileToVFS(FONT_FILES.bold, PDF_FONT_DATA.bold);
    doc.addFileToVFS(FONT_FILES.italic, PDF_FONT_DATA.italic);
    doc.addFileToVFS(FONT_FILES.light, PDF_FONT_DATA.light);
    doc.addFont(FONT_FILES.regular, "Lato", "normal");
    doc.addFont(FONT_FILES.bold, "Lato", "bold");
    doc.addFont(FONT_FILES.italic, "Lato", "italic");
    doc.addFont(FONT_FILES.light, "Lato Light", "normal");
    fontsRegistered = true;
    theme.font = {
      text: "Lato",
      light: "Lato Light",
      bold: "Lato",
      italic: "Lato",
      ready: true,
    };
    return true;
  } catch {
    return false;
  }
}

export type FontRole = "text" | "bold" | "italic" | "light";

export function useFont(doc: jsPDF, theme: Theme, role: FontRole, size: number): void {
  switch (role) {
    case "light":
      doc.setFont(theme.font.light, "normal");
      break;
    case "bold":
      doc.setFont(theme.font.bold, "bold");
      break;
    case "italic":
      doc.setFont(theme.font.italic, "italic");
      break;
    default:
      doc.setFont(theme.font.text, "normal");
      break;
  }
  doc.setFontSize(size);
}

/** Points to millimetres. */
const PT = 0.3528;

/** Width of a line, including the tracking the PDF applies between characters. */
export function trackedWidth(doc: jsPDF, text: string, charSpace = 0): number {
  const base = doc.getTextWidth(text);
  if (!charSpace || text.length < 2) return base;
  return base + text.length * charSpace * PT;
}

/**
 * Small caps with open tracking: the document's label voice.
 *
 * Tracked text cannot use jsPDF's own right alignment (it measures without the
 * tracking), so the width is computed here and the origin moved by hand.
 */
export function tracked(
  doc: jsPDF,
  theme: Theme,
  text: string,
  x: number,
  y: number,
  options: {
    size?: number | undefined;
    color?: Rgb | undefined;
    charSpace?: number | undefined;
    align?: "left" | "right" | "center" | undefined;
    role?: FontRole | undefined;
    maxWidth?: number | undefined;
  } = {},
): void {
  const size = options.size ?? theme.size.eyebrow;
  const charSpace = options.charSpace ?? size * 0.13;
  useFont(doc, theme, options.role ?? "bold", size);
  doc.setTextColor(...(options.color ?? theme.color.muted));
  let line = text.toUpperCase();
  if (options.maxWidth != null) {
    while (line.length > 1 && trackedWidth(doc, line, charSpace) > options.maxWidth) {
      line = line.slice(0, -1);
    }
  }
  const width = trackedWidth(doc, line, charSpace);
  const align = options.align ?? "left";
  const originX = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
  doc.text(line, originX, y, { charSpace: charSpace * PT });
}

/** A hairline. The document's main structural device. */
export function hairline(
  doc: jsPDF,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: Rgb,
  width = 0.25,
): void {
  doc.setDrawColor(...color);
  doc.setLineWidth(width);
  doc.line(x1, y1, x2, y2);
}

/** A filled block with no stroke. */
export function fill(doc: jsPDF, x: number, y: number, w: number, h: number, color: Rgb): void {
  doc.setFillColor(...color);
  doc.rect(x, y, w, h, "F");
}

/**
 * A paragraph set line by line at a fixed leading.
 *
 * Returns the baseline of its last line, so the caller can keep stacking blocks
 * without measuring the same text twice.
 */
export function paragraph(
  doc: jsPDF,
  theme: Theme,
  text: string,
  x: number,
  y: number,
  width: number,
  options: {
    size?: number | undefined;
    role?: FontRole | undefined;
    color?: Rgb | undefined;
    leading?: number;
    align?: "left" | "right" | "center" | "justify" | undefined;
    maxLines?: number;
  } = {},
): number {
  const size = options.size ?? theme.size.body;
  useFont(doc, theme, options.role ?? "text", size);
  doc.setTextColor(...(options.color ?? theme.color.body));
  const leading = options.leading ?? size * PT * 1.55;
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return y - leading;
  let lines = doc.splitTextToSize(clean, width) as string[];
  if (options.maxLines && lines.length > options.maxLines) {
    lines = lines.slice(0, options.maxLines);
    lines[lines.length - 1] = `${lines[lines.length - 1]!.replace(/[,.;:]$/, "")}…`;
  }
  lines.forEach((line, index) => {
    doc.text(line, options.align === "center" ? x + width / 2 : x, y + index * leading, {
      ...(options.align === "center" ? { align: "center" as const } : {}),
    });
  });
  return y + (lines.length - 1) * leading;
}

/** How tall a paragraph will be, without drawing it. */
export function measureParagraph(
  doc: jsPDF,
  theme: Theme,
  text: string,
  width: number,
  options: { size?: number | undefined; role?: FontRole | undefined; leading?: number | undefined; maxLines?: number | undefined } = {},
): number {
  const size = options.size ?? theme.size.body;
  useFont(doc, theme, options.role ?? "text", size);
  const leading = options.leading ?? size * PT * 1.55;
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return 0;
  let lines = doc.splitTextToSize(clean, width) as string[];
  if (options.maxLines) lines = lines.slice(0, options.maxLines);
  return lines.length * leading;
}

/** A single line of text, trimmed to its column. */
export function line(
  doc: jsPDF,
  theme: Theme,
  text: string,
  x: number,
  y: number,
  options: {
    size?: number | undefined;
    role?: FontRole | undefined;
    color?: Rgb | undefined;
    align?: "left" | "right" | "center" | undefined;
    maxWidth?: number | undefined;
  } = {},
): void {
  const size = options.size ?? theme.size.body;
  useFont(doc, theme, options.role ?? "text", size);
  doc.setTextColor(...(options.color ?? theme.color.body));
  let value = text ?? "";
  if (options.maxWidth != null) {
    while (value.length > 1 && doc.getTextWidth(value) > options.maxWidth) {
      value = `${value.slice(0, -2)}…`;
    }
  }
  doc.text(value, x, y, { align: options.align ?? "left" });
}

export type PlateImage = { dataUrl: string; format: "JPEG" | "PNG"; width: number; height: number };

export type Box = { x: number; y: number; w: number; h: number };

export function fitInside(imgW: number, imgH: number, maxW: number, maxH: number): { w: number; h: number } {
  const ratio = Math.min(maxW / imgW, maxH / imgH);
  return { w: imgW * ratio, h: imgH * ratio };
}

/**
 * An image plate: the image centred in its box, with an optional pale matte behind it
 * and a hairline frame around the image itself.
 *
 * A missing image draws the frame and its caption and nothing else. It never draws a
 * stand-in picture, and it never leaves a blank rectangle that reads as a broken page.
 */
export function plate(
  doc: jsPDF,
  theme: Theme,
  image: PlateImage | null,
  box: Box,
  options: {
    matte?: Rgb | null | undefined;
    frame?: boolean | undefined;
    caption?: string | undefined;
    captionColor?: Rgb | undefined;
    /** Where the image sits in its box. Studio spreads hang pictures from the top. */
    align?: "top" | "center" | undefined;
  } = {},
): void {
  const matte = options.matte ?? null;
  if (matte) fill(doc, box.x, box.y, box.w, box.h, matte);
  if (image) {
    const sized = fitInside(image.width, image.height, box.w, box.h);
    const x = box.x + (box.w - sized.w) / 2;
    const y = options.align === "top" ? box.y : box.y + (box.h - sized.h) / 2;
    doc.addImage(image.dataUrl, image.format, x, y, sized.w, sized.h);
    if (options.frame !== false) {
      doc.setDrawColor(...theme.color.rule);
      doc.setLineWidth(0.25);
      doc.rect(x, y, sized.w, sized.h, "S");
    }
    return;
  }
  doc.setDrawColor(...theme.color.rule);
  doc.setLineWidth(0.25);
  doc.rect(box.x, box.y, box.w, box.h, "S");
  if (options.caption) {
    const width = box.w - 16;
    const height = measureParagraph(doc, theme, options.caption, width, {
      size: theme.size.micro,
    });
    paragraph(
      doc,
      theme,
      options.caption,
      box.x + 8,
      box.y + box.h / 2 - height / 2 + 2,
      width,
      { size: theme.size.micro, color: options.captionColor ?? theme.color.muted, align: "center" },
    );
  }
}

export type TableColumn = {
  key: string;
  label: string;
  x: number;
  align: "left" | "right" | "center";
  /** The widest the label may run; tracking is tightened before the label is cut. */
  maxWidth?: number | undefined;
};

/**
 * A table header: a filled band in the brand colour with tracked white labels.
 */
export function tableHeader(
  doc: jsPDF,
  theme: Theme,
  x: number,
  y: number,
  w: number,
  h: number,
  columns: TableColumn[],
  options: { fillColor?: Rgb | undefined; textColor?: Rgb | undefined; charSpace?: number | undefined } = {},
): void {
  const background = options.fillColor ?? theme.color.brand;
  fill(doc, x, y, w, h, background);
  const textColor = options.textColor ?? onColor(background);
  for (const column of columns) {
    // A header never runs past its column: tracking closes up first, then the size drops.
    let size = theme.size.micro;
    let charSpace = options.charSpace ?? size * 0.13;
    const label = column.label.toUpperCase();
    if (column.maxWidth != null) {
      useFont(doc, theme, "bold", size);
      while (charSpace > 0.02 && trackedWidth(doc, label, charSpace) > column.maxWidth) {
        charSpace = Math.max(0, charSpace - 0.06);
      }
      while (size > 4.2 && trackedWidth(doc, label, charSpace) > column.maxWidth) {
        size -= 0.2;
        useFont(doc, theme, "bold", size);
        charSpace = Math.min(charSpace, size * 0.13);
      }
    }    tracked(doc, theme, column.label, column.x, y + h / 2 + 1.05, {
      size,
      color: textColor,
      align: column.align,
      charSpace,
      maxWidth: column.maxWidth,
    });
  }
}

export type TableCell = {
  text: string;
  x: number;
  align: "left" | "right" | "center";
  role?: FontRole | undefined;
  color?: Rgb | undefined;
  maxWidth?: number | undefined;
};

/**
 * One table row: a hairline under it, an optional band, and cells that never overlap.
 */
export function tableRow(
  doc: jsPDF,
  theme: Theme,
  x: number,
  y: number,
  w: number,
  h: number,
  cells: TableCell[],
  options: { band?: boolean | undefined; fillColor?: Rgb | undefined; rule?: boolean | undefined } = {},
): void {
  if (options.fillColor) fill(doc, x, y, w, h, options.fillColor);
  else if (options.band) fill(doc, x, y, w, h, theme.color.tint);
  const baseline = y + h / 2 + 1.1;
  for (const cell of cells) {
    line(doc, theme, cell.text, cell.x, baseline, {
      size: theme.size.small,
      role: cell.role ?? "text",
      color: cell.color ?? theme.color.body,
      align: cell.align,
      maxWidth: cell.maxWidth,
    });
  }
  if (options.rule !== false) {
    hairline(doc, x, y + h, x + w, y + h, theme.color.rule, 0.2);
  }
}

/**
 * A label above a figure: the unit facts, the plan terms, the price summary.
 * Returns the baseline of the value.
 */
export function factCell(
  doc: jsPDF,
  theme: Theme,
  label: string,
  value: string,
  x: number,
  y: number,
  options: { width?: number | undefined; valueSize?: number | undefined; labelColor?: Rgb | undefined; valueColor?: Rgb | undefined; role?: FontRole | undefined } = {},
): number {
  tracked(doc, theme, label, x, y, {
    size: theme.size.eyebrow,
    color: options.labelColor ?? theme.color.muted,
    maxWidth: options.width,
  });
  const valueY = y + 5.4;
  line(doc, theme, value, x, valueY, {
    size: options.valueSize ?? theme.size.h3 + 1.2,
    role: options.role ?? "bold",
    color: options.valueColor ?? theme.color.ink,
    maxWidth: options.width,
  });
  return valueY;
}

/** Where a block of stacked facts ends, so the caller can keep the page in bounds. */
export function factGridHeight(rows: number, rowHeight = 13): number {
  return rows * rowHeight;
}
