// @vitest-environment node
/**
 * The driver against the real pdf.js and a real PDF file.
 *
 * The other tests in this folder use a fake pdf.js, which proves the wiring and
 * nothing about the library. This one opens an actual PDF through pdf.js and
 * checks that the page numbers and the page text come back. The file is a
 * generated ten-page document, not the Badya brochure: it is here to prove the
 * driver talks to pdf.js, not to stand in for a brochure's content.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBrochurePdf } from "@/lib/brochure-parse-pdf";

const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as {
  getDocument: (source: { data: Uint8Array }) => { promise: Promise<unknown> };
  OPS: Record<string, number>;
};

describe("parsing a real PDF with the real pdf.js", () => {
  it("returns every page, in order, with its text", async () => {
    const data = readFileSync("src/lib/__fixtures__/generated-ten-page.pdf");
    const parse = await parseBrochurePdf(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
      {
        pdfjs: pdfjs as never,
        encodeImage: () => "data:image/png;base64,stub",
      },
    );

    expect(parse.pageCount).toBe(10);
    expect(parse.pages.map((page) => page.pageIndex)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(parse.pages[0]!.text).toContain("Badya");
  }, 30_000);
});
