// @vitest-environment node
/**
 * The offer download goes through the server.
 *
 * The browser built the PDF itself, image by image, and one image that failed to
 * load left the client with a blank page. These tests pin that the download now
 * asks the server, and that the page keeps no browser-side build of its own to
 * fall back to.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
  "utf8",
);

describe("downloading the offer PDF", () => {
  it("asks the server for the file, in both places that offer a download", () => {
    expect(page.match(/downloadOfferPdfFromServer\(/g) ?? []).toHaveLength(2);
  });

  it("keeps no browser-side download build to fall back to", () => {
    // A fallback would mean the slow, image-dependent path is still reachable for
    // the file he hands to a client. The upload that rides on a send is a separate
    // path and still builds in the page; that one is named in the report, not hidden.
    expect(page).not.toContain("await downloadOfferPdf(");
  });
});
