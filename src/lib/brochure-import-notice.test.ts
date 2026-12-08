import { describe, expect, it } from "vitest";
import { brochureImportNotice } from "@/lib/brochure-import-notice";

describe("what the import tells him", () => {
  it("counts one page as one page", () => {
    expect(brochureImportNotice({ pageCount: 1 })).toBe("1 brochure page is ready to tag.");
  });

  it("names every filled value with its page", () => {
    const notice = brochureImportNotice({
      pageCount: 31,
      filled: [
        { label: "tagline", pageIndex: 1 },
        { label: "overview", pageIndex: 4 },
        { label: "amenities", pageIndex: 8 },
      ],
    });
    expect(notice).toBe(
      "31 brochure pages are ready to tag. Filled from the brochure: tagline (page 1), overview (page 4), amenities (page 8).",
    );
  });

  it("says when the stored copy is compressed", () => {
    const notice = brochureImportNotice({
      pageCount: 31,
      compressedNote: "The brochure was larger than 50 MB, so the stored copy is compressed.",
    });
    expect(notice).toContain("31 brochure pages are ready to tag.");
    expect(notice).toContain("the stored copy is compressed");
  });

  it("names a lifted image with its page", () => {
    const notice = brochureImportNotice({
      pageCount: 12,
      lifted: [{ label: "master plan", pageIndex: 8 }],
    });
    expect(notice).toContain("Lifted from the brochure: master plan (page 8).");
  });

  it("admits it when the pages could not be recorded", () => {
    const notice = brochureImportNotice({
      pageCount: 3,
      filled: [{ label: "tagline", pageIndex: 1 }],
      provenanceStored: false,
    });
    expect(notice).toContain("could not be recorded until the database is updated");
  });

  it("says a scanned brochure has no text to read, without calling it a failure", () => {
    const notice = brochureImportNotice({ pageCount: 12, noTextLayer: true });
    expect(notice).toContain("no text layer");
    expect(notice).toContain("pages were still saved");
  });

  it("does not mention a database when nothing was filled", () => {
    const notice = brochureImportNotice({ pageCount: 3, provenanceStored: false });
    expect(notice).not.toContain("database");
  });
});
