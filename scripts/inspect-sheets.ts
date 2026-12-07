import { readFile } from "node:fs/promises";
import { readXlsxSheets } from "../src/lib/xlsx";

const file = process.argv[2] ?? "/downloads/file-024d25a2.xlsx";
const bytes = new Uint8Array(await readFile(file));
for (const sheet of await readXlsxSheets(bytes)) {
  console.log("\n==", sheet.name, "rows", sheet.rows.length);
  for (const row of sheet.rows.slice(0, 3)) console.log("  ", JSON.stringify(row.slice(0, 16)));
}
