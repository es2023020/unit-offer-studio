import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bedroomsValue, layoutFact, unitListFact } from "@/lib/unit-facts";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("a unit with no stated bedroom count prints no bedroom", () => {
  it("drops the word and the separator in the layout fact", () => {
    expect(layoutFact(145, 0)).toBe("145 m²");
    expect(layoutFact(145, null)).toBe("145 m²");
    expect(layoutFact(145, undefined)).toBe("145 m²");
    expect(layoutFact(145, 3)).toBe("145 m² · 3 bed");
  });

  it("drops them in the units list too", () => {
    expect(unitListFact(145, 0)).toBe("145 m²");
    expect(unitListFact(145, 4)).toBe("145 m² · 4 bd");
  });

  it("leaves the bedroom value empty so the row is not drawn at all", () => {
    // The fact grid drops any cell whose value is empty, so "" removes the row.
    expect(bedroomsValue(0)).toBe("");
    expect(bedroomsValue(null)).toBe("");
    expect(bedroomsValue(2)).toBe("2");
  });

  it("never prints a zero bedroom in the offer or the unit list", () => {
    for (const bedrooms of [0, null, undefined]) {
      for (const text of [layoutFact(120, bedrooms), unitListFact(120, bedrooms)]) {
        expect(text).not.toMatch(/\b0\b/);
        expect(text).not.toMatch(/bed|bd/);
      }
      expect(bedroomsValue(bedrooms)).not.toBe("0");
    }
  });

  it("routes all four print sites through the helper", () => {
    const pdf = source("src/lib/offer-pdf.ts");
    const list = source("src/routes/_authenticated/app/units.tsx");
    // No site may build the string itself again.
    expect(pdf).not.toMatch(/m² · \$\{[^}]*bedrooms[^}]*\} bed/);
    expect(list).not.toMatch(/\{unit\.bedrooms\} bd/);
    expect(pdf).toContain("layoutFact(snapshot.unit.area, snapshot.unit.bedrooms)");
    expect(pdf).toContain('["Bedrooms", bedroomsValue(snapshot.unit.bedrooms)]');
    expect(pdf).toContain("bedroomsValue(unit.bedrooms)");
    expect(list).toContain("unitListFact(unit.area, unit.bedrooms)");
  });
});
