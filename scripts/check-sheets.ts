/** What each real sheet plans, and the numeric ranges the database has to accept. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { readXlsxSheets } from "../src/lib/xlsx";
import { buildImportPlan, combineSheets, suggestMapping } from "../src/lib/unit-import";

const FILES = [
  "/downloads/file-862142f7.xlsx",
  "/downloads/file-cc243d15.xlsx",
  "/downloads/file-3c7ae3cd.xlsx",
  "/downloads/file-9667accf.xlsx",
  "/downloads/file-240cdbd7.xlsx",
  "/downloads/file-024d25a2.xlsx",
];

for (const file of FILES) {
  const bytes = new Uint8Array(await readFile(file));
  const sheets = (await readXlsxSheets(bytes)).map((sheet) => ({
    name: sheet.name,
    rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
  }));
  const combined = combineSheets(sheets);
  const plan = buildImportPlan({
    rows: combined.rows,
    headers: combined.headers,
    mapping: suggestMapping(combined.headers),
    projectId: "p1",
    buildings: [],
    buildingTypes: [],
    existingUnits: [],
    projects: [],
    headerRow: combined.headerRow,
  });
  const values = (key: "area" | "list_price" | "maintenance_percent" | "garage_price") =>
    plan.added.map((unit) => Number(unit[key] ?? 0)).filter((value) => Number.isFinite(value));
  const range = (key: "area" | "list_price" | "maintenance_percent" | "garage_price") => {
    const list = values(key);
    return list.length ? [Math.min(...list), Math.max(...list)] : [null, null];
  };
  console.log(
    basename(file),
    JSON.stringify({
      added: plan.added.length,
      issues: plan.issues.length,
      firstIssue: plan.issues[0] ?? null,
      area: range("area"),
      price: range("list_price"),
      garage: range("garage_price"),
      maintenancePercent: range("maintenance_percent"),
    }),
  );
}
