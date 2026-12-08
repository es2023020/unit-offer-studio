/**
 * The pdf.js driver for the brochure parse.
 *
 * It reads the file where it already is, in the browser, and hands back the page
 * text and the page images with their page numbers. The pdf.js module and the
 * image encoder are passed in rather than imported, so the wiring can be tested
 * without a real PDF and without a canvas, and so the browser is the only place
 * the real library runs.
 */
import { assembleParse, type BrochureParse, type PageInput } from "@/lib/brochure-parse";

export type RawImage = {
  width: number;
  height: number;
  kind?: string;
  data: Uint8ClampedArray | Uint8Array;
};

export type PdfPageLike = {
  getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { get: (name: string) => unknown; has?: (name: string) => boolean };
};

export type PdfDocumentLike = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
};

export type PdfJsLike = {
  getDocument: (source: { data: ArrayBuffer }) => { promise: Promise<PdfDocumentLike> };
  OPS: Record<string, number>;
};

export type ParseDeps = {
  pdfjs: PdfJsLike;
  /** Turns a raw image from the page into a data URL the browser can show and upload. */
  encodeImage: (image: RawImage) => string;
};

function textFromItems(items: Array<{ str?: string }>): string {
  // pdf.js splits a line into runs; joining with a space keeps words apart
  // without inventing line breaks the page does not have.
  return items
    .map((item) => (typeof item.str === "string" ? item.str : ""))
    .filter((str) => str.length > 0)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function imagesOf(
  operatorList: { fnArray: number[]; argsArray: unknown[][] },
  ops: Record<string, number>,
) {
  const wanted = new Set(
    [ops["paintImageXObject"], ops["paintJpegXObject"], ops["paintImageMaskXObject"]].filter(
      (value): value is number => typeof value === "number",
    ),
  );
  const names: string[] = [];
  operatorList.fnArray.forEach((fn, index) => {
    if (!wanted.has(fn)) return;
    const name = operatorList.argsArray[index]?.[0];
    if (typeof name === "string" && !names.includes(name)) names.push(name);
  });
  return names;
}

export async function parseBrochurePdf(data: ArrayBuffer, deps: ParseDeps): Promise<BrochureParse> {
  const doc = await deps.pdfjs.getDocument({ data }).promise;
  const pages: PageInput[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const text = textFromItems((await page.getTextContent()).items);
    const images: PageInput["images"] = [];
    for (const name of imagesOf(await page.getOperatorList(), deps.pdfjs.OPS)) {
      const raw = page.objs.get(name) as RawImage | null | undefined;
      // A name in the operator list with no decoded object behind it is a page
      // pdf.js has not finished, not an image. It is skipped, never faked.
      if (!raw || typeof raw.width !== "number" || typeof raw.height !== "number" || !raw.data) {
        continue;
      }
      images.push({ width: raw.width, height: raw.height, dataUrl: deps.encodeImage(raw) });
    }
    pages.push({ pageIndex: pageNumber, text, images });
  }
  return assembleParse(pages);
}
