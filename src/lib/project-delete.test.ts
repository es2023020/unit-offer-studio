import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProjectDelete } from "@/lib/project-delete.server";

const COMPANY = "company-1";
const PROJECT = "project-1";

type Call = { url: string; method: string; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(options: {
  role?: string;
  owns?: boolean;
  liveProjects?: string[];
  storage?: Record<string, Array<{ name: string; id: string | null }>>;
  failTable?: string;
  failStorageList?: boolean;
}) {
  const calls: Call[] = [];
  const storage = options.storage ?? {};
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });

    if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
    if (url.includes("/rest/v1/memberships")) {
      return json([{ company_id: COMPANY, role: options.role ?? "admin" }]);
    }
    if (url.includes("/rest/v1/projects?")) {
      const byId = url.includes("?id=eq.");
      if (method === "GET") {
        if (!byId) return json((options.liveProjects ?? []).map((id) => ({ id })));
        return json(options.owns === false ? [] : [{ id: PROJECT, name: "Probe Four Tower" }]);
      }
      return json([{ id: PROJECT }]);
    }
    if (url.includes("/rest/v1/") && method === "DELETE") {
      const table = url.split("/rest/v1/")[1]?.split("?")[0] ?? "";
      if (table === options.failTable) return json({ message: "permission denied" }, 403);
      return json([{ id: "row-1" }, { id: "row-2" }]);
    }
    if (url.includes("/storage/v1/object/list/")) {
      if (options.failStorageList) return json({ message: "nope" }, 500);
      const prefix = String(body?.prefix ?? "");
      return json(storage[prefix] ?? []);
    }
    if (url.includes("/storage/v1/object/") && method === "DELETE") {
      return json([]);
    }
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function request(projectId: string | null = PROJECT, token: string | null = "token") {
  return new Request("https://app.test/api/projects/delete", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(projectId ? { projectId } : {}),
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

describe("deleting a project", () => {
  it("deletes every child table, then the project, then its files", async () => {
    const calls = installFetch({
      storage: {
        [`${COMPANY}/${PROJECT}/`]: [{ name: "brochure", id: null }],
        [`${COMPANY}/${PROJECT}/brochure/`]: [{ name: "page.pdf", id: "obj-1" }],
        [`${COMPANY}/`]: [
          { name: PROJECT, id: null },
          { name: "dead-project", id: null },
        ],
        [`${COMPANY}/dead-project/`]: [{ name: "left-behind.pdf", id: "obj-2" }],
      },
      liveProjects: [],
    });

    const response = await handleProjectDelete(request());
    const body = (await response.json()) as {
      ok: boolean;
      projectName: string;
      rows: Record<string, number>;
      objectsRemoved: number;
      orphansRemoved: number;
      storageError: string | null;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    // The screen names the project it deleted; the name comes from the row.
    expect(body.projectName).toBe("Probe Four Tower");
    expect(body.rows).toEqual({
      offers: 2,
      payment_plans: 2,
      project_documents: 2,
      brochure_pages: 2,
      units: 2,
      buildings: 2,
      building_types: 2,
      projects: 1,
    });
    expect(body.objectsRemoved).toBe(1);
    expect(body.orphansRemoved).toBe(1);
    expect(body.storageError).toBeNull();

    const deletedTables = calls
      .filter((call) => call.method === "DELETE" && call.url.includes("/rest/v1/"))
      .map((call) => call.url.split("/rest/v1/")[1]?.split("?")[0]);
    expect(deletedTables).toEqual([
      "offers",
      "payment_plans",
      "project_documents",
      "brochure_pages",
      "units",
      "buildings",
      "building_types",
      "projects",
    ]);

    const removedObjects = calls
      .filter((call) => call.method === "DELETE" && call.url.includes("/storage/v1/object/"))
      .flatMap((call) => (call.body as { prefixes: string[] }).prefixes);
    expect(removedObjects.sort()).toEqual(
      [`${COMPANY}/${PROJECT}/brochure/page.pdf`, `${COMPANY}/dead-project/left-behind.pdf`].sort(),
    );
  });

  it("keeps a live project's files", async () => {
    installFetch({
      storage: {
        [`${COMPANY}/`]: [
          { name: PROJECT, id: null },
          { name: "other-project", id: null },
        ],
        [`${COMPANY}/other-project/`]: [{ name: "keep.pdf", id: "obj-3" }],
      },
      liveProjects: ["other-project"],
    });

    const body = (await (await handleProjectDelete(request())).json()) as {
      orphansRemoved: number;
    };
    expect(body.orphansRemoved).toBe(0);
  });

  it("refuses an agent", async () => {
    installFetch({ role: "agent" });
    const response = await handleProjectDelete(request());
    expect(response.status).toBe(403);
  });

  it("refuses a project from another company", async () => {
    installFetch({ owns: false });
    const response = await handleProjectDelete(request());
    expect(response.status).toBe(404);
  });

  it("reports a table that would not delete instead of claiming success", async () => {
    installFetch({ failTable: "offers" });
    const response = await handleProjectDelete(request());
    const body = (await response.json()) as { ok?: boolean; message: string };
    expect(response.status).toBe(400);
    expect(body.ok).toBeUndefined();
    expect(body.message).toContain("offers");
  });

  it("names the files it could not remove", async () => {
    installFetch({ failStorageList: true });
    const response = await handleProjectDelete(request());
    const body = (await response.json()) as { ok: boolean; storageError: string | null };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.storageError).toContain("could not be listed");
  });

  it("needs a session", async () => {
    installFetch({});
    const response = await handleProjectDelete(request(PROJECT, null));
    expect(response.status).toBe(401);
  });
});
