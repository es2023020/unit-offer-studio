// @vitest-environment node
/**
 * An agent creating an offer.
 *
 * Two things used to make this a dead end: the database rule refused an agent's
 * offer instead of holding it for approval, and the row the browser builds has no
 * company or author of its own. The rule now sets the pending state itself
 * (20261207180000_offer_insert_sets_pending_approval.sql), and these tests pin
 * what the route must supply so the insert is accepted at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleOffersWrite } from "@/lib/offers-write.server";

const COMPANY = "company-1";

/** Offer updates that actually reached the database, so a refusal can be checked. */
const patched: Array<Record<string, unknown>> = [];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(role: string, currentStatus = "draft") {
  const posted: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "agent@test" });
      if (url.includes("/rest/v1/memberships")) return json([{ company_id: COMPANY, role }]);
      if (url.includes("/rest/v1/offers") && method === "POST") {
        posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json([{ id: "offer-1", approval_status: "pending_approval" }]);
      }
      if (url.includes("/rest/v1/offers") && method === "PATCH") {
        patched.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json([{ id: "offer-1" }]);
      }
      if (url.includes("/rest/v1/offers") && method === "GET") {
        // The stored row the route reads to decide whether a status move is the
        // salesperson's own step (a draft going out) or an administrator's.
        return json([{ id: "offer-1", status: currentStatus }]);
      }
      if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
      return json([]);
    }),
  );
  return posted;
}

function postOffer(body: Record<string, unknown>) {
  return new Request("https://app.test/api/offers", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  patched.length = 0;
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

describe("an offer created by an agent", () => {
  it("is written with the server's company and author, not the client's", async () => {
    const posted = installFetch("agent");
    const response = await handleOffersWrite(
      postOffer({
        id: "offer-1",
        project_id: "proj-1",
        unit_id: "unit-1",
        client_name: "Probe Client",
        // A client that names its own company must not be believed.
        company_id: "some-other-company",
      }),
    );
    expect(response.status).toBe(200);
    expect(posted[0]?.["company_id"]).toBe(COMPANY);
    expect(posted[0]?.["created_by"]).toBe("user-1");
    expect(posted[0]?.["client_name"]).toBe("Probe Client");
    // The database rule requires this state; the person filling the form cannot
    // see it, so the server sets it rather than letting the insert be refused.
    expect(posted[0]?.["approval_status"]).toBe("pending_approval");
    expect(posted[0]?.["approval_reason"]).toBe("Created by an agent");
  });

  it("lets an admin's offer through as approved", async () => {
    const posted = installFetch("admin");
    await handleOffersWrite(
      postOffer({ id: "offer-2", project_id: "proj-1", unit_id: "unit-1", client_name: "Probe" }),
    );
    expect(posted[0]?.["approval_status"]).toBe("approved");
  });

  it("does not turn an agent's offer into a refusal", async () => {
    installFetch("agent");
    const response = await handleOffersWrite(
      postOffer({ id: "offer-1", project_id: "proj-1", unit_id: "unit-1", client_name: "Probe" }),
    );
    const body = (await response.json()) as { ok?: boolean; error?: string };
    expect(response.status).toBe(200);
    expect(body.error).toBeUndefined();
  });
});

describe("an approval decision", () => {
  it("is a write that names the decision, not a repaint", async () => {
    // Clicking Approve used to change the badge locally and send nothing.
    const posted: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "admin@test" });
        if (url.includes("/rest/v1/memberships"))
          return json([{ company_id: COMPANY, role: "admin" }]);
        if (url.includes("/rest/v1/rpc/review_offer_approval") && method === "POST") {
          posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return json({ id: "offer-1", approval_status: "approved" });
        }
        if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
        return json([]);
      }),
    );
    const response = await handleOffersWrite(
      new Request("https://app.test/api/offers/approve", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ offerId: "offer-1", decision: "approved", reason: "within cap" }),
      }),
    );
    expect(response.status).toBe(200);
    expect(posted[0]?.["_offer_id"]).toBe("offer-1");
    expect(posted[0]?.["_decision"]).toBe("approved");
    expect(posted[0]?.["_reason"]).toBe("within cap");
  });

  it("leaves the row alone when the database refuses the decision", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "admin@test" });
        if (url.includes("/rest/v1/memberships"))
          return json([{ company_id: COMPANY, role: "admin" }]);
        if (url.includes("/rest/v1/rpc/review_offer_approval")) {
          return json({ message: "not allowed" }, 403);
        }
        return json([]);
      }),
    );
    const response = await handleOffersWrite(
      new Request("https://app.test/api/offers/approve", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ offerId: "offer-1", decision: "approved" }),
      }),
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("write_failed");
  });
});

