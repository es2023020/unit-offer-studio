import { readFile } from "node:fs/promises";
import { readXlsxSheets } from "../src/lib/xlsx";
import { buildImportPlan, combineSheets, suggestMapping } from "../src/lib/unit-import";

const bytes = new Uint8Array(await readFile("/downloads/file-862142f7.xlsx"));
const sheets = (await readXlsxSheets(bytes)).map((sheet) => ({
  name: sheet.name,
  rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
}));
const combined = combineSheets(sheets);
const mapping = suggestMapping(combined.headers);
console.log("mapping:", JSON.stringify(mapping, null, 1));
const idx = combined.headers.indexOf(mapping.maintenance_percent);
console.log("maint col:", JSON.stringify(mapping.maintenance_percent), "idx", idx);
const plan = buildImportPlan({
  rows: combined.rows, headers: combined.headers, mapping, projectId: "p",
  buildings: [], buildingTypes: [], existingUnits: [], projects: [], headerRow: combined.headerRow,
});
const bad = plan.added.filter((u) => (u.maintenance_percent as unknown as number) > 100);
console.log("units with maintenance_percent > 100:", bad.length, "of", plan.added.length);
console.log("sample:", JSON.stringify(bad[0]));
