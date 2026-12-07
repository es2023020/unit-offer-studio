/** Print the SQL for the first rows the SODIC import would write, for a real-database check. */
import { readFile } from "node:fs/promises";
import { readXlsxSheets } from "../src/lib/xlsx";
import { buildImportPlan, combineSheets, suggestMapping } from "../src/lib/unit-import";

const bytes = new Uint8Array(await readFile("/downloads/file-862142f7.xlsx"));
const sheets = (await readXlsxSheets(bytes)).map((sheet) => ({
  name: sheet.name,
  rows: sheet.rows.map((row) => row.map((cell) => (cell ?? "").trim())),
}));
const combined = combineSheets(sheets);
const plan = buildImportPlan({
  rows: combined.rows,
  headers: combined.headers,
  mapping: suggestMapping(combined.headers),
  projectId: "new-project:Probe",
  buildings: [],
  buildingTypes: [],
  existingUnits: [],
  projects: [],
  headerRow: combined.headerRow,
});

const esc = (value: unknown) =>
  value === null || value === undefined ? "null" : `'${String(value).replace(/'/g, "''")}'`;

const projectName = plan.projectsToCreate[0];
const building = plan.buildingsToCreate.find((b) => b.project === `new-project:${projectName}`);
const units = plan.added.slice(0, 3);
const columns = Object.keys(units[0] as unknown as Record<string, unknown>);

console.log("begin;");
console.log(
  `insert into public.companies (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Probe Co');`,
);
console.log(
  `insert into public.projects (id, company_id, name, created_by) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', ${esc(projectName)}, '00000000-0000-0000-0000-0000000000u1');`,
);
console.log(
  `insert into public.buildings (id, company_id, project_id, code) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', ${esc(building?.code ?? "B1")});`,
);
for (const unit of units) {
  const row = unit as unknown as Record<string, unknown>;
  const values = columns.map((key) => {
    if (key === "project_id") return "'00000000-0000-0000-0000-0000000000a1'";
    if (key === "building_id") return "'00000000-0000-0000-0000-0000000000b1'";
    if (key === "building_type_id") return "null";
    return esc(row[key]);
  });
  console.log(
    `insert into public.units (company_id, ${columns.join(", ")}) values ('00000000-0000-0000-0000-0000000000c1', ${values.join(", ")});`,
  );
}
console.log("select count(*) as units_written, min(area) as min_area, max(list_price) as max_price from public.units;");
console.log("rollback;");
