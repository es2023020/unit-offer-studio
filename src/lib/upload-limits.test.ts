import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, tooLarge } from "@/lib/upload-limits";

describe("the upload ceiling", () => {
  it("accepts a file just under the ceiling", () => {
    expect(tooLarge([{ size: 49 * 1024 * 1024 }])).toBe(false);
  });

  it("refuses a whole brochure that should be parsed instead of uploaded", () => {
    // 60 MB: too big to upload whole, so the browser parses it and uploads the
    // pieces. The refusal is what keeps that path honest.
    expect(tooLarge([{ size: 60 * 1024 * 1024 }])).toBe(true);
  });

  it("still refuses something past the ceiling", () => {
    expect(tooLarge([{ size: MAX_UPLOAD_BYTES + 1 }])).toBe(true);
    expect(tooLarge([{ size: 10 }, { size: MAX_UPLOAD_BYTES + 1 }])).toBe(true);
  });
});
