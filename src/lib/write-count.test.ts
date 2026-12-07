/**
 * "The database kept undefined of 3 brochure pages."
 *
 * The route answers {ok:true, rows:[...]}. The save path read `written` off that
 * object, found nothing, and the toast told the person their save was uncertain
 * when the database had all three pages. A message that doubts a real save is the
 * same class of lie as a success toast over a failed one.
 */
import { describe, expect, it } from "vitest";
import { savedCountFromResponse } from "@/lib/workspace-write";

describe("the count a write reports", () => {
  it("counts the rows the server sent back", () => {
    expect(savedCountFromResponse({ ok: true, rows: [{}, {}, {}] })).toBe(3);
  });

  it("counts a bare rows array, which is what the request helper returns", () => {
    // request() unwraps {ok, rows} to the array before the caller sees it.
    expect(savedCountFromResponse([{}, {}, {}])).toBe(3);
  });

  it("prefers an explicit count when the server sends one", () => {
    expect(savedCountFromResponse({ rows: [{}, {}], written: 2 })).toBe(2);
  });

  it("is not zero when the server says nothing", () => {
    // Unknown must not read as "nothing was saved" any more than as "saved".
    expect(Number.isNaN(savedCountFromResponse({ ok: true }))).toBe(true);
    expect(Number.isNaN(savedCountFromResponse(null))).toBe(true);
  });
});
