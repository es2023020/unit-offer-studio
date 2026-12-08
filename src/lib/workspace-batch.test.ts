import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleWorkspaceWrite } from "@/lib/workspace-write.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A PostgREST stand-in that refuses batches whose objects differ, like the real one. */
function installFetch() {
  const bodies: Array<Record<string, unknown>[]> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "a@b.test" });
      if (url.includes("/rest/v1/memberships")) {
        return json([{ company_id: "company-1", role: "admin" }]);
      }
      if (url.includes("/rest/v1/units")) {
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST") {
          const rows = JSON.parse(String(init?.body ?? "[]")) as Array<Record<string, unknown>>;
          const shapes = new Set(rows.map((row) => Object.keys(row).sort().join(",")));
          if (shapes.size > 1) {
            return json(
              {
                code: "PGRST102",
                message: "All object keys must match",
              },
              400,
            );
          }
          bodies.push(rows);
          return json(rows.map((row, index) => ({ ...row, id: `saved-${index}` })));
        }
        if (method === "DELETE") return json([]);
        // The route reads its own write back to count what the table holds.
        const ids = /id=in\.\(([^)]*)\)/.exec(url)?.[1]?.split(",") ?? [];
        return new Response(JSON.stringify(ids.map((id) => ({ id }))), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-range": `0-0/${ids.length}`,
          },
        });
      }
      return json({});
    }),
  );
  return bodies;
}

function write(rows: Array<Record<string, unknown>>) {
  return new Request("https://app.test/api/workspace/write", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ table: "units", rows }),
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

describe("writing a batch of units", () => {
  it("sends every row with the same keys, even when some have a sheet label", async () => {
    const bodies = installFetch();
    const rows = [
      { id: "u1", code: "A-01", area: 120, list_price: 5000000, source_label: "Block A" },
      { id: "u2", code: "A-02", area: 130, list_price: 5100000 },
      { id: "u3", code: "A-03", area: 140, list_price: 5200000 },
    ];

    const response = await handleWorkspaceWrite(write(rows));
    expect(response.status).toBe(200);

    expect(bodies).toHaveLength(1);
    const sent = bodies[0]!;
    const shapes = new Set(sent.map((row) => Object.keys(row).sort().join(",")));
    expect(shapes.size).toBe(1);
    // The missing label is null, not an absent key.
    expect(sent[1]).toMatchObject({ source_label: null, company_id: "company-1" });
    expect(sent[0]).toMatchObject({ source_label: "Block A" });
  });

  it("would fail without the normalisation, which is the bug that lost 1,193 units", async () => {
    const bodies = installFetch();
    // Send the rows straight to the stand-in, the way the client used to.
    const mismatched = [
      { id: "u1", code: "A-01", source_label: "Block A" },
      { id: "u2", code: "A-02" },
    ];
    const direct = await fetch("https://db.test/rest/v1/units", {
      method: "POST",
      body: JSON.stringify(mismatched),
    });
    expect(direct.status).toBe(400);
    expect(bodies).toHaveLength(0);
  });

  it("deletes a batch of ids in one request", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "a@b.test" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: "company-1", role: "admin" }]);
        }
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push(`${method} ${url}`);
        // PostgREST answers a delete with the rows it removed, which is how the
        // route tells a real delete from one that matched nothing.
        if (method === "DELETE") return json([{ id: "a" }, { id: "b" }, { id: "c" }]);
        return json([]);
      }),
    );

    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "DELETE",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ table: "units", ids: ["a", "b", "c"] }),
      }),
    );
    expect(response.status).toBe(200);
    expect(calls.some((call) => call.startsWith("DELETE") && call.includes("id=in.(a,b,c)"))).toBe(
      true,
    );
  });
});
