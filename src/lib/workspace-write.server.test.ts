// @vitest-environment node
/**
 * The write route's read-back.
 *
 * An insert's response is what PostgREST chose to return, not what the table
 * holds: under row level security an insert can succeed and return nothing, and
 * the screen then reports "saved" while the table stays empty (which is exactly
 * what the brochure pages did). These tests hold the route to the row count it
 * reads back from the database afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleWorkspaceWrite } from "@/lib/workspace-write.server";

const COMPANY = "company-1";

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function installFetch(options: { representation: Array<{ id: string }>; visible: number | null }) {
  const calls: Array<{ url: string; method: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ url, method });
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
      if (url.includes("/rest/v1/memberships")) {
        return json([{ company_id: COMPANY, role: "admin" }]);
      }
      if (method === "GET" && url.includes("/rest/v1/brochure_pages")) {
        if (options.visible === null) return json({ message: "nope" }, 500);
        return json([{ id: "p1" }], 200, {
          "content-range": `0-0/${options.visible}`,
        });
      }
      if (method === "POST") return json(options.representation);
      return json([]);
    }),
  );
  return calls;
}

function request(rows: Array<Record<string, unknown>>) {
  return new Request("https://app.test/api/workspace/write", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ table: "brochure_pages", rows }),
  });
}

const ROWS = [
  { id: "p1", project_id: "proj-1", page_number: 1, image_path: "a.png", page_type: "cover" },
  { id: "p2", project_id: "proj-1", page_number: 2, image_path: "b.png", page_type: "overview" },
];

beforeEach(() => {
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
});

describe("writing rows and reading them back", () => {
  it("reports the count the database returns when every row is there", async () => {
    installFetch({ representation: [{ id: "p1" }, { id: "p2" }], visible: 2 });
    const response = await handleWorkspaceWrite(request(ROWS));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { written: number };
    expect(body.written).toBe(2);
  });

  it("refuses to call it saved when the database kept fewer rows than were sent", async () => {
    // The insert came back with both rows, but the table only holds one: this is
    // the brochure case, and it must not read as a save.
    installFetch({ representation: [{ id: "p1" }, { id: "p2" }], visible: 1 });
    const response = await handleWorkspaceWrite(request(ROWS));
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: string; message: string; written: number };
    expect(body.error).toBe("write_unverified");
    expect(body.written).toBe(1);
    expect(body.message).toContain("kept 1 of 2");
  });

  it("says the save is unverified when the read-back itself fails", async () => {
    installFetch({ representation: [{ id: "p1" }, { id: "p2" }], visible: null });
    const response = await handleWorkspaceWrite(request(ROWS));
    expect(response.status).toBe(202);
    expect(((await response.json()) as { error: string }).error).toBe("unverified");
  });
});

describe("replacing a project's rows in one request", () => {
  it("clears the old rows before writing the new ones, and counts what landed", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, url });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: "admin" }]);
        }
        if (method === "DELETE") return json([]);
        if (method === "POST" && url.includes("/rest/v1/brochure_pages")) {
          return json([{ id: "p1" }, { id: "p2" }]);
        }
        if (method === "GET" && url.includes("/rest/v1/brochure_pages")) {
          return json([{ id: "p1" }], 200, { "content-range": "0-0/2" });
        }
        return json([]);
      }),
    );

    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "brochure_pages",
          rows: ROWS,
          replaceProjectId: "proj-1",
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(((await response.json()) as { written: number }).written).toBe(2);

    const order = calls.map((call) => `${call.method} ${call.url.split("/rest/v1/")[1] ?? ""}`);
    const deleteAt = order.findIndex((entry) => entry.startsWith("DELETE brochure_pages?project_id="));
    const postAt = order.findIndex((entry) => entry.startsWith("POST brochure_pages"));
    // The delete is part of the same request and happens first, so no other upload
    // can land between the two.
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(postAt).toBeGreaterThan(deleteAt);
  });
});

describe("creating a payment plan", () => {
  it("sends the company and the author, which the table requires", async () => {
    // A plan is required before any offer can be created. The row the browser
    // builds has no company_id, so the route has to supply it or the insert is
    // refused and the plan silently never lands.
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) return json([{ company_id: COMPANY, role: "admin" }]);
        if (method === "POST" && url.includes("/rest/v1/payment_plans")) {
          bodies.push(JSON.parse(String(init?.body))[0] as Record<string, unknown>);
          return json([{ id: "plan-1" }]);
        }
        if (method === "GET" && url.includes("/rest/v1/payment_plans")) {
          return json([{ id: "plan-1" }], 200, { "content-range": "0-0/1" });
        }
        if (method === "POST") return json([{ id: "plan-1" }]);
        return json([]);
      }),
    );
    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "payment_plans",
          rows: [{ id: "plan-1", project_id: "proj-1", name: "Probe Plan", schedule: [] }],
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(bodies[0]?.["company_id"]).toBe(COMPANY);
    expect(bodies[0]?.["name"]).toBe("Probe Plan");
  });
});
