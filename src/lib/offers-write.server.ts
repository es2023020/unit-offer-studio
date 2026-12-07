/**
 * Server-side writes for offers.
 *
 * Why these exist: the browser used to write offer rows straight to PostgREST,
 * which meant the client chose the company id and could touch approval fields.
 * These routes take the company from the caller's own membership and act with
 * the caller's token, so row level security and the offer triggers still apply
 * to the server itself. Nothing here runs as a superuser or a service key.
 *
 * Every failure comes back as a JSON body with a message the client can show.
 * Nothing is swallowed: a write that did not happen must not look like one that
 * did.
 */

type SupabaseConfig = { url: string; anonKey: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function config(): SupabaseConfig | null {
  const url = (process.env["SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (
    process.env["SUPABASE_ANON_KEY"] ??
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    ""
  ).trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

type Caller = { id: string; token: string };

async function verifyCaller(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return jsonResponse({ error: "session_expired", message: "Sign in to save offers." }, 401);
  }
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return jsonResponse(
        { error: "session_expired", message: "Your session has expired. Sign in again." },
        401,
      );
    }
    const user = (await res.json()) as { id?: string };
    if (!user?.id) {
      return jsonResponse(
        { error: "session_expired", message: "Your session has expired. Sign in again." },
        401,
      );
    }
    return { id: user.id, token };
  } catch {
    return jsonResponse(
      { error: "session_expired", message: "Could not check your session. Sign in again." },
      401,
    );
  }
}

/** The caller's company, read from their own membership. Never from the request. */
async function callerCompany(
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<{ companyId: string; role: string } | Response> {
  const res = await fetch(
    `${cfg.url}/rest/v1/memberships?user_id=eq.${encodeURIComponent(caller.id)}&select=company_id,role&limit=1`,
    {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${caller.token}` },
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (!res.ok) {
    return jsonResponse(
      { error: "no_company", message: "Could not read your company membership." },
      403,
    );
  }
  const rows = (await res.json()) as Array<{ company_id?: string; role?: string }>;
  const row = rows[0];
  if (!row?.company_id) {
    return jsonResponse(
      {
        error: "no_company",
        message: "This account does not belong to a company yet. Ask an administrator for an invitation.",
      },
      403,
    );
  }
  return { companyId: row.company_id, role: row.role ?? "agent" };
}

function postgrestMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record["message"] ?? record["error_description"] ?? record["hint"];
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

async function restWrite(
  cfg: SupabaseConfig,
  caller: Caller,
  path: string,
  method: "POST" | "PATCH",
  body: unknown,
): Promise<Response> {
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${caller.token}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    return jsonResponse(
      { error: "write_failed", message: postgrestMessage(payload, "The offer was not saved.") },
      res.status === 401 || res.status === 403 ? 403 : 400,
    );
  }
  return jsonResponse({ ok: true, rows: payload }, 200);
}

export async function handleOffersWrite(request: Request): Promise<Response> {
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      { error: "not_configured", message: "The server has no database credentials." },
      503,
    );
  }
  const caller = await verifyCaller(request, cfg);
  if (caller instanceof Response) return caller;

  const company = await callerCompany(cfg, caller);
  if (company instanceof Response) return company;

  const url = new URL(request.url);

  if (url.pathname === "/api/offers/approve" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as
      | { offerId?: string; decision?: string; reason?: string }
      | null;
    if (!body?.offerId || (body.decision !== "approved" && body.decision !== "rejected")) {
      return jsonResponse(
        { error: "bad_request", message: "An approval needs an offer and a decision." },
        400,
      );
    }
    // The decision and its audit row come from the same function, so a change of
    // status can never exist without the trail that explains it.
    return restWrite(cfg, caller, "rpc/review_offer_approval", "POST", {
      _offer_id: body.offerId,
      _decision: body.decision,
      _reason: body.reason ?? null,
    });
  }

  if (url.pathname === "/api/offers" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body["id"] !== "string") {
      return jsonResponse({ error: "bad_request", message: "An offer needs an id." }, 400);
    }
    // The company and the author are the server's answers, not the client's.
    const row: Record<string, unknown> = {
      ...body,
      company_id: company.companyId,
      created_by: caller.id,
    };
    return restWrite(cfg, caller, "offers", "POST", row);
  }

  if (url.pathname === "/api/offers" && request.method === "PATCH") {
    const body = (await request.json().catch(() => null)) as
      | { id?: string; fields?: Record<string, unknown> }
      | null;
    if (!body?.id || !body.fields) {
      return jsonResponse({ error: "bad_request", message: "An update needs an offer and fields." }, 400);
    }
    const fields = { ...body.fields };
    delete fields["company_id"];
    delete fields["created_by"];
    delete fields["offer_number"];
    return restWrite(
      cfg,
      caller,
      `offers?id=eq.${encodeURIComponent(body.id)}`,
      "PATCH",
      fields,
    );
  }

  return jsonResponse({ error: "not_found", message: "Unknown offer write." }, 404);
}
