// @vitest-environment node
/**
 * Removing a member.
 *
 * Deactivating keeps the row, so before this route a company had no way to take
 * someone off the team at all. What it deletes is an account, so the rules are
 * pinned here: one id, an administrator of the same company, never yourself,
 * never the last administrator, and nothing reported as removed that was not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleTeamRequest } from "@/lib/team.server";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Setup = {
  callerRole?: string;
  target?: { email: string; role: string } | null;
  admins?: number;
  deleteStatus?: number;
  deleteBody?: unknown;
};

function installFetch(setup: Setup = {}) {
  const deleted: string[] = [];
  const audits: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/auth/v1/user")) return json({ id: ADMIN_ID, email: "admin@one.test" });
      if (url.includes("/auth/v1/admin/users/") && method === "DELETE") {
        deleted.push(url);
        return setup.deleteStatus && setup.deleteStatus >= 400
          ? json(setup.deleteBody ?? { message: "nope" }, setup.deleteStatus)
          : json({});
      }
      if (url.includes("/rest/v1/memberships") && url.includes("role=eq.admin")) {
        return json(
          Array.from({ length: setup.admins ?? 2 }, (_, i) => ({ user_id: i === 0 ? ADMIN_ID : AGENT_ID })),
        );
      }
      if (url.includes("/rest/v1/memberships") && url.includes("select=email,role")) {
        return json(setup.target === null ? [] : [setup.target ?? { email: "b@one.test", role: "agent" }]);
      }
      if (url.includes("/rest/v1/memberships")) {
        return json([{ company_id: "company-1", role: setup.callerRole ?? "admin" }]);
      }
      if (url.includes("/rest/v1/audit_logs")) {
        const rows = JSON.parse(String(init?.body)) as Array<Record<string, unknown>>;
        audits.push(rows[0] ?? {});
        return json([{ id: "audit-1" }]);
      }
      return json([]);
    }),
  );
  return { deleted, audits };
}

function removeRequest(userId: unknown) {
  return new Request("https://app.test/api/team/members", {
    method: "DELETE",
    headers: { authorization: "Bearer token-1", "content-type": "application/json" },
    body: JSON.stringify({ user_id: userId }),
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

describe("an administrator removing a member", () => {
  it("deletes that one account and leaves the audit trail", async () => {
    const { deleted, audits } = installFetch();

    const response = await handleTeamRequest(removeRequest(AGENT_ID));
    const body = (await response.json()) as { removed?: boolean; user_id?: string };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ removed: true, user_id: AGENT_ID });
    expect(deleted).toEqual([`https://db.test/auth/v1/admin/users/${AGENT_ID}`]);
    expect(audits[0]).toMatchObject({ action: "member.removed", entity_id: AGENT_ID });
  });

  it("cannot remove their own account", async () => {
    const { deleted } = installFetch();

    const response = await handleTeamRequest(removeRequest(ADMIN_ID));

    expect(response.status).toBe(400);
    expect(deleted).toEqual([]);
  });

  it("cannot remove the last administrator", async () => {
    const { deleted } = installFetch({ target: { email: "a@one.test", role: "admin" }, admins: 1 });

    const response = await handleTeamRequest(removeRequest(OTHER_ID));
    const body = (await response.json()) as { message?: string };

    expect(response.status).toBe(400);
    expect(body.message).toContain("at least one administrator");
    expect(deleted).toEqual([]);
  });

  it("takes one account id, never a list or a pattern", async () => {
    const { deleted } = installFetch();

    for (const id of ["*", "in.(a,b)", `${AGENT_ID},${OTHER_ID}`, ""]) {
      const response = await handleTeamRequest(removeRequest(id));
      expect(response.status).toBe(400);
    }
    expect(deleted).toEqual([]);
  });

  it("is refused to anyone who is not an administrator", async () => {
    const { deleted } = installFetch({ callerRole: "agent" });

    const response = await handleTeamRequest(removeRequest(AGENT_ID));

    expect(response.status).toBe(403);
    expect(deleted).toEqual([]);
  });

  it("cannot reach a person from another company", async () => {
    const { deleted } = installFetch({ target: null });

    const response = await handleTeamRequest(removeRequest(OTHER_ID));

    expect(response.status).toBe(404);
    expect(deleted).toEqual([]);
  });

  it("does not claim a removal the database refused", async () => {
    const { deleted } = installFetch({
      deleteStatus: 400,
      deleteBody: { message: "Database error deleting user" },
    });

    const response = await handleTeamRequest(removeRequest(AGENT_ID));
    const body = (await response.json()) as { removed?: boolean; message?: string };

    expect(deleted).toHaveLength(1);
    expect(response.status).toBe(400);
    expect(body.removed).toBeUndefined();
    expect(body.message).toContain("Database error deleting user");
  });
});
