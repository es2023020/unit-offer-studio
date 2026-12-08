import { describe, expect, it } from "vitest";
import { assembleParse, imagesOfPage, textOfPage } from "@/lib/brochure-parse";

const page = (pageIndex: number, text: string, imageCount = 0) => ({
  pageIndex,
  text,
  images: Array.from({ length: imageCount }, (_, index) => ({
    width: 1000 + index,
    height: 700,
    dataUrl: `data:image/png;base64,page${pageIndex}-${index}`,
  })),
});

describe("a parsed brochure", () => {
  it("keeps the page number on every image and every page of text", () => {
    const parse = assembleParse([page(3, "self sufficient", 2), page(1, "cover", 0)]);

    expect(parse.pageCount).toBe(2);
    expect(parse.images.map((image) => [image.pageIndex, image.index])).toEqual([
      [3, 1],
      [3, 2],
    ]);
    expect(textOfPage(parse, 3)).toBe("self sufficient");
    expect(textOfPage(parse, 1)).toBe("cover");
  });

  it("numbers pages by the file's own order, not the order they were parsed", () => {
    const parse = assembleParse([page(4, "fourth"), page(2, "second"), page(3, "third")]);
    expect(parse.pages.map((item) => item.pageIndex)).toEqual([2, 3, 4]);
  });

  it("refuses a page with no page number instead of guessing one", () => {
    expect(() => assembleParse([page(0, "no page")])).toThrow(/no page number/);
  });

  it("reports a page with no text layer as empty rather than inventing text", () => {
    const parse = assembleParse([page(2, "", 1)]);
    expect(textOfPage(parse, 2)).toBe("");
    expect(imagesOfPage(parse, 2)).toHaveLength(1);
    expect(textOfPage(parse, 99)).toBe("");
  });
});
