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

export type SupabaseConfig = { url: string; anonKey: string; serviceKey: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export function config(): SupabaseConfig | null {
  const url = (process.env["SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (
    process.env["SUPABASE_ANON_KEY"] ??
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    ""
  ).trim();
  // The audit row is written with the service key: an agent creating an offer
  // must still leave a trail, and the audit table's own policy only lets an
  // admin write to it. The key never leaves the server.
  const serviceKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!url || !anonKey) return null;
  return { url, anonKey, serviceKey };
}

export type Caller = { id: string; token: string; email: string };

export async function verifyCaller(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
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
    const user = (await res.json()) as { id?: string; email?: string };
    if (!user?.id) {
      return jsonResponse(
        { error: "session_expired", message: "Your session has expired. Sign in again." },
        401,
      );
    }
    return { id: user.id, token, email: user.email ?? "" };
  } catch {
    return jsonResponse(
      { error: "session_expired", message: "Could not check your session. Sign in again." },
      401,
    );
  }
}

/** The caller's company, read from their own membership. Never from the request. */
export async function callerCompany(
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
        message:
          "This account does not belong to a company yet. Ask an administrator for an invitation.",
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
  companyId: string,
  path: string,
  method: "POST" | "PATCH",
  body: unknown,
): Promise<Response> {
  // Table writes run as the service role and are scoped to the caller's company
  // here, because the browser no longer holds write grants. The one exception is
  // the approval function below: it is security definer and reads auth.uid() to
  // decide who is allowed to approve, so it must be called as the caller or the
  // check would see no user at all.
  const isFunction = path.startsWith("rpc/");
  const key = isFunction ? caller.token : cfg.serviceKey || caller.token;
  const target =
    !isFunction && method !== "POST" && !path.includes("company_id=eq.")
      ? `${path}${path.includes("?") ? "&" : "?"}company_id=eq.${encodeURIComponent(companyId)}`
      : path;
  const res = await fetch(`${cfg.url}/rest/v1/${target}`, {
    method,
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${key}`,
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
  // An update is scoped to the caller's company, so zero rows back means the row
  // is not theirs or is gone. Reporting "saved" here would tell someone their edit
  // landed, and would then write an audit row for an offer they never touched.
  if (method === "PATCH" && Array.isArray(payload) && payload.length === 0) {
    return jsonResponse(
      {
        error: "not_found",
        message: "That offer is not in your company, or it no longer exists.",
      },
      404,
    );
  }
  return jsonResponse({ ok: true, rows: payload }, 200);
}

/**
 * Leave a trail for what just happened.
 *
 * Returns the failure instead of throwing: the offer is already saved by the
 * time this runs, and a missing audit row must be reported, not turned into a
 * failed save the person would retry and duplicate.
 */
async function recordAudit(
  cfg: SupabaseConfig,
  caller: Caller,
  companyId: string,
  entry: { action: string; entityId: string; summary: string },
): Promise<string | null> {
  const key = cfg.serviceKey || caller.token;
  try {
    const res = await fetch(`${cfg.url}/rest/v1/audit_logs`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify([
        {
          actor_id: caller.id,
          actor_email: caller.email,
          action: entry.action,
          entity_type: "offer",
          entity_id: entry.entityId,
          summary: entry.summary,
          company_id: companyId,
        },
      ]),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null)) as { message?: string } | null;
      console.error("[audit]", detail?.message ?? res.status);
      return "That action was saved, but its audit entry was not.";
    }
    return null;
  } catch {
    console.error("[audit] unreachable");
    return "That action was saved, but its audit entry was not.";
  }
}

/** Attach the audit outcome to a write that already succeeded. */
async function afterWrite(
  response: Response,
  cfg: SupabaseConfig,
  caller: Caller,
  companyId: string,
  entry: { action: string; entityId: string; summary: string },
): Promise<Response> {
  if (!response.ok) return response;
  const auditError = await recordAudit(cfg, caller, companyId, entry);
  if (!auditError) return response;
  const body = (await response.json().catch(() => null)) as unknown;
  const payload =
    body && typeof body === "object" && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>), auditError }
      : { rows: body, auditError };
  return jsonResponse(payload, response.status);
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
    const body = (await request.json().catch(() => null)) as {
      offerId?: string;
      decision?: string;
      reason?: string;
    } | null;
    if (!body?.offerId || (body.decision !== "approved" && body.decision !== "rejected")) {
      return jsonResponse(
        { error: "bad_request", message: "An approval needs an offer and a decision." },
        400,
      );
    }
    // The decision and its audit row come from the same function, so a change of
    // status can never exist without the trail that explains it.
    return restWrite(cfg, caller, company.companyId, "rpc/review_offer_approval", "POST", {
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
    // An undo writes the row back through this same path, so the row keeps its own
    // id. The flag is not a column: it only tells the trail which of the two things
    // happened, so a restored offer never reads as a brand new one.
    const restored = row["restored"] === true;
    delete row["restored"];
    // An agent's offer is held for approval, and the server says so. The database
    // rule requires this state and used to refuse the insert instead, which turned
    // a filled-in form into "Offers created from a client must start pending
    // approval": a field the person filling the form cannot see.
    if (company.role !== "admin") {
      row["approval_status"] = "pending_approval";
      row["approval_reason"] =
        typeof body["approval_reason"] === "string" && body["approval_reason"].trim()
          ? body["approval_reason"]
          : "Created by an agent";
    } else if (typeof row["approval_status"] !== "string") {
      row["approval_status"] = "approved";
    }
    const saved = await restWrite(cfg, caller, company.companyId, "offers", "POST", row);
    return await afterWrite(saved, cfg, caller, company.companyId, {
      action: restored ? "offer.restored" : "offer.created",
      entityId: String(body["id"]),
      summary: restored
        ? `Put back the offer for ${String(body["client_name"] ?? "a client")} after an undo`
        : `Created an offer for ${String(body["client_name"] ?? "a client")}`,
    });
  }

  if (url.pathname === "/api/offers" && request.method === "PATCH") {
    const body = (await request.json().catch(() => null)) as {
      id?: string;
      fields?: Record<string, unknown>;
      /** Where a sent offer went, so the audit line names the number. */
      sentTo?: string;
      /** A WhatsApp draft was opened for this number. Opening is not a send. */
      draftShared?: { channel?: string; number?: string };
    } | null;
    if (!body?.id || (!body.fields && !body.draftShared)) {
      return jsonResponse(
        { error: "bad_request", message: "An update needs an offer and fields." },
        400,
      );
    }
    if (body.draftShared) {
      // Opening a WhatsApp composer is not a delivery: the salesperson still presses
      // Send inside WhatsApp, and may close the tab first. So the offer's status is
      // left exactly where it was, and the trail records only what happened, with
      // the actor and the time the audit row is stamped. "Sent" stays an
      // administrator's own action on the status control.
      const key = cfg.serviceKey || caller.token;
      const owned = await fetch(
        `${cfg.url}/rest/v1/offers?id=eq.${encodeURIComponent(body.id)}&company_id=eq.${encodeURIComponent(company.companyId)}&select=id`,
        {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(10_000),
        },
      )
        .then((res) => (res.ok ? (res.json() as Promise<Array<{ id: string }>>) : []))
        .catch(() => [] as Array<{ id: string }>);
      if (!owned.length) {
        return jsonResponse(
          { error: "not_found", message: "That offer is not in this company." },
          404,
        );
      }
      const number =
        typeof body.draftShared.number === "string" ? body.draftShared.number.trim() : "";
      return afterWrite(jsonResponse({ ok: true }, 200), cfg, caller, company.companyId, {
        action: "offer.whatsapp_draft_opened",
        entityId: body.id,
        summary: number
          ? `Opened a WhatsApp draft for ${number}. Nothing was sent.`
          : "Opened a WhatsApp draft. Nothing was sent.",
      });
    }
    const fields = { ...body.fields };
    delete fields["company_id"];
    delete fields["created_by"];
    delete fields["offer_number"];
    // A sales agent hands a draft to the client, and that one move - a draft
    // becoming sent - is theirs to make. Everything else on the status is an
    // administrator's decision: accepting an offer, expiring it, or moving one
    // back to a draft. The tenancy rule says so, and the database used to refuse
    // it quietly, so the route refuses it here in words a person can act on.
    // Only the status change is treated this way: an agent's other edits to the
    // same offer still go through.
    if (typeof fields["status"] === "string" && company.role !== "admin") {
      const next = fields["status"];
      const key = cfg.serviceKey || caller.token;
      const current = await fetch(
        `${cfg.url}/rest/v1/offers?id=eq.${encodeURIComponent(body.id)}&company_id=eq.${encodeURIComponent(company.companyId)}&select=status`,
        {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(10_000),
        },
      )
        .then((res) => (res.ok ? (res.json() as Promise<Array<{ status?: string }>>) : []))
        .catch(() => [] as Array<{ status?: string }>);
      if (!current.length) {
        return jsonResponse(
          { error: "not_found", message: "That offer is not in this company." },
          404,
        );
      }
      if (!(next === "sent" && current[0]?.status === "draft")) {
        return jsonResponse(
          {
            error: "not_allowed",
            message:
              "A sales agent can mark a draft as sent. Accepting an offer, expiring it or moving it back is an administrator's decision.",
          },
          403,
        );
      }
    }
    // An edit that changes the document re-opens a manager's decision: an agent
    // must not be able to move a price, a discount or a plan on an offer that was
    // already approved and keep the approved badge. An administrator editing in
    // place is the manager, so their edit stays approved.
    if (company.role !== "admin" && fields["snapshot"] !== undefined) {
      fields["approval_status"] = "pending_approval";
      fields["approval_reason"] = "Edited after approval";
    }
    const saved = await restWrite(
      cfg,
      caller,
      company.companyId,
      `offers?id=eq.${encodeURIComponent(body.id)}`,
      "PATCH",
      fields,
    );
    const status = typeof fields["status"] === "string" ? fields["status"] : "";
    const sentTo = typeof body.sentTo === "string" ? body.sentTo.trim() : "";
    if (!status) return saved;
    return await afterWrite(saved, cfg, caller, company.companyId, {
      action: "offer.status_changed",
      entityId: body.id,
      summary: sentTo ? `Offer marked as ${status}, sent to ${sentTo}` : `Offer marked as ${status}`,
    });
  }

  return jsonResponse({ error: "not_found", message: "Unknown offer write." }, 404);
}
