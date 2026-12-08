/**
 * Reading a brochure in the browser.
 *
 * The file is parsed where it already is, so nothing large is ever uploaded: a
 * 60 MB brochure yields page text and page images, and only those pieces go to
 * storage, each far below the 50 MB ceiling.
 *
 * Provenance is the page index of the file being parsed. Every extracted item
 * carries it, and it comes from the parse, never from a filename, a slot name or
 * a caption: a file called "master-plan.png" can hold a photograph, and a slot
 * called master_plan can hold nothing.
 */
export type ParsedPageText = { pageIndex: number; text: string };

export type ParsedImage = {
  /** 1-based page in the file being parsed. The provenance every field carries. */
  pageIndex: number;
  /** Position of the image on that page, 1-based. */
  index: number;
  width: number;
  height: number;
  /** The image as a data URL, so it can be previewed and uploaded as it is. */
  dataUrl: string;
};

export type BrochureParse = {
  pageCount: number;
  pages: ParsedPageText[];
  images: ParsedImage[];
};

export type PageInput = {
  pageIndex: number;
  text: string;
  images: Array<{ width: number; height: number; dataUrl: string }>;
};

/**
 * Put the pages a parser produced into the shape the rest of the app uses.
 * Pure, so the page numbers can be checked without a PDF.
 */
export function assembleParse(pages: PageInput[]): BrochureParse {
  const ordered = [...pages].sort((a, b) => a.pageIndex - b.pageIndex);
  const parsedPages: ParsedPageText[] = [];
  const images: ParsedImage[] = [];
  for (const page of ordered) {
    if (!Number.isInteger(page.pageIndex) || page.pageIndex < 1) {
      throw new Error(`A page arrived with no page number: ${String(page.pageIndex)}`);
    }
    parsedPages.push({ pageIndex: page.pageIndex, text: page.text.trim() });
    page.images.forEach((image, position) => {
      images.push({
        pageIndex: page.pageIndex,
        index: position + 1,
        width: image.width,
        height: image.height,
        dataUrl: image.dataUrl,
      });
    });
  }
  return { pageCount: parsedPages.length, pages: parsedPages, images };
}

/** The text of one page, or an empty string when the page has no text layer. */
export function textOfPage(parse: BrochureParse, pageIndex: number): string {
  return parse.pages.find((page) => page.pageIndex === pageIndex)?.text ?? "";
}

/** Every image on one page, in the order it appeared. */
export function imagesOfPage(parse: BrochureParse, pageIndex: number): ParsedImage[] {
  return parse.images.filter((image) => image.pageIndex === pageIndex);
}
