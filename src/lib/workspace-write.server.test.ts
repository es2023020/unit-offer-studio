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
    const deleteAt = order.findIndex((entry) =>
      entry.startsWith("DELETE brochure_pages?project_id="),
    );
    const postAt = order.findIndex((entry) => entry.startsWith("POST brochure_pages"));
    // The delete is part of the same request and happens first, so no other upload
    // can land between the two.
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(postAt).toBeGreaterThan(deleteAt);
  });
});

describe("recording the brochure file with the pages it came from", () => {
  function stub(calls: Array<{ method: string; url: string; body: string }>, patchOk = true) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, url, body: String(init?.body ?? "") });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: "admin" }]);
        }
        if (method === "PATCH" && url.includes("/rest/v1/projects")) {
          return patchOk ? json([{ id: "proj-1" }]) : json({ message: "permission denied" }, 403);
        }
        if (method === "DELETE") return json([]);
        if (method === "POST" && url.includes("/rest/v1/brochure_pages")) {
          return json([{ id: "p1" }]);
        }
        if (method === "GET" && url.includes("/rest/v1/brochure_pages")) {
          return json([{ id: "p1" }], 200, { "content-range": "0-0/1" });
        }
        return json([]);
      }),
    );
  }

  function send(projectPatch: Record<string, unknown>) {
    return handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "brochure_pages",
          rows: [{ id: "p1", project_id: "proj-1", page_number: 1 }],
          replaceProjectId: "proj-1",
          projectPatch,
        }),
      }),
    );
  }

  it("patches the project, scoped to the caller's company, before touching the pages", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    stub(calls);
    const response = await send({ brochure_pdf_path: "company/brochure/a.pdf" });
    expect(response.status).toBe(200);
    const patchAt = calls.findIndex(
      (call) => call.method === "PATCH" && call.url.includes("/rest/v1/projects"),
    );
    const deleteAt = calls.findIndex(
      (call) => call.method === "DELETE" && call.url.includes("/rest/v1/brochure_pages"),
    );
    expect(patchAt).toBeGreaterThanOrEqual(0);
    // The project filter is in the URL: a bare id could patch another company's row.
    expect(calls[patchAt]!.url).toContain(`company_id=eq.${COMPANY}`);
    expect(JSON.parse(calls[patchAt]!.body)).toMatchObject({
      brochure_pdf_path: "company/brochure/a.pdf",
    });
    expect(deleteAt).toBeGreaterThan(patchAt);
  });

  it("saves no pages when the project could not be told about the file", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    stub(calls, false);
    const response = await send({ brochure_pdf_path: "company/brochure/a.pdf" });
    expect(response.status).toBe(400);
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("refuses a project patch that does not name the project", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    stub(calls);
    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "brochure_pages",
          rows: [{ id: "p1", project_id: "proj-1", page_number: 1 }],
          projectPatch: { brochure_pdf_path: "company/brochure/a.pdf" },
        }),
      }),
    );
    expect(response.status).toBe(400);
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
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
        if (url.includes("/rest/v1/memberships"))
          return json([{ company_id: COMPANY, role: "admin" }]);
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

