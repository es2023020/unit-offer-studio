/**
 * Runs the server import route against the six real developer sheets.
 *
 * The database is stubbed: this proves the reading, planning and writing path a
 * real file takes (row counts, batch counts, what the plan says), not that
 * Postgres accepted it. Point the SUPABASE_* variables at a real project to
 * exercise the writes themselves.
 *
 * Usage: npx tsx scripts/import-real-sheets.ts [file.xlsx ...]
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { handleUnitsImport } from "../src/lib/units-import.server";

const DEFAULT_FILES = [
  "/downloads/file-862142f7.xlsx", // SODIC
  "/downloads/file-cc243d15.xlsx", // Ahly Sabbour
  "/downloads/file-3c7ae3cd.xlsx", // Palm Hills
  "/downloads/file-9667accf.xlsx", // Madinet Masr
  "/downloads/file-240cdbd7.xlsx", // Mountain View
  "/downloads/file-024d25a2.xlsx", // M Squared
];

const COMPANY = "company-1";
const PROJECT = "project-1";

type Recorded = { url: string; method: string; rows: number };

function installStubFetch(recorded: Recorded[]) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  let batches = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    recorded.push({ url, method, rows: Array.isArray(body) ? body.length : 0 });

    if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
    if (url.includes("/rest/v1/memberships")) return json([{ company_id: COMPANY, role: "admin" }]);
    if (url.includes("/rest/v1/projects") && method === "GET") {
      return json([{ id: PROJECT, name: "Probe Four Tower" }]);
    }
    if (method === "GET") return json([]);
    if (url.includes("/rest/v1/units") && method === "POST") {
      batches += 1;
      const rows = Array.isArray(body) ? body : [];
      return json(rows.map((_row: unknown, index: number) => ({ id: `unit-${batches}-${index}` })));
    }
    if (method === "POST") return json([{ id: `created-${recorded.length}` }]);
    return json([]);
  }) as typeof fetch;
}

async function run(file: string) {
  const recorded: Recorded[] = [];
  installStubFetch(recorded);
  const bytes = await readFile(file);
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], basename(file)));
  form.append("projectId", PROJECT);
  form.append("removeMissing", "false");
  const request = new Request("https://app.test/api/units/import", {
    method: "POST",
    headers: { authorization: "Bearer token" },
    body: form,
  });
  const started = Date.now();
  const response = await handleUnitsImport(request);
  const elapsed = Date.now() - started;
  const payload = (await response.json()) as Record<string, unknown>;
  const unitPosts = recorded.filter((call) => call.url.includes("/rest/v1/units") && call.method === "POST");
  console.log(`\n== ${basename(file)}  HTTP ${response.status}  ${elapsed} ms (stub database)`);
  console.log(
    JSON.stringify(
      {
        added: payload["added"],
        written: payload["written"],
        batches: unitPosts.length,
        batchSizes: unitPosts.map((call) => call.rows),
        issueCount: payload["issueCount"],
        firstIssue: (payload["issues"] as string[] | undefined)?.[0],
        projectsCreated: payload["projectsCreated"],
        buildingsCreated: payload["buildingsCreated"],
        typesCreated: payload["typesCreated"],
        headerRow: payload["headerRow"],
        sheets: payload["sheets"],
        buildingStrategy: payload["buildingStrategy"],
        note: payload["buildingStrategyNote"],
        error: payload["message"],
      },
      null,
      1,
    ),
  );
}

for (const file of process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_FILES) {
  await run(file);
}
