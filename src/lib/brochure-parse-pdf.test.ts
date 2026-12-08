import { describe, expect, it, vi } from "vitest";
import { parseBrochurePdf, type PdfJsLike, type RawImage } from "@/lib/brochure-parse-pdf";

const OPS = { paintImageXObject: 85, paintJpegXObject: 82, paintImageMaskXObject: 83 };

function image(width: number, height: number): RawImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function fakePdf(
  pages: Array<{ text: string[]; images: Record<string, RawImage>; ops: number[] }>,
): PdfJsLike {
  return {
    OPS,
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: pages.length,
        getPage: async (pageNumber: number) => {
          const page = pages[pageNumber - 1]!;
          return {
            getTextContent: async () => ({ items: page.text.map((str) => ({ str })) }),
            getOperatorList: async () => ({
              fnArray: page.ops,
              argsArray: page.ops.map((_, index) => [Object.keys(page.images)[index] ?? "missing"]),
            }),
            objs: { get: (name: string) => page.images[name] },
          };
        },
      }),
    }),
  };
}

const encode = (raw: RawImage) => `data:image/png;base64,${raw.width}x${raw.height}`;

describe("parsing a brochure with pdf.js", () => {
  it("keeps the page number on the text and on every image", async () => {
    const parse = await parseBrochurePdf(new ArrayBuffer(8), {
      pdfjs: fakePdf([
        { text: ["BADYĀ", "is", "a", "city"], images: {}, ops: [] },
        { text: ["self", "sufficient"], images: { Im1: image(1200, 800) }, ops: [85] },
        { text: [], images: { Im2: image(600, 400), Im3: image(300, 200) }, ops: [85, 82] },
      ]),
      encodeImage: encode,
    });

    expect(parse.pageCount).toBe(3);
    expect(parse.pages.map((page) => page.pageIndex)).toEqual([1, 2, 3]);
    expect(parse.pages[0]!.text).toBe("BADYĀ is a city");
    expect(parse.images.map((item) => [item.pageIndex, item.index, item.dataUrl])).toEqual([
      [2, 1, "data:image/png;base64,1200x800"],
      [3, 1, "data:image/png;base64,600x400"],
      [3, 2, "data:image/png;base64,300x200"],
    ]);
  });

  it("skips a name with no decoded image behind it instead of inventing one", async () => {
    const parse = await parseBrochurePdf(new ArrayBuffer(8), {
      pdfjs: fakePdf([{ text: ["page"], images: {}, ops: [85] }]),
      encodeImage: encode,
    });
    expect(parse.images).toEqual([]);
    expect(parse.pages[0]!.text).toBe("page");
  });

  it("skips an object that exists but holds no pixels", async () => {
    // pdf.js can hand back a placeholder for an image it has not decoded: the
    // name resolves, but there is no size and no data behind it, so there is
    // nothing to show or upload.
    const placeholder = {
      OPS,
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getTextContent: async () => ({ items: [{ str: "page" }] }),
            getOperatorList: async () => ({ fnArray: [85], argsArray: [["Im9"]] }),
            objs: { get: () => ({ width: 0, height: 0 }) },
          }),
        }),
      }),
    } as unknown as PdfJsLike;

    const parse = await parseBrochurePdf(new ArrayBuffer(8), {
      pdfjs: placeholder,
      encodeImage: encode,
    });
    expect(parse.images).toEqual([]);
  });

  it("asks the file for every page, in order", async () => {
    const getPage = vi.fn(async (pageNumber: number) => ({
      getTextContent: async () => ({ items: [{ str: `page ${pageNumber}` }] }),
      getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
      objs: { get: () => null },
    }));
    await parseBrochurePdf(new ArrayBuffer(8), {
      pdfjs: { OPS, getDocument: () => ({ promise: Promise.resolve({ numPages: 3, getPage }) }) },
      encodeImage: encode,
    });
    expect(getPage.mock.calls.map((call) => call[0])).toEqual([1, 2, 3]);
  });
});
