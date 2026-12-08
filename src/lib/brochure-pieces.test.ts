import { describe, expect, it, vi } from "vitest";
import { planOriginalStore, uploadBrochurePieces } from "@/lib/brochure-pieces";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import type { BrochureParse } from "@/lib/brochure-parse";

const parse: BrochureParse = {
  pageCount: 2,
  pages: [
    { pageIndex: 1, text: "cover" },
    { pageIndex: 2, text: "self sufficient" },
  ],
  images: [
    { pageIndex: 2, index: 1, width: 1200, height: 800, dataUrl: "data:image/png;base64,AAAA" },
    { pageIndex: 2, index: 2, width: 600, height: 400, dataUrl: "data:image/png;base64,BBBB" },
  ],
};

describe("uploading the pieces", () => {
  it("uploads each image with the page it came from", async () => {
    const upload = vi.fn(async (piece: { pageIndex: number; index: number }) => {
      return `company/proj/brochure/p${piece.pageIndex}-${piece.index}.png`;
    });

    const uploaded = await uploadBrochurePieces(parse, upload);

    expect(uploaded.map((item) => [item.pageIndex, item.index, item.path])).toEqual([
      [2, 1, "company/proj/brochure/p2-1.png"],
      [2, 2, "company/proj/brochure/p2-2.png"],
    ]);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("refuses a piece over the ceiling by name instead of dropping it", async () => {
    const huge: BrochureParse = {
      ...parse,
      images: [
        {
          pageIndex: 7,
          index: 1,
          width: 100,
          height: 100,
          dataUrl: `data:image/png;base64,${"A".repeat(Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8)}`,
        },
      ],
    };
    const upload = vi.fn(async () => "path");
    await expect(uploadBrochurePieces(huge, upload)).rejects.toThrow(/page 7/);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("the stored copy of the brochure", () => {
  it("keeps a file that fits as the original", () => {
    expect(planOriginalStore(30 * 1024 * 1024)).toEqual({ store: "original", note: null });
  });

  it("says the copy is compressed when the file does not fit", () => {
    const plan = planOriginalStore(60 * 1024 * 1024);
    expect(plan.store).toBe("compressed");
    expect(plan.note).toMatch(/compressed/);
  });
});
