// @vitest-environment node
/**
 * The guard on the deletes that cannot be undone.
 *
 * A project takes its units, its offers and its files with it, so the button stays
 * disabled until the name on screen has been typed. The comparison ignores
 * surrounding space and case, and never passes on an empty name.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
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

describe("where the guard is used", () => {
  it("is on the project delete and on the building delete, not one of them", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/projects.tsx"),
      "utf8",
    );
    // The building row asks for the code before it removes anything.
    expect(source).toContain("Type ${building.code} to remove the building");
    expect(source).toContain("deleteNameMatches(buildingNameTyped, building.code)");
    // And the project header still goes through the panel that asks for its name.
    expect(source).toContain("<DeleteProjectConfirm");
  });
});
