import { describe, expect, it, vi } from "vitest";
import { storeBrochureOriginal } from "@/lib/brochure-original";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

function fileOfSize(bytes: number, name = "badya-brochure.pdf"): File {
  return new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
}

const pages = [new Blob([new Uint8Array(4)]), new Blob([new Uint8Array(4)])];

describe("storing the brochure's original", () => {
  it("stores the file itself when it fits, and says nothing extra", async () => {
    const upload = vi.fn(async (_file: Blob, _name: string) => "company/p/brochure/badya.pdf");
    const compress = vi.fn(async () => new Blob([]));

    const stored = await storeBrochureOriginal(fileOfSize(30 * 1024 * 1024), pages, {
      upload,
      compress,
    });

    expect(stored).toEqual({
      path: "company/p/brochure/badya.pdf",
      compressed: false,
      note: null,
    });
    expect(compress).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("stores a compressed copy when the file is over the ceiling, and says so", async () => {
    const upload = vi.fn(
      async (_file: Blob, _name: string) => "company/p/brochure/badya-compressed.pdf",
    );
    const compress = vi.fn(async () => new Blob([new Uint8Array(1024)]));

    const stored = await storeBrochureOriginal(fileOfSize(MAX_UPLOAD_BYTES + 1), pages, {
      upload,
      compress,
    });

    expect(stored.compressed).toBe(true);
    expect(stored.path).toBe("company/p/brochure/badya-compressed.pdf");
    expect(stored.note).toMatch(/compressed/);
    expect(compress).toHaveBeenCalledWith(pages);
    // The name says compressed, so nobody reading storage mistakes it for the original.
    expect(upload.mock.calls[0]![1]).toBe("badya-brochure-compressed.pdf");
  });
});