describe("offers are written as the service role, scoped to the company", () => {
  const SERVICE = "service-key";

  beforeEach(() => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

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
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "admin@test" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: "admin" }]);
        }
        if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
        return json([{ id: "offer-1" }]);
      }),
    );
  }

  it("updates an offer with the service key and the company filter", async () => {
    const calls: Array<{ method: string; url: string; auth: string }> = [];
    stub(calls);
    const response = await handleOffersWrite(
      new Request("https://app.test/api/offers", {
        method: "PATCH",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ id: "offer-1", fields: { status: "sent" } }),
      }),
    );
    expect(response.status).toBe(200);
    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.includes("/rest/v1/offers"),
    );
    expect(patch?.auth).toBe(`Bearer ${SERVICE}`);
    expect(patch?.url).toContain(`company_id=eq.${COMPANY}`);
  });

  it("calls the approval function as the caller, so it can see who is approving", async () => {
    // review_offer_approval() is security definer and reads auth.uid() to check the
    // caller is an admin. Sent with the service key, that check would see no user
    // and every approval would be attributed to nobody.
    const calls: Array<{ method: string; url: string; auth: string }> = [];
    stub(calls);
    const response = await handleOffersWrite(
      new Request("https://app.test/api/offers/approve", {
        method: "POST",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ offerId: "offer-1", decision: "approved" }),
      }),
    );
    expect(response.status).toBe(200);
    const rpc = calls.find((call) => call.url.includes("rpc/review_offer_approval"));
    expect(rpc?.auth).toBe("Bearer token");
  });
});

describe("an offer that belongs to another company", () => {
  it("is refused instead of being reported as saved", async () => {
    // The caller is in company-2 and the offer id belongs to company-1. The route
    // scopes the update to the caller's company, so the database returns no rows.
    // Answering 200 there would report an edit that never happened, and would then
    // write an audit row about an offer the caller cannot even see.
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, url });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-2", email: "b@test" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: "company-2", role: "admin" }]);
        }
        if (url.includes("/rest/v1/offers") && method === "PATCH") return json([]);
        if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
        return json([]);
      }),
    );

    const response = await handleOffersWrite(
      new Request("https://app.test/api/offers", {
        method: "PATCH",
        headers: { authorization: "Bearer token", "content-type": "application/json" },
        body: JSON.stringify({ id: "offer-in-company-1", fields: { status: "sent" } }),
      }),
    );

    expect(response.status).toBe(404);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("not_found");
    expect(calls.some((call) => call.url.includes("/rest/v1/audit_logs"))).toBe(false);
    const patch = calls.find((call) => call.method === "PATCH");
    expect(patch?.url).toContain("company_id=eq.company-2");
  });
});

/**
 * An agent changing an offer's status.
 *
 * The tenancy rule already said a non-admin may not change an offer's status,
 * and the database enforced it by refusing the write without a word: the agent
 * saw the old status come back and no reason for it. The route now refuses it in
 * words, before the database is asked at all.
 */
