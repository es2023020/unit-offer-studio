import { describe, expect, it } from "vitest";
import { assertTextAboveFooter, fitsAboveFooter } from "@/lib/offer-pdf";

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
