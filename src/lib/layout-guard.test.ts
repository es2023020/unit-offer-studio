import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";

import { assertTextAboveFooter, ellipsize, fitsAboveFooter } from "@/lib/offer-pdf";

describe("layout guard", () => {
  it("passes a block that ends above the footer strip", () => {
    expect(fitsAboveFooter(210, 180)).toBe(true);
  });

  it("fails a block that ends on or past the footer line", () => {
    expect(fitsAboveFooter(210, 188)).toBe(true); // exactly on the line is allowed
    expect(fitsAboveFooter(210, 189)).toBe(false);
    expect(fitsAboveFooter(210, 205)).toBe(false); // the callout that ran off the page
  });
});

describe("document footer assertion", () => {
  it("fails the render when any page carries text below the footer line", () => {
    const pages: [number, number][] = [
      [1, 180],
      [2, 189],
    ];
    expect(() => assertTextAboveFooter(pages, 210)).toThrow(/page 2 sets text on a baseline at 189\.0mm/);
  });

  it("passes a document whose every page clears the line", () => {
    const pages: [number, number][] = [
      [1, 120],
      [2, 180],
      [3, 185],
    ];
    expect(() => assertTextAboveFooter(pages, 210)).not.toThrow();
  });

  it("holds text clear of the line by the depth of its descenders", () => {
    // A baseline on the line itself still hangs glyph tails past it.
    expect(() => assertTextAboveFooter([[1, 187]], 210)).toThrow(/Layout overflow/);
  });
});

describe("text that cannot fit its column", () => {
  it("trims a single unbroken token to the column instead of running past it", () => {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const token = "MasterBedroomBathroomDressingKitchenLaundryTerraceCorridorStorage";
    const trimmed = ellipsize(doc, token, 20);
    expect(trimmed.endsWith("…")).toBe(true);
    expect(doc.getTextWidth(trimmed)).toBeLessThanOrEqual(20);
  });

  it("terminates when the column has no width at all", () => {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const out = ellipsize(doc, "Kitchen - Laundry", 0);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThan("Kitchen - Laundry".length);
  });
});
