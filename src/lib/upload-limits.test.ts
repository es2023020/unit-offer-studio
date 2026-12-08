import { describe, expect, it } from "vitest";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  refusedByVaultType,
  tooLarge,
  VAULT_TYPE_HINT,
} from "@/lib/upload-limits";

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

describe("what the vault accepts", () => {
  it("names a file the bucket would refuse instead of letting storage answer 415", () => {
    expect(refusedByVaultType([{ name: "notes.txt", type: "text/plain" }])).toEqual(["notes.txt"]);
    expect(
      refusedByVaultType([
        { name: "sheet.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
        { name: "plan.dwg", type: "" },
      ]),
    ).toEqual(["sheet.xlsx", "plan.dwg"]);
  });

  it("lets through every type the bucket keeps", () => {
    expect(
      refusedByVaultType([
        { name: "a.pdf", type: "application/pdf" },
        { name: "b.png", type: "image/png" },
        { name: "c.jpg", type: "image/jpeg" },
        { name: "d.webp", type: "image/webp" },
        { name: "e.svg", type: "image/svg+xml" },
      ]),
    ).toEqual([]);
  });

  it("promises the same formats the check enforces", () => {
    expect(VAULT_TYPE_HINT).toBe("PDF, PNG, JPG, WEBP or SVG, up to 50 MB");
  });
});