describe("writing as the service role, scoped to the caller's company", () => {
  const SERVICE = "service-key";

  function stub(calls: Array<{ method: string; url: string; auth: string }>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({
          method,
          url,
          auth: headers["Authorization"] ?? headers["authorization"] ?? "",
        });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: "admin" }]);
        }
        if (method === "PATCH" || method === "DELETE") return json([{ id: "row-1" }]);
        return json([]);
      }),
    );
  }

  beforeEach(() => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("updates with the service key, filtered by the company from the membership", async () => {
    const calls: Array<{ method: string; url: string; auth: string }> = [];
    stub(calls);
    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "PATCH",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ table: "projects", id: "proj-1", fields: { name: "X" } }),
      }),
    );
    expect(response.status).toBe(200);
    const patch = calls.find((call) => call.method === "PATCH");
    expect(patch?.auth).toBe(`Bearer ${SERVICE}`);
    // A bare id filter would reach another company's row through the service role.
    expect(patch?.url).toContain(`company_id=eq.${COMPANY}`);
  });

  it("deletes with the service key, filtered by the company", async () => {
    const calls: Array<{ method: string; url: string; auth: string }> = [];
    stub(calls);
    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "DELETE",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ table: "units", ids: ["u1", "u2"] }),
      }),
    );
    expect(response.status).toBe(200);
    const del = calls.find((call) => call.method === "DELETE");
    expect(del?.auth).toBe(`Bearer ${SERVICE}`);
    expect(del?.url).toContain(`company_id=eq.${COMPANY}`);
  });

  it("refuses an update that matched no row instead of calling it saved", async () => {
    // Same shape as the offers route: the caller is in one company and the id
    // belongs to another, so the company-scoped update returns nothing.
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, url });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: "company-2", role: "admin" }]);
        }
        if (method === "PATCH") return json([]);
        return json([]);
      }),
    );

    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "PATCH",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "projects",
          id: "proj-other-company",
          fields: { name: "X" },
        }),
      }),
    );

    expect(response.status).toBe(404);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("not_found");
    const patch = calls.find((call) => call.method === "PATCH");
    expect(patch?.url).toContain("company_id=eq.company-2");
  });

  it("still takes the company from the membership, never from the request body", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: "admin" }]);
        }
        if (method === "POST" && url.includes("/rest/v1/projects")) {
          bodies.push((JSON.parse(String(init?.body)) as Array<Record<string, unknown>>)[0]!);
          return json([{ id: "proj-9" }]);
        }
        if (method === "GET" && url.includes("/rest/v1/projects")) {
          return json([{ id: "proj-9" }], 200, { "content-range": "0-0/1" });
        }
        return json([]);
      }),
    );
    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/write", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({
          table: "projects",
          rows: [{ id: "proj-9", name: "Mine", company_id: "someone-else" }],
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(bodies[0]?.["company_id"]).toBe(COMPANY);
  });
});

describe("the server's own read of the projects", () => {
  function readRequest(query = "") {
    return new Request(`https://app.test/api/workspace/projects${query}`, {
      method: "GET",
      headers: { authorization: "Bearer token" },
    });
  }

  it("asks for the caller's company and ignores a company named in the request", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships"))
          return json([{ company_id: COMPANY, role: "admin" }]);
        if (url.includes("/rest/v1/projects")) return json([{ id: "proj-1", name: "Mine" }]);
        return json([]);
      }),
    );

    const response = await handleWorkspaceWrite(readRequest("?company_id=company-2"));

    expect(response.status).toBe(200);
    const body = (await response.json()) as { companyId: string; projects: unknown[] };
    expect(body.companyId).toBe(COMPANY);
    expect(body.projects).toEqual([{ id: "proj-1", name: "Mine" }]);
    const projectRead = calls.find((url) => url.includes("/rest/v1/projects"));
    expect(projectRead).toContain(`company_id=eq.${COMPANY}`);
    expect(projectRead).not.toContain("company-2");
  });

  it("reads nothing at all without a session", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return json({}, 401);
      }),
    );

    const response = await handleWorkspaceWrite(
      new Request("https://app.test/api/workspace/projects", { method: "GET" }),
    );

    expect(response.status).toBe(401);
    expect(calls.some((url) => url.includes("/rest/v1/projects"))).toBe(false);
  });
});

/**
 * Reading the rest of the workspace from the server.
 *
 * The app can load its rows from the database instead of the browser. These tests
 * hold that read to the two things that make it safe: the company comes from the
 * caller's membership, never from the request, and only a known collection can be
 * asked for.
 */
