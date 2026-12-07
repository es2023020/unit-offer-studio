import { readFile } from "node:fs/promises";
import { readXlsxSheets } from "../src/lib/xlsx";
import { combineSheets, suggestMapping } from "../src/lib/unit-import";

const file = process.argv[2] ?? "/downloads/file-024d25a2.xlsx";
const bytes = new Uint8Array(await readFile(file));
const sheets = (await readXlsxSheets(bytes)).map((sheet) => ({
  name: sheet.name,
  rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
}));
const combined = combineSheets(sheets);
console.log("sheets:", combined.sheetNames, "headerRow:", combined.headerRow);
console.log("headers:", JSON.stringify(combined.headers));
console.log("mapping:", JSON.stringify(suggestMapping(combined.headers)));
for (const row of combined.rows.slice(0, 3)) console.log("row:", JSON.stringify(row));
