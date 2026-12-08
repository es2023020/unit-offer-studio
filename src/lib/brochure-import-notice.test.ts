import { describe, expect, it } from "vitest";
import {
  brochureImportNotice,
  brochurePagesClaim,
  brochureProgressNotice,
} from "@/lib/brochure-import-notice";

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
  it("says the pages are browser-only when there was no session", () => {
    const notice = brochureImportNotice({ pageCount: 31, browserOnly: true });
    expect(notice).toContain("31 brochure pages are ready to tag.");
    expect(notice).toContain("in this browser only, not in the database");
  });

  it("does not mention the database when the save reached it", () => {
    expect(brochureImportNotice({ pageCount: 31 })).not.toContain("browser only");
  });
});

describe("what the AI panel says about the pages it tried to add", () => {
  it("claims the pages only when the upload saved them", () => {
    expect(brochurePagesClaim({ added: true, failed: false })).toBe(
      "Its brochure pages were added.",
    );
  });

  it("never claims pages that were not written", () => {
    // The defect: the panel announced the pages whenever it entered the upload
    // branch, so a 400 on the write still produced a green "Its brochure pages
    // were added" under the red banner that said the upload failed.
    const claim = brochurePagesClaim({ added: false, failed: true });
    expect(claim).not.toMatch(/pages were added/);
    expect(claim).toContain("were not added");
    expect(claim).toContain("no pages to print");
  });

  it("says the pages are browser-only when they did not reach the database", () => {
    expect(brochurePagesClaim({ added: true, failed: false, browserOnly: true })).toContain(
      "in this browser only",
    );
  });

  it("says nothing when no pages were attempted", () => {
    expect(brochurePagesClaim({ added: false, failed: false })).toBe("");
  });
});

describe("what the import says while it works", () => {
  it("says nothing about a count before the first page is done", () => {
    expect(brochureProgressNotice(0, 0)).toBe("Preparing brochure pages…");
  });

  it("counts the pages it has prepared out of the pages it has", () => {
    expect(brochureProgressNotice(3, 14)).toBe("Preparing brochure pages… 3 of 14");
  });

  it("counts the uploads with their own verb", () => {
    expect(brochureProgressNotice(7, 14, "save")).toBe("Saving brochure pages… 7 of 14");
  });

  it("never claims more pages than the file has", () => {
    expect(brochureProgressNotice(20, 14)).toBe("Preparing brochure pages… 14 of 14");
    expect(brochureProgressNotice(-1, 14)).toBe("Preparing brochure pages… 0 of 14");
  });

  it("falls back to the plain line when the total is not a number", () => {
    expect(brochureProgressNotice(2, Number.NaN)).toBe("Preparing brochure pages…");
  });
});