describe("an offer status change by an agent", () => {
  function patchOffer(fields: Record<string, unknown>) {
    return new Request("https://app.test/api/offers", {
      method: "PATCH",
      headers: { authorization: "Bearer token", "content-type": "application/json" },
      body: JSON.stringify({ id: "offer-1", fields }),
    });
  }

  it("cannot accept the offer on the client's behalf", async () => {
    installFetch("agent");

    const response = await handleOffersWrite(patchOffer({ status: "accepted" }));
    const body = (await response.json()) as { error?: string; message?: string };

    expect(response.status).toBe(403);
    expect(body.message).toContain("administrator's decision");
    expect(patched).toHaveLength(0);
  });

  it("marks his own draft as sent, and the row is written with that status", async () => {
    installFetch("agent", "draft");

    const response = await handleOffersWrite(patchOffer({ status: "sent" }));

    expect(response.status).toBe(200);
    expect(patched).toHaveLength(1);
    expect(patched[0]?.["status"]).toBe("sent");
  });

  it("cannot pull a sent offer back to a draft", async () => {
    installFetch("agent", "sent");

    const response = await handleOffersWrite(patchOffer({ status: "draft" }));

    expect(response.status).toBe(403);
    expect(patched).toHaveLength(0);
  });

  it("cannot expire an offer that is already out", async () => {
    installFetch("agent", "sent");

    const response = await handleOffersWrite(patchOffer({ status: "expired" }));

    expect(response.status).toBe(403);
    expect(patched).toHaveLength(0);
  });

  it("never lets a status change on an offer outside his company reach the database", async () => {
    installFetch("agent");
    const inner = globalThis.fetch as unknown as (i: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/rest/v1/offers") && method === "GET") return json([]);
      return inner(input, init);
    }));

    const response = await handleOffersWrite(patchOffer({ status: "sent" }));

    expect(response.status).toBe(404);
    expect(patched).toHaveLength(0);
  });

  it("still lets the same agent edit everything else on the offer", async () => {
    installFetch("agent");

    const response = await handleOffersWrite(patchOffer({ notes: "Called the client" }));

    expect(response.status).toBe(200);
    expect(patched).toHaveLength(1);
    expect(patched[0]?.["status"]).toBeUndefined();
  });

  it("re-opens a manager's decision when the document itself changes", async () => {
    installFetch("agent");

    const response = await handleOffersWrite(
      patchOffer({ snapshot: { unit: { code: "D2A8-02-0213" } } }),
    );

    expect(response.status).toBe(200);
    expect(patched[0]?.["approval_status"]).toBe("pending_approval");
    expect(String(patched[0]?.["approval_reason"])).toContain("Edited");
  });

  it("leaves an administrator's own edit approved", async () => {
    installFetch("admin");

    await handleOffersWrite(patchOffer({ snapshot: { unit: { code: "D2A8-02-0213" } } }));

    expect(patched[0]?.["approval_status"]).toBeUndefined();
  });

  it("is allowed for an administrator", async () => {
    installFetch("admin");

    const response = await handleOffersWrite(patchOffer({ status: "accepted" }));

    expect(response.status).toBe(200);
    expect(patched[0]?.["status"]).toBe("accepted");
  });
});

describe("opening a WhatsApp draft is not a send", () => {
  type Call = { method: string; url: string; body: string };

  function stub(calls: Call[], options: { role?: string; owned?: unknown } = {}) {
    const owned = options.owned ?? [{ id: "offer-1" }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, url, body: typeof init?.body === "string" ? init.body : "" });
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "agent@test" });
        if (url.includes("/rest/v1/memberships")) {
          return json([{ company_id: COMPANY, role: options.role ?? "agent" }]);
        }
        if (url.includes("/rest/v1/audit_logs")) return json([{ id: "audit-1" }]);
        if (url.includes("/rest/v1/offers") && method === "GET") return json(owned);
        return json([{ id: "offer-1" }]);
      }),
    );
  }

  function draft(number = "+201029324783") {
    return new Request("https://app.test/api/offers", {
      method: "PATCH",
      headers: { authorization: "Bearer token", "content-type": "application/json" },
      body: JSON.stringify({ id: "offer-1", draftShared: { channel: "whatsapp", number } }),
    });
  }

  it("records the number and leaves the offer's status alone", async () => {
    const calls: Call[] = [];
    stub(calls);
    const response = await handleOffersWrite(draft());
    expect(response.status).toBe(200);
    expect(
      calls.some((call) => call.method === "PATCH" && call.url.includes("/rest/v1/offers")),
    ).toBe(false);
    const audit = calls.find((call) => call.url.includes("/rest/v1/audit_logs"));
    expect(audit).toBeTruthy();
    const entry = (JSON.parse(audit!.body) as Array<Record<string, unknown>>)[0]!;
    expect(entry["action"]).toBe("offer.whatsapp_draft_opened");
    expect(String(entry["summary"])).toContain("+201029324783");
    expect(String(entry["summary"])).toContain("Nothing was sent");
    expect(entry["entity_id"]).toBe("offer-1");
  });

  it("does not refuse a salesperson, who cannot change a status anyway", async () => {
    const calls: Call[] = [];
    stub(calls, { role: "agent" });
    const response = await handleOffersWrite(draft());
    expect(response.status).toBe(200);
  });

  it("refuses an offer that is not in the caller's company, and writes no trail", async () => {
    const calls: Call[] = [];
    stub(calls, { owned: [] });
    const response = await handleOffersWrite(draft());
    expect(response.status).toBe(404);
    expect(calls.some((call) => call.url.includes("/rest/v1/audit_logs"))).toBe(false);
  });
});

describe("a new offer posted by a sales agent", () => {
  it("keeps the draft status the form gave it", async () => {
    const posted = installFetch("agent");

    const response = await handleOffersWrite(
      postOffer({ id: "offer-1", status: "draft", client_name: "Probe Client" }),
    );

    expect(response.status).toBe(200);
    expect(posted[0]?.["status"]).toBe("draft");
    expect(posted[0]?.["approval_status"]).toBe("pending_approval");
  });
});
