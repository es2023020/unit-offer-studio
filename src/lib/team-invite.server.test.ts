// @vitest-environment node
/**
 * Inviting a teammate by email.
 *
 * The account must not be created by this route, and no password may pass through it: the
 * invitation row is what the sign-up trigger turns into a membership, and Supabase sends the
 * magic link. If the email cannot be sent, the invitation must not be left behind, or an
 * address could claim a seat nobody delivered.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleTeamRequest } from "@/lib/team.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Call = { url: string; method: string; body: unknown };

function installFetch(options: { inviteOk: boolean; inviteBody?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method, body });
      if (url.endsWith("/auth/v1/user")) return json({ id: "admin-1", email: "admin@test" });
      if (url.includes("/rest/v1/memberships")) return json([{ company_id: "company-1", role: "admin" }]);
      if (url.includes("/rest/v1/project_invites") && method === "POST") {
        return json([{ id: "invite-1" }]);
      }
      if (url.endsWith("/auth/v1/invite")) {
        return options.inviteOk
          ? json({ id: "new-user" })
          : json(options.inviteBody ?? { message: "email failed" }, 500);
      }
      if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
      return json([]);
    }),
  );
  return calls;
}

function inviteRequest() {
  return new Request("https://app.test/api/team/invites", {
    method: "POST",
    headers: { authorization: "Bearer token-1", "content-type": "application/json" },
    body: JSON.stringify({ email: "Agent@Example.com", name: "Agent" }),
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

describe("invite by email", () => {
  it("sends the magic link and writes the invitation with the caller's company", async () => {
    const calls = installFetch({ inviteOk: true });
    const response = await handleTeamRequest(inviteRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ invited: "agent@example.com" });

    const inviteRow = calls.find(
      (call) => call.url.includes("/rest/v1/project_invites") && call.method === "POST",
    );
    expect(inviteRow?.body).toMatchObject({
      company_id: "company-1",
      email: "agent@example.com",
      role: "agent",
    });

    const email = calls.find((call) => call.url.endsWith("/auth/v1/invite"));
    expect(email?.body).toMatchObject({ email: "agent@example.com" });
    // No password travels through this route.
    expect(JSON.stringify(email?.body ?? {})).not.toMatch(/password/i);
  });

  it("tells the admin why the email failed instead of pasting the provider's answer", async () => {
    installFetch({
      inviteOk: false,
      inviteBody: {
        code: 400,
        error_code: "email_address_invalid",
        msg: 'Email address "agent@example.com" is invalid',
      },
    });
    const response = await handleTeamRequest(inviteRequest());
    expect(response.status).toBe(502);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe(
      "That address was refused as an invalid email. Check it and try again.",
    );
    // Nothing of the provider's payload reaches the screen: no code, no JSON, no field names.
    expect(body.message).not.toContain("error_code");
    expect(body.message).not.toContain("email_address_invalid");
    expect(body.message).not.toContain("{");
  });

  it("removes the invitation when the email cannot be sent", async () => {
    const calls = installFetch({ inviteOk: false });
    const response = await handleTeamRequest(inviteRequest());
    expect(response.status).toBe(502);
    const deleted = calls.find(
      (call) => call.url.includes("/rest/v1/project_invites") && call.method === "DELETE",
    );
    expect(deleted).toBeDefined();
  });
});