describe("reading a workspace collection", () => {
  function installRead(options: { fail?: boolean } = {}) {
    const calls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) return json([{ company_id: COMPANY, role: "admin" }]);
        if (options.fail) return json({ message: "nope" }, 500);
        return json([{ id: "u1", project_id: "p-1", list_price: 4500000 }]);
      }),
    );
    return calls;
  }

  const read = (path: string, token: string | null = "token") =>
    new Request(`https://app.test/api/workspace/${path}`, {
      method: "GET",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it("reads a collection for the caller's own company, in a stable order", async () => {
    const calls = installRead();
    const response = await handleWorkspaceWrite(read("units"));
    const body = (await response.json()) as {
      companyId: string;
      rows: Array<Record<string, unknown>>;
    };

    expect(response.status).toBe(200);
    expect(body.companyId).toBe(COMPANY);
    expect(body.rows[0]).toMatchObject({ id: "u1" });
    const readCall = calls.find((call) => call.url.includes("/rest/v1/units"))!;
    expect(readCall.url).toContain(`company_id=eq.${COMPANY}`);
    expect(readCall.url).toContain("order=id.asc");
    expect(readCall.method).toBe("GET");
  });

  it("narrows to one project when the request names one", async () => {
    const calls = installRead();
    await handleWorkspaceWrite(read("units?projectId=p-1"));
    const readCall = calls.find((call) => call.url.includes("/rest/v1/units"))!;
    expect(readCall.url).toContain("project_id=eq.p-1");
  });

  it("ignores a company the request tries to name", async () => {
    const calls = installRead();
    await handleWorkspaceWrite(read("units?company_id=eq.someone-else"));
    const readCall = calls.find((call) => call.url.includes("/rest/v1/units"))!;
    expect(readCall.url).not.toContain("someone-else");
  });

  it("refuses a collection that is not on the list", async () => {
    installRead();
    const response = await handleWorkspaceWrite(read("secrets"));
    expect(response.status).toBe(404);
  });

  it("refuses a caller with no session", async () => {
    installRead();
    const response = await handleWorkspaceWrite(read("units", null));
    expect(response.status).toBe(401);
  });

  it("says so when the database will not answer, instead of pretending it is empty", async () => {
    installRead({ fail: true });
    const response = await handleWorkspaceWrite(read("units"));
    expect(response.status).toBe(502);
  });
});

/**
 * The company's settings.
 *
 * They lived in the browser's copy, so two people in the same company could work
 * from two different answers. They belong to the company now: read by any member,
 * written only by an administrator, always the caller's own company.
 */
describe("company settings", () => {
  function install(role: string, options: { stored?: Record<string, unknown> } = {}) {
    const writes: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
        if (url.includes("/rest/v1/memberships")) return json([{ company_id: COMPANY, role }]);
        if (url.includes("/rest/v1/companies") && method === "PATCH") {
          writes.push({ url, body: JSON.parse(String(init?.body)) });
          return json([{ id: COMPANY }]);
        }
        if (url.includes("/rest/v1/companies")) {
          return json([{ id: COMPANY, settings: options.stored ?? {} }]);
        }
        return json([]);
      }),
    );
    return writes;
  }

  const call = (method: string, body?: unknown, token: string | null = "token") =>
    new Request("https://app.test/api/workspace/settings", {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it("reads the company's stored settings", async () => {
    install("agent", { stored: { defaultOfferValidityDays: 21 } });
    const response = await handleWorkspaceWrite(call("GET"));
    const body = (await response.json()) as { settings: Record<string, unknown> };
    expect(response.status).toBe(200);
    expect(body.settings["defaultOfferValidityDays"]).toBe(21);
  });

  it("reads an empty object for a company that never saved any", async () => {
    install("agent");
    const body = (await (await handleWorkspaceWrite(call("GET"))).json()) as {
      settings: Record<string, unknown>;
    };
    expect(body.settings).toEqual({});
  });

  it("lets an administrator write them, on the caller's own company", async () => {
    const writes = install("admin");
    const response = await handleWorkspaceWrite(
      call("PATCH", { settings: { aiModel: "openai/gpt-4o" } }),
    );
    expect(response.status).toBe(200);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.url).toContain(`companies?id=eq.${COMPANY}`);
    expect(writes[0]?.body).toMatchObject({ settings: { aiModel: "openai/gpt-4o" } });
  });

  it("refuses a sales agent, and writes nothing", async () => {
    const writes = install("agent");
    const response = await handleWorkspaceWrite(call("PATCH", { settings: { aiModel: "x" } }));
    expect(response.status).toBe(403);
    expect(writes).toHaveLength(0);
  });

  it("refuses something that is not an object", async () => {
    install("admin");
    const response = await handleWorkspaceWrite(call("PATCH", { settings: ["nope"] }));
    expect(response.status).toBe(400);
  });

  it("refuses a caller with no session", async () => {
    install("admin");
    const response = await handleWorkspaceWrite(call("GET", undefined, null));
    expect(response.status).toBe(401);
  });
});
