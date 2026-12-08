// @vitest-environment node
/**
 * What the delete branch of the write route answers.
 *
 * A delete that names its rows and removes nothing used to answer ok with an
 * empty list. That is how a broken delete looked like a working one: the offer
 * stayed on screen, the toast said nothing, and the row was still there on the
 * next read. These tests hold the route to three things: the id path is
 * reachable, a filter on an id is allowed (only a project id used to be), and a
 * delete that matched nothing is a 404 rather than a success. The project-wide
 * replace is the one delete that may legitimately clear zero rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleWorkspaceWrite } from "@/lib/workspace-write.server";

const COMPANY = "company-1";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(deleted: Array<{ id: string }>) {
  const calls: Array<{ url: string; method: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ url, method });
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
      if (url.includes("/rest/v1/memberships"))
        return json([{ company_id: COMPANY, role: "admin" }]);
      if (method === "DELETE") return json(deleted);
      return json([]);
    }),
  );
  return calls;
}

function del(body: Record<string, unknown>) {
  return new Request("https://app.test/api/workspace/write", {
    method: "DELETE",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const OFFER = "d8a97f6e-ffce-46cc-87b2-3fbd0d80d949";

beforeEach(() => {
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
});

describe("deleting rows through the write route", () => {
  it("deletes one row by id and answers what it removed", async () => {
    const calls = installFetch([{ id: OFFER }]);
    const response = await handleWorkspaceWrite(del({ table: "offers", id: OFFER }));
    expect(response.status).toBe(200);
    const deleteCall = calls.find((call) => call.method === "DELETE");
    expect(deleteCall?.url).toContain(`id=eq.${OFFER}`);
    expect(deleteCall?.url).toContain(`company_id=eq.${COMPANY}`);
  });

  it("answers 404 when the id deleted nothing", async () => {
    installFetch([]);
    const response = await handleWorkspaceWrite(del({ table: "offers", id: OFFER }));
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("not_found");
  });

  it("accepts a filter on an id, and answers 404 when it removed nothing", async () => {
    const calls = installFetch([]);
    const response = await handleWorkspaceWrite(del({ table: "offers", filter: { id: OFFER } }));
    expect(response.status).toBe(404);
    const deleteCall = calls.find((call) => call.method === "DELETE");
    expect(deleteCall?.url).toContain(`id=eq.${OFFER}`);
  });

  it("answers 404 when a batch of ids removed nothing", async () => {
    installFetch([]);
    const response = await handleWorkspaceWrite(del({ table: "units", ids: ["a", "b"] }));
    expect(response.status).toBe(404);
  });

  it("stays quiet for a project-wide replace, which may legitimately clear nothing", async () => {
    installFetch([]);
    const response = await handleWorkspaceWrite(
      del({ table: "brochure_pages", filter: { project_id: "project-1" } }),
    );
    expect(response.status).toBe(200);
  });

  it("still refuses a filter on a column nobody allowed", async () => {
    installFetch([{ id: OFFER }]);
    const response = await handleWorkspaceWrite(
      del({ table: "offers", filter: { client_name: "Anyone" } }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe("Nothing to delete.");
  });
});
