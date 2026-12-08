// @vitest-environment node
/**
 * The server-side import, tested where it runs.
 *
 * The point of this route is that a real sheet never has to fit in the browser,
 * so these tests hold it to the two things that broke: every row of a large sheet
 * gets written in batches, and a failure part way through leaves nothing behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleUnitsImport } from "@/lib/units-import.server";
import { suggestMapping } from "@/lib/unit-import";

const COMPANY = "company-1";
const PROJECT = "project-1";

type Call = { url: string; method: string; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const HEADERS = [
  "Unit Code",
  "Building",
  "Unit Gross Area",
  "Number of rooms",
  "List Price",
  "Finishing Type",
];

function csv(rows: number): File {
  const lines = [HEADERS.join(",")];
  for (let index = 1; index <= rows; index += 1) {
    lines.push([`A-${index}`, "B1", "167", "2", "57697000", "Core & shell"].join(","));
  }
  return new File([lines.join("\n")], "availability.csv", { type: "text/csv" });
}

function installFetch(options: { role?: string; failOnUnitBatch?: number } = {}) {
  const calls: Call[] = [];
  let unitBatches = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });

    if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
    if (url.includes("/rest/v1/memberships")) {
      return json([{ company_id: COMPANY, role: options.role ?? "admin" }]);
    }
    if (url.includes("/rest/v1/projects") && method === "GET") {
      return json([{ id: PROJECT, name: "Probe Four Tower" }]);
    }
    if (url.includes("/rest/v1/buildings") && method === "GET") return json([]);
    if (url.includes("/rest/v1/building_types") && method === "GET") return json([]);
    if (url.includes("/rest/v1/units") && method === "GET") return json([]);
    if (url.includes("/rest/v1/units") && method === "POST") {
      unitBatches += 1;
      if (options.failOnUnitBatch === unitBatches) {
        return json({ message: "canceling statement due to statement timeout" }, 500);
      }
      const rows = Array.isArray(body) ? body : [];
      return json(rows.map((_row, index) => ({ id: `unit-${unitBatches}-${index}` })));
    }
    if (url.includes("/rest/v1/units") && method === "DELETE") return json(null);
    if (method === "POST") return json([{ id: "created-1" }]);
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function request(
  file: File,
  options: { token?: string | null; removeMissing?: boolean; projectId?: string } = {},
) {
  const form = new FormData();
  form.append("file", file);
  form.append("projectId", options.projectId ?? PROJECT);
  form.append("mapping", JSON.stringify(suggestMapping(HEADERS)));
  form.append("removeMissing", String(options.removeMissing ?? false));
  const token = options.token === undefined ? "token" : options.token;
  return new Request("https://app.test/api/units/import", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: form,
  });
}

beforeEach(() => {
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
  process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
  delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
});

describe("server-side sheet import", () => {
  it("writes every row of a large sheet in batches and reports what landed", async () => {
    const calls = installFetch();
    const response = await handleUnitsImport(request(csv(450)));
    expect(response.status).toBe(200);
    const summary = (await response.json()) as { added: number; written: number };

    expect(summary.added).toBe(450);
    expect(summary.written).toBe(450);

    const unitPosts = calls.filter(
      (call) => call.url.includes("/rest/v1/units") && call.method === "POST",
    );
    // 450 rows is three requests, none of them holding the whole sheet.
    expect(unitPosts).toHaveLength(3);
    expect((unitPosts[0]?.body as unknown[]).length).toBe(200);
    expect((unitPosts[2]?.body as unknown[]).length).toBe(50);
    // Every row carries the caller's company, never one from the request.
    const first = (unitPosts[0]?.body as Array<Record<string, unknown>>)[0];
    expect(first?.["company_id"]).toBe(COMPANY);
  });

  it("leaves nothing behind when a batch fails part way through", async () => {
    const calls = installFetch({ failOnUnitBatch: 2 });
    const response = await handleUnitsImport(request(csv(450)));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("import_failed");
    expect(body.message).toContain("nothing was saved");

    // The 200 rows the first batch wrote are deleted again, by id.
    const deletes = calls.filter(
      (call) => call.url.includes("/rest/v1/units") && call.method === "DELETE",
    );
    expect(deletes).toHaveLength(1);
    expect(String(deletes[0]?.url)).toContain("unit-1-0");
    expect((deletes[0]?.body as unknown) ?? null).toBeNull();
  });

  it("refuses an agent", async () => {
    installFetch({ role: "agent" });
    const response = await handleUnitsImport(request(csv(1)));
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: string }).error).toBe("forbidden");
  });

  it("refuses a request with no session", async () => {
    installFetch();
    const response = await handleUnitsImport(request(csv(1), { token: null }));
    expect(response.status).toBe(401);
  });

  it("refuses a sheet whose columns do not cover the required fields", async () => {
    installFetch();
    // A sheet of something else entirely: no code, area or price column. It must
    // not import zero units and report success.
    const junk = new File(["Notes\nfree text\n"], "junk.csv", { type: "text/csv" });
    const response = await handleUnitsImport(request(junk));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; unmapped: string[] };
    expect(body.error).toBe("mapping_incomplete");
    expect(body.unmapped).toContain("Unit code");
  });

  it("says so when the file has no usable header row", async () => {
    installFetch();
    const empty = new File([""], "empty.csv", { type: "text/csv" });
    const response = await handleUnitsImport(request(empty));
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe("no_rows");
  });
});

describe("reading the company's existing rows before planning", () => {
  it("pages past the first thousand units instead of planning against a prefix", async () => {
    // PostgREST caps a response at 1,000 rows and says so with Content-Range.
    // A dedupe against the first page would re-import the other 400 units.
    const ranges: string[] = [];
    const all = Array.from({ length: 1400 }, (_, index) => ({
      id: `unit-${index}`,
      project_id: PROJECT,
      code: `EXISTING-${index}`,
    }));
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
      if (url.includes("/rest/v1/memberships"))
        return json([{ company_id: COMPANY, role: "admin" }]);
      if (url.includes("/rest/v1/projects") && method === "GET")
        return json([{ id: PROJECT, name: "Probe Four Tower" }]);
      if (url.includes("/rest/v1/buildings") && method === "GET") return json([]);
      if (url.includes("/rest/v1/building_types") && method === "GET") return json([]);
      if (url.includes("/rest/v1/units") && method === "GET") {
        const range = headers["Range"] ?? headers["range"] ?? "";
        ranges.push(range);
        const [from, to] = range.split("-").map(Number);
        const slice = all.slice(from, (to ?? 0) + 1);
        return new Response(JSON.stringify(slice), {
          status: 206,
          headers: {
            "content-type": "application/json",
            "content-range": `${from}-${to ?? 0}/${all.length}`,
          },
        });
      }
      if (method === "POST") return json([{ id: "created-1" }]);
      return json([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleUnitsImport(request(csv(2)));
    expect(response.status).toBe(200);
    expect(ranges).toEqual(["0-999", "1000-1999"]);
  });

  it("refuses to plan against a partial read", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
      if (url.includes("/rest/v1/memberships"))
        return json([{ company_id: COMPANY, role: "admin" }]);
      if (url.includes("/rest/v1/units") && method === "GET") {
        return new Response(
          JSON.stringify([{ id: "unit-0", project_id: PROJECT, code: "EXISTING-0" }]),
          {
            status: 206,
            headers: { "content-type": "application/json", "content-range": "0-0/1400" },
          },
        );
      }
      if (method === "GET") return json([]);
      return json([{ id: "created-1" }]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleUnitsImport(request(csv(2)));
    expect(response.status).toBeGreaterThanOrEqual(400);
    const body = (await response.json()) as { message?: string };
    expect(body.message ?? "").toMatch(/partial read|Read 1 of 1400/i);
  });
});

describe("importing into a project that is not the caller's", () => {
  it("refuses instead of writing units against another company's project", async () => {
    const calls = installFetch();
    const response = await handleUnitsImport(
      request(csv(3), { projectId: "00000000-0000-0000-0000-000000000099" }),
    );

    expect(response.status).toBe(404);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("not_found");
    expect(
      calls.some((call) => call.method === "POST" && call.url.includes("/rest/v1/units")),
    ).toBe(false);
  });
});
