// @vitest-environment node
/**
 * Reading the team.
 *
 * The list is the one read route that returns other people's names and addresses,
 * so where the company comes from matters more here than anywhere else. It must
 * come from the caller's membership, and a request that names a company of its
 * own must not be able to change that.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleTeamRequest } from "@/lib/team.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const MEMBERS = [
  { user_id: "user-1", email: "a@one.test", name: "A", role: "admin", created_at: "2026-12-01" },
];

function installFetch(options: { members: unknown[]; authUsers?: unknown[] }) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "a@one.test" });
      if (url.includes("/auth/v1/admin/users")) return json({ users: options.authUsers ?? [] });
      if (url.includes("/rest/v1/memberships") && url.includes("select=user_id")) {
        return json(options.members);
      }
      if (url.includes("/rest/v1/memberships")) {
        return json([{ company_id: "company-1", role: "admin" }]);
      }
      return json([]);
    }),
  );
  return urls;
}

function membersRequest(query = "") {
  return new Request(`https://app.test/api/team/members${query}`, {
    method: "GET",
    headers: { authorization: "Bearer token-1" },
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

describe("reading the team list", () => {
  it("asks for the caller's company, even when the request names another one", async () => {
    const urls = installFetch({ members: MEMBERS });

    const response = await handleTeamRequest(
      membersRequest("?company_id=eq.00000000-0000-0000-0000-000000000002"),
    );

    expect(response.status).toBe(200);
    const read = urls.find((url) => url.includes("select=user_id"));
    expect(read).toContain("company_id=eq.company-1");
    expect(read).not.toContain("00000000-0000-0000-0000-000000000002");
  });

  it("returns an empty list, not another company's rows, when the database gives none", async () => {
    installFetch({ members: [] });

    const response = await handleTeamRequest(membersRequest("?company_id=eq.company-2"));
    const body = (await response.json()) as { members?: unknown[] };

    expect(response.status).toBe(200);
    expect(body.members).toEqual([]);
  });
});

describe("a deactivated member", () => {
  const TWO_MEMBERS = [
    { user_id: "user-1", email: "a@one.test", name: "A", role: "admin", created_at: "2026-12-01" },
    { user_id: "user-2", email: "b@one.test", name: "B", role: "agent", created_at: "2026-12-02" },
  ];

  it("comes back marked inactive, and an active one stays active", async () => {
    installFetch({
      members: TWO_MEMBERS,
      authUsers: [
        { id: "user-1", banned_until: null },
        { id: "user-2", banned_until: "2126-01-01T00:00:00Z" },
      ],
    });

    const response = await handleTeamRequest(membersRequest());
    const body = (await response.json()) as {
      members: Array<{ user_id: string; active: boolean | null }>;
    };

    expect(response.status).toBe(200);
    expect(body.members.find((m) => m.user_id === "user-1")?.active).toBe(true);
    expect(body.members.find((m) => m.user_id === "user-2")?.active).toBe(false);
  });

  it("is shown as active again once the ban is lifted", async () => {
    installFetch({
      members: TWO_MEMBERS,
      authUsers: [
        { id: "user-1", banned_until: null },
        { id: "user-2", banned_until: "2026-01-01T00:00:00Z" },
      ],
    });

    const response = await handleTeamRequest(membersRequest());
    const body = (await response.json()) as {
      members: Array<{ user_id: string; active: boolean | null }>;
    };

    expect(body.members.find((m) => m.user_id === "user-2")?.active).toBe(true);
  });

  it("reports no state at all rather than a wrong one when auth cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "a@one.test" });
        if (url.includes("/auth/v1/admin/users")) return json({ message: "denied" }, 403);
        if (url.includes("/rest/v1/memberships") && url.includes("select=user_id")) {
          return json(TWO_MEMBERS);
        }
        return json([{ company_id: "company-1", role: "admin" }]);
      }),
    );

    const response = await handleTeamRequest(membersRequest());
    const body = (await response.json()) as {
      members: Array<{ user_id: string; active: boolean | null }>;
    };

    expect(response.status).toBe(200);
    expect(body.members.every((m) => m.active === null)).toBe(true);
  });
});
