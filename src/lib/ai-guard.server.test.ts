// @vitest-environment node
/**
 * Who may spend the workspace's AI key.
 *
 * Three things have to hold before a request reaches the provider: the caller is
 * signed in and their company comes from that session, the company is inside its
 * allowance, and the model is one the workspace offers. Each of these used to be
 * missing or assumed, so each one is pinned here, including that a refusal happens
 * before any call leaves the server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AI_LIMITS,
  checkAiLimits,
  checkCompanyDayQuota,
  modelRejection,
  resetAiLimits,
  resolveAiCaller,
} from "@/lib/ai-guard.server";
import { OPENROUTER_MODELS } from "@/lib/openrouter-models";
import { handleOpenRouterRequest } from "@/lib/openrouter.server";

type Call = { url: string; body: unknown };

/** Answers the auth and membership reads the way Supabase would, and counts upstream calls. */
function installFetch(options: {
  user?: { id: string } | null;
  membership?: string | null;
  authStatus?: number;
} = {}) {
  const calls: Call[] = [];
  const user = options.user === undefined ? { id: "user-1" } : options.user;
  const membership = options.membership === undefined ? "company-1" : options.membership;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        const status = options.authStatus ?? (user ? 200 : 401);
        return new Response(JSON.stringify(user ?? { error: "bad token" }), {
          status,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/rest/v1/memberships")) {
        return new Response(JSON.stringify(membership ? [{ company_id: membership }] : []), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  name: "BADYA",
                  developer_name: "Palm Hills",
                  location: "Badya, 6th of October City, West Cairo, Egypt",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return calls;
}

function completeRequest(body: Record<string, unknown> = {}, token: string | null = "token-1") {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: "https://app.test",
    "x-requested-with": "UnitOfferStudio",
  };
  if (token) headers["authorization"] = `Bearer ${token}`;
  return new Request("https://app.test/api/openrouter/complete", {
    method: "POST",
    headers,
    body: JSON.stringify({
      task: "extract_project",
      documentText: "Moon Heights, Palm Hills, West Cairo",
      ...body,
    }),
  });
}

function statusRequest(token: string | null = "token-1") {
  const headers: Record<string, string> = { origin: "https://app.test" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  return new Request("https://app.test/api/openrouter/status", { method: "GET", headers });
}

beforeEach(() => {
  process.env["OPENROUTER_API_KEY"] = "sk-or-secret-key-value";
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
  resetAiLimits();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env["OPENROUTER_API_KEY"];
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
  resetAiLimits();
});

describe("a signed-out caller", () => {
  it("is refused, and nothing reaches the provider", async () => {
    const calls = installFetch();

    const response = await handleOpenRouterRequest(completeRequest({}, null));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Sign in to use the AI features.",
      code: "auth_required",
    });
    expect(calls).toHaveLength(0);
  });

  it("is refused when the token does not verify", async () => {
    const calls = installFetch({ authStatus: 401 });

    const response = await handleOpenRouterRequest(completeRequest({}, "stale-token"));

    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("is refused when the server has no database configured", async () => {
    const calls = installFetch();
    delete process.env["SUPABASE_URL"];

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "AI is not available: the workspace database is not configured on this server.",
      code: "database_unconfigured",
    });
    expect(calls).toHaveLength(0);
  });

  it("cannot open the status route either, once the database is configured", async () => {
    installFetch();

    const response = await handleOpenRouterRequest(statusRequest(null));

    expect(response.status).toBe(401);
  });
});

describe("which company the caller is spending from", () => {
  it("comes from the session's membership row, never from the request body", async () => {
    const calls = installFetch({ membership: "company-1" });
    // Company 1's window is spent by other people, so the next call from company 1
    // must be refused. If the route charged the company named in the body instead,
    // this request would sail through.
    for (let i = 0; i < 4; i += 1) {
      for (let n = 0; n < AI_LIMITS.userPerWindow; n += 1) {
        checkAiLimits({ userId: `colleague-${i}`, companyId: "company-1" });
      }
    }

    const response = await handleOpenRouterRequest(
      completeRequest({ companyId: "company-2", company_id: "company-2" }),
    );

    expect(response.status).toBe(429);
    expect(((await response.json()) as { error: string }).error).toContain(
      "Your company has used the AI 120 times",
    );
    expect(calls).toHaveLength(0);
    // The company the body asked for was not charged and is still available.
    expect(checkAiLimits({ userId: "user-1", companyId: "company-2" })).toBeNull();
  });

  it("drops a company named in the body instead of forwarding it", async () => {
    const calls = installFetch({ membership: "company-1" });

    const response = await handleOpenRouterRequest(completeRequest({ companyId: "company-2" }));

    expect(response.status).toBe(200);
    const upstream = JSON.stringify(calls[0]?.body ?? {});
    expect(upstream).not.toContain("company-2");
    expect(upstream).not.toContain("companyId");
  });

  it("is refused when the person belongs to no company", async () => {
    const calls = installFetch({ membership: null });

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Your account is not in a company yet, so the AI is not available.",
      code: "no_company",
    });
    expect(calls).toHaveLength(0);
  });

  it("is read with the caller's own token", async () => {
    const seen: Array<Record<string, string>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/rest/v1/memberships")) {
          seen.push((init?.headers ?? {}) as Record<string, string>);
          return new Response(JSON.stringify([{ company_id: "company-1" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ id: "user-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    const caller = await resolveAiCaller({
      request: completeRequest({}, "token-9"),
      url: "https://db.test",
      anonKey: "anon",
    });

    expect(caller).toEqual({ userId: "user-1", companyId: "company-1" });
    expect(seen[0]?.["Authorization"]).toBe("Bearer token-9");
  });
});

describe("the allowance", () => {
  it("keeps the old per-person ceiling of thirty calls in ten minutes", () => {
    const caller = { userId: "user-1", companyId: "company-1" };
    for (let i = 0; i < AI_LIMITS.userPerWindow; i += 1) {
      expect(checkAiLimits(caller)).toBeNull();
    }

    const refused = checkAiLimits(caller);

    expect(refused?.status).toBe(429);
    expect(refused?.message).toContain("30 times in the last ten minutes");
    expect(refused?.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("caps a whole company, so one person cannot drain it", () => {
    let refused: ReturnType<typeof checkAiLimits> = null;
    for (let i = 0; i < AI_LIMITS.companyPerWindow + 1; i += 1) {
      // A different person each time, so only the company ceiling can trip.
      refused = checkAiLimits({ userId: `user-${i}`, companyId: "company-1" });
    }

    expect(refused?.status).toBe(429);
    expect(refused?.message).toContain("Your company has used the AI 120 times");
    // Another company is unaffected.
    expect(checkAiLimits({ userId: "user-x", companyId: "company-2" })).toBeNull();
  });

  it("caps a company's day, and says when it starts again", () => {
    const noon = Date.parse("2026-12-09T12:00:00Z");
    let refused: ReturnType<typeof checkCompanyDayQuota> = null;
    for (let i = 0; i < AI_LIMITS.companyPerDay; i += 1) {
      expect(checkCompanyDayQuota("company-1", noon)).toBeNull();
    }

    refused = checkCompanyDayQuota("company-1", noon);

    expect(refused?.status).toBe(429);
    expect(refused?.message).toContain("500 times today");
    expect(refused?.message).toContain("midnight UTC");
    // The next day starts clean.
    expect(checkCompanyDayQuota("company-1", Date.parse("2026-12-10T00:00:01Z"))).toBeNull();
    // And another company is untouched.
    expect(checkCompanyDayQuota("company-2", noon)).toBeNull();
  });

  it("refuses the request with a clear message instead of an empty answer", async () => {
    const calls = installFetch();
    const caller = { userId: "user-1", companyId: "company-1" };
    for (let i = 0; i < AI_LIMITS.userPerWindow; i += 1) checkAiLimits(caller);

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain("Try again in");
    expect(calls).toHaveLength(0);
  });

  it("lets a request through while the caller is inside the allowance", async () => {
    const calls = installFetch();

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("the model allow-list", () => {
  it("refuses a model that is not on the list, before any call is made", async () => {
    const calls = installFetch();

    const response = await handleOpenRouterRequest(completeRequest({ model: "evil/expensive-model" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Model "evil/expensive-model" is not on the workspace allow-list.',
      code: "model_not_allowed",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses an empty model name", () => {
    expect(modelRejection("  ")?.status).toBe(400);
  });

  it("accepts every model the workspace offers", () => {
    for (const entry of OPENROUTER_MODELS) {
      expect(modelRejection(entry.id)).toBeNull();
    }
  });

  it("does not spend the allowance on a refused model", async () => {
    const calls = installFetch();
    for (let i = 0; i < AI_LIMITS.userPerWindow + 5; i += 1) {
      const refused = await handleOpenRouterRequest(completeRequest({ model: "nope/not-allowed" }));
      expect(refused.status).toBe(400);
    }

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("the key", () => {
  it("never appears in a response body", async () => {
    installFetch();

    const status = await handleOpenRouterRequest(statusRequest());
    const statusText = await status.text();
    const complete = await handleOpenRouterRequest(completeRequest());
    const completeText = await complete.text();

    expect(statusText).not.toContain("sk-or-secret-key-value");
    expect(completeText).not.toContain("sk-or-secret-key-value");
  });

  it("is reported to the browser only as a yes or no", async () => {
    installFetch();

    const response = await handleOpenRouterRequest(statusRequest());
    const payload = (await response.json()) as Record<string, unknown>;

    expect(Object.keys(payload).sort()).toEqual(["configured", "defaultModel", "models"]);
    expect(payload["configured"]).toBe(true);
  });

  it("is sent to the provider as a bearer header, not in the body", async () => {
    const headers: Array<Record<string, string>> = [];
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/auth/v1/user")) {
          return new Response(JSON.stringify({ id: "user-1" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url.includes("/rest/v1/memberships")) {
          return new Response(JSON.stringify([{ company_id: "company-1" }]), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        headers.push((init?.headers ?? {}) as Record<string, string>);
        bodies.push(String(init?.body ?? ""));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    name: "BADYA",
                    developer_name: "Palm Hills",
                    location: "Badya, West Cairo, Egypt",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const response = await handleOpenRouterRequest(completeRequest());

    expect(response.status).toBe(200);
    expect(headers[0]?.["Authorization"]).toBe("Bearer sk-or-secret-key-value");
    // The key travels in the header only: the request body the browser sent, and the
    // body forwarded upstream, both carry no key material.
    expect(bodies[0]).not.toContain("sk-or-secret-key-value");
  });
});
