import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, tooLarge } from "@/lib/upload-limits";

describe("the upload ceiling", () => {
  it("accepts a brochure of the size they actually upload", () => {
    // 60 MB: the size that used to be refused at 50 MB.
    expect(tooLarge([{ size: 60 * 1024 * 1024 }])).toBe(false);
  });

  it("still refuses something past the ceiling", () => {
    expect(tooLarge([{ size: MAX_UPLOAD_BYTES + 1 }])).toBe(true);
    expect(tooLarge([{ size: 10 }, { size: MAX_UPLOAD_BYTES + 1 }])).toBe(true);
  });
});
