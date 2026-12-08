import { describe, expect, it } from "vitest";

// Item 10: every import started from detection again, so a team that renamed a column
// once renamed it on every sheet, every month. The mapping now lives on the project,
// in projects.proposal_dossier.import_mapping, and is read back as the starting point.
import { IMPORT_FIELDS, suggestMapping } from "@/lib/unit-import";
import {
  IMPORT_MAPPING_DOSSIER_KEY,
  mappingForHeaders,
  readRememberedImportMapping,
  withRememberedImportMapping,
} from "@/lib/unit-import-mapping-memory";

const headers = ["Unit code", "Typology", "BUA", "List price", "Floor"];

describe("a remembered import mapping", () => {
  it("keeps the confirmed column where the file still has it", () => {
    const remembered = { ...suggestMapping(headers), bedrooms: "Typology" };
    const mapping = mappingForHeaders(remembered, headers);
    expect(mapping.bedrooms).toBe("Typology");
  });

  it("falls back to detection for a column this file does not have", () => {
    const remembered = { ...suggestMapping(headers), bedrooms: "Bedrooms count" };
    const mapping = mappingForHeaders(remembered, headers);
    expect(mapping.bedrooms).not.toBe("Bedrooms count");
    expect(IMPORT_FIELDS.every((field) => typeof mapping[field.key] === "string")).toBe(true);
  });

  it("matches headers the way the importer does, ignoring case and spacing", () => {
    const remembered = { ...suggestMapping(headers), bedrooms: "  typology " };
    const mapping = mappingForHeaders(remembered, headers);
    expect(mapping.bedrooms).toBe("  typology ");
  });

  it("survives the round trip through the stored dossier", () => {
    const confirmed = { ...suggestMapping(headers), bedrooms: "Typology" };
    const stored = JSON.parse(
      JSON.stringify(withRememberedImportMapping({ clients: [] }, confirmed)),
    ) as Record<string, unknown>;
    // The shape the app stores: projects.proposal_dossier is jsonb, so only what a
    // JSON round trip keeps can be read back on the next import.
    expect(stored["clients"]).toEqual([]);
    expect(readRememberedImportMapping(stored)).toEqual(confirmed);
    expect(stored[IMPORT_MAPPING_DOSSIER_KEY]).toMatchObject({ bedrooms: "Typology" });
  });

  it("has nothing to remember before the first import", () => {
    expect(readRememberedImportMapping({})).toBeNull();
    expect(readRememberedImportMapping(null)).toBeNull();
    expect(readRememberedImportMapping({ [IMPORT_MAPPING_DOSSIER_KEY]: "nonsense" })).toBeNull();
  });
});
