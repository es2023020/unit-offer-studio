// @vitest-environment node
/**
 * The guard on the deletes that cannot be undone.
 *
 * A project takes its units, its offers and its files with it, so the button stays
 * disabled until the name on screen has been typed. The comparison ignores
 * surrounding space and case, and never passes on an empty name.
 */
import { describe, expect, it } from "vitest";

import { deleteNameMatches } from "@/components/delete-project-confirm";

describe("typing a project's name to delete it", () => {
  it("passes only when the name matches", () => {
    expect(deleteNameMatches("Badya", "Badya")).toBe(true);
    expect(deleteNameMatches("  badya  ", "Badya")).toBe(true);
    expect(deleteNameMatches("BADYA", "Badya")).toBe(true);
  });

  it("refuses a near miss, an empty box, and an empty name", () => {
    expect(deleteNameMatches("Badyaa", "Badya")).toBe(false);
    expect(deleteNameMatches("", "Badya")).toBe(false);
    expect(deleteNameMatches("Badya", "")).toBe(false);
    expect(deleteNameMatches("   ", "   ")).toBe(false);
  });
});
