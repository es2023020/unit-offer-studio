/**
 * Account provisioning and team management.
 *
 * There is no public sign-up. Two routes create accounts, and both use the
 * service role, which never leaves the server:
 *
 *   POST /api/provision/first-admin  — the operator creates a company and its
 *     first admin. Guarded by PROVISION_SECRET (a header the browser never has).
 *     It never joins an existing company, so it cannot add a second admin to one,
 *     and it refuses an address that already belongs to a company and a company
 *     name that is already taken. Nothing else stops a second company: this one
 *     call is how a new customer is onboarded today. (This comment used to say it
 *     refused once any admin existed, which the body below never did.)
 *
 *   POST /api/team/agents            — a signed-in admin creates an agent in
 *     their own company. The company comes from the caller's membership, the
 *     role is always "agent", and the account is created already confirmed.
 *
 *   POST /api/team/agents/password   — an admin sets a new password for a
 *     member of their own company.
 *   POST /api/team/agents/status     — an admin deactivates or reactivates a
 *     member of their own company.
 *   GET  /api/team/members           — the members of the caller's company.
 *
 * No route sends email: accounts are created confirmed, and passwords are
 * handed over by the admin who typed or generated them.
 */

import { recordAudit } from "@/lib/audit.server";

type SupabaseConfig = { url: string; anonKey: string; serviceKey: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function config(): SupabaseConfig | null {
  const url = (process.env["SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (
    process.env["SUPABASE_ANON_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"] ?? ""
  ).trim();
  const serviceKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!url || !anonKey || !serviceKey) return null;
  return { url, anonKey, serviceKey };
}

type Caller = { id: string; token: string; email: string; companyId: string; role: string };

async function identify(request: Request, cfg: SupabaseConfig): Promise<Caller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return jsonResponse({ error: "session_expired", message: "Sign in to continue." }, 401);
  }
  let userId: string | undefined;
  let email = "";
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
    const account = (await res.json()) as { id?: string; email?: string };
    userId = account.id;
    email = account.email ?? "";
  } catch {
    return jsonResponse(
      { error: "session_expired", message: "Could not check your session. Sign in again." },
      401,
    );
  }
  if (!userId) {
    return jsonResponse(
      { error: "session_expired", message: "Your session has expired. Sign in again." },
      401,
    );
  }

  // The company always comes from the caller's own membership, never the request.
  const membership = await fetch(
    `${cfg.url}/rest/v1/memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id,role&limit=1`,
    {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    },
  );
  const rows = membership.ok
    ? ((await membership.json()) as Array<{ company_id?: string; role?: string }>)
    : [];
  const row = rows[0];
  if (!row?.company_id) {
    return jsonResponse(
      { error: "no_company", message: "This account does not belong to a company yet." },
      403,
    );
  }
  return {
    id: userId,
    token,
    email: email || userId,
    companyId: row.company_id,
    role: row.role ?? "agent",
  };
}

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record["message"] ?? record["msg"] ?? record["error_description"];
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

/**
 * Why an invitation email did not go out, in words an admin can act on.
 *
 * Supabase answers the invite call with a JSON body naming a machine code. That body
 * used to be pasted straight into the Team screen, so an admin saw
 * {"code":400,"error_code":"email_address_invalid",...} where a sentence belonged.
 * Each code we know becomes a sentence; anything else keeps a plain fallback, and the
 * raw answer goes to the server log instead of the page.
 */
export function inviteFailureMessage(detail: string): string {
  const code = errorCodeFrom(detail);
  switch (code) {
    case "email_address_invalid":
    case "validation_failed":
      return "That address was refused as an invalid email. Check it and try again.";
    case "email_exists":
    case "user_already_exists":
      return "That address already has an account. Reset their password instead.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many invitation emails have gone out recently. Wait an hour, or create the account with a password.";
    case "email_provider_disabled":
      return "Email sending is turned off on this deployment. Create the account with a password instead.";
    default:
      return "The invitation email could not be sent. Try again, or create the account with a password.";
  }
}

function errorCodeFrom(detail: string): string {
  if (!detail) return "";
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    const code = parsed["error_code"] ?? parsed["code"] ?? parsed["error"];
    if (typeof code === "string") return code.trim();
  } catch {
    // Not JSON: fall through to the loose match below.
  }
  const match = /"?(?:error_code|error)"?\s*[:=]\s*"?([a-z_]+)"?/i.exec(detail);
  return match?.[1] ?? "";
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function badRequest(message: string): Response {
  return jsonResponse({ error: "invalid_request", message }, 400);
}

/** Service-role REST call: bypasses RLS, so every caller is checked before this. */
async function serviceRest(
  cfg: SupabaseConfig,
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

async function createAccount(
  cfg: SupabaseConfig,
  email: string,
  password: string,
  name: string,
): Promise<{ id?: string; error?: string }> {
  const res = await fetch(`${cfg.url}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as { id?: string } | null;
  if (!res.ok) {
    return { error: messageFrom(data, "That account could not be created.") };
  }
  return data?.id ? { id: data.id } : { error: "That account could not be created." };
}

async function deleteAccount(cfg: SupabaseConfig, userId: string): Promise<void> {
  await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
}

type Invitation = { id: string };

/**
 * Provision one account, the way a real sign-up works: write an invitation for
 * the address and company, then create the account. The sign-up trigger consumes
 * the invitation and writes the membership with the invitation's own company and
 * role, so the company is never taken from a request body. Everything this
 * creates is removed again if a later step fails.
 */
async function provisionAccount(
  cfg: SupabaseConfig,
  input: {
    companyId: string;
    email: string;
    password: string;
    name: string;
    role: "admin" | "agent";
    invitedBy: string | null;
  },
): Promise<{ userId?: string; error?: string }> {
  const invitation = await serviceRest(cfg, "project_invites", "POST", {
    company_id: input.companyId,
    email: input.email,
    role: input.role,
    invited_by: input.invitedBy,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  const invitationRow = Array.isArray(invitation.data)
    ? (invitation.data[0] as Invitation | undefined)
    : undefined;
  if (!invitation.ok || !invitationRow?.id) {
    return { error: messageFrom(invitation.data, "The invitation could not be written.") };
  }

  const created = await createAccount(cfg, input.email, input.password, input.name);
  if (!created.id) {
    await serviceRest(cfg, `project_invites?id=eq.${invitationRow.id}`, "DELETE");
    return { error: created.error ?? "That account could not be created." };
  }

  // The trigger writes the membership; if it did not, do not leave an account
  // that cannot sign in to anything.
  const membership = await serviceRest(
    cfg,
    `memberships?user_id=eq.${encodeURIComponent(created.id)}&select=company_id,role&limit=1`,
    "GET",
  );
  const row = Array.isArray(membership.data)
    ? (membership.data[0] as { company_id?: string; role?: string } | undefined)
    : undefined;
  if (!membership.ok || !row?.company_id) {
    await deleteAccount(cfg, created.id);
    await serviceRest(cfg, `project_invites?id=eq.${invitationRow.id}`, "DELETE");
    return { error: "The account was created but no membership was written. Nothing was kept." };
  }

  return { userId: created.id };
}

/** The operator's route: a company and its first admin, once. */
async function handleFirstAdmin(request: Request, cfg: SupabaseConfig): Promise<Response> {
  const expected = (process.env["PROVISION_SECRET"] ?? "").trim();
  if (!expected) {
    return jsonResponse(
      {
        error: "not_configured",
        message: "Provisioning is not configured on this deployment (PROVISION_SECRET is missing).",
      },
      503,
    );
  }
  const supplied = (request.headers.get("x-provision-secret") ?? "").trim();
  if (!supplied || supplied !== expected) {
    // Deliberately the same answer as a missing route: the path is not a way in.
    return jsonResponse({ error: "not_found", message: "Not found." }, 404);
  }

  const body = await readJson(request);
  const companyName = text(body["company_name"]);
  const email = text(body["email"]).toLowerCase();
  const password = typeof body["password"] === "string" ? body["password"] : "";
  const name = text(body["name"]);
  if (!companyName) return badRequest("A company name is needed.");
  if (!EMAIL_PATTERN.test(email)) return badRequest("A real email address is needed.");
  if (password.length < 8) return badRequest("The password must be at least 8 characters.");

  // One admin per company, and one company per address: the route creates the
  // company, so it refuses if this address already belongs to one, or if the
  // company name is taken. It can never add a second admin to an existing
  // company, because it never joins an existing company at all.
  const existingMember = await serviceRest(
    cfg,
    `memberships?email=eq.${encodeURIComponent(email)}&select=company_id&limit=1`,
    "GET",
  );
  if (!existingMember.ok) {
    return jsonResponse(
      { error: "provision_failed", message: "Could not check that address." },
      500,
    );
  }
  if (Array.isArray(existingMember.data) && existingMember.data.length > 0) {
    return jsonResponse(
      {
        error: "already_member",
        message: "That address already belongs to a company. Sign in instead.",
      },
      409,
    );
  }
  const existingCompany = await serviceRest(
    cfg,
    `companies?name=eq.${encodeURIComponent(companyName)}&select=id&limit=1`,
    "GET",
  );
  if (existingCompany.ok && Array.isArray(existingCompany.data) && existingCompany.data.length > 0) {
    return jsonResponse(
      { error: "company_exists", message: "A company with that name already exists." },
      409,
    );
  }

  const company = await serviceRest(cfg, "companies", "POST", { name: companyName });
  const companyRow = Array.isArray(company.data)
    ? (company.data[0] as { id?: string } | undefined)
    : undefined;
  if (!company.ok || !companyRow?.id) {
    return jsonResponse(
      {
        error: "company_failed",
        message: messageFrom(company.data, "The company could not be created."),
      },
      400,
    );
  }

  const account = await provisionAccount(cfg, {
    companyId: companyRow.id,
    email,
    password,
    name: name || email.split("@")[0]!,
    role: "admin",
    invitedBy: null,
  });
  if (!account.userId) {
    await serviceRest(cfg, `companies?id=eq.${companyRow.id}`, "DELETE");
    return jsonResponse(
      {
        error: "account_failed",
        message: account.error ?? "The admin account could not be created.",
      },
      400,
    );
  }

  return jsonResponse({ company_id: companyRow.id, user_id: account.userId, email, role: "admin" });
}

/**
 * A signed-in admin invites someone by email. The account is not created here: Supabase
 * sends the magic link, and the invitation row this writes is what the sign-up trigger
 * consumes to give the new account its company and role. No password crosses this route,
 * and there is no public sign-up - an address without an invitation gets nowhere.
 */
async function handleInviteByEmail(
  request: Request,
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<Response> {
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "not_allowed", message: "Only an administrator can invite people." },
      403,
    );
  }
  const body = await readJson(request);
  const email = text(body["email"]).toLowerCase();
  const name = text(body["name"]);
  if (!EMAIL_PATTERN.test(email)) return badRequest("A real email address is needed.");

  const invitation = await serviceRest(cfg, "project_invites", "POST", {
    company_id: caller.companyId,
    email,
    role: "agent",
    invited_by: caller.id,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  });
  const row = Array.isArray(invitation.data)
    ? (invitation.data[0] as Invitation | undefined)
    : undefined;
  if (!invitation.ok || !row?.id) {
    return jsonResponse(
      {
        error: "invite_failed",
        message: messageFrom(invitation.data, "The invitation could not be written."),
      },
      400,
    );
  }

  const origin = new URL(request.url).origin;
  const sent = await fetch(`${cfg.url}/auth/v1/invite`, {
    method: "POST",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email,
      data: { name: name || email.split("@")[0] },
      redirect_to: `${origin}/app`,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);

  if (!sent || !sent.ok) {
    // No email went out, so no invitation may sit there waiting to be claimed.
    await serviceRest(cfg, `project_invites?id=eq.${row.id}`, "DELETE");
    const detail = sent ? await sent.text().catch(() => "") : "";
    // The provider's own answer is diagnostics, not something to put on the page.
    console.error("invite email failed", sent?.status ?? "no response", detail.slice(0, 500));
    return jsonResponse(
      {
        error: "invite_failed",
        message: inviteFailureMessage(detail),
      },
      502,
    );
  }

  await recordAudit(
    { url: cfg.url, serviceKey: cfg.serviceKey },
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "invite.sent",
      entityType: "membership",
      entityId: row.id,
      summary: `Invited ${email} to the company.`,
    },
  );
  return jsonResponse({ invited: email });
}

/** A signed-in admin creates an agent in their own company. */
async function handleCreateAgent(
  request: Request,
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<Response> {
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "not_allowed", message: "Only an administrator can create accounts." },
      403,
    );
  }
  const body = await readJson(request);
  const email = text(body["email"]).toLowerCase();
  const password = typeof body["password"] === "string" ? body["password"] : "";
  const name = text(body["name"]);
  if (!EMAIL_PATTERN.test(email)) return badRequest("A real email address is needed.");
  if (password.length < 8) return badRequest("The password must be at least 8 characters.");

  const account = await provisionAccount(cfg, {
    companyId: caller.companyId,
    email,
    password,
    name: name || email.split("@")[0]!,
    role: "agent",
    invitedBy: caller.id,
  });
  if (!account.userId) {
    return jsonResponse(
      { error: "account_failed", message: account.error ?? "That account could not be created." },
      400,
    );
  }
  const auditError = await recordAudit(
    { url: cfg.url, serviceKey: cfg.serviceKey },
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "agent.created",
      entityType: "membership",
      entityId: account.userId,
      summary: `Created agent account ${email}${name ? ` (${name})` : ""}.`,
    },
  );
  return jsonResponse({
    user_id: account.userId,
    email,
    role: "agent",
    ...(auditError ? { auditError } : {}),
  });
}

/** The target must be a member of the caller's own company. */
async function targetInCompany(
  cfg: SupabaseConfig,
  caller: Caller,
  userId: string,
): Promise<{ email?: string; role?: string } | null> {
  const rows = await serviceRest(
    cfg,
    `memberships?user_id=eq.${encodeURIComponent(userId)}&company_id=eq.${encodeURIComponent(caller.companyId)}&select=email,role&limit=1`,
    "GET",
  );
  if (!rows.ok || !Array.isArray(rows.data)) return null;
  const row = rows.data[0] as { email?: string; role?: string } | undefined;
  return row ?? null;
}

async function handleSetPassword(
  request: Request,
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<Response> {
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "not_allowed", message: "Only an administrator can reset a password." },
      403,
    );
  }
  const body = await readJson(request);
  const userId = text(body["user_id"]);
  const password = typeof body["password"] === "string" ? body["password"] : "";
  if (!userId) return badRequest("Choose whose password to reset.");
  if (password.length < 8) return badRequest("The password must be at least 8 characters.");
  if (!(await targetInCompany(cfg, caller, userId))) {
    return jsonResponse({ error: "not_found", message: "That person is not on your team." }, 404);
  }
  const res = await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "PUT",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ password }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return jsonResponse(
      { error: "reset_failed", message: messageFrom(data, "The password could not be changed.") },
      400,
    );
  }
  return jsonResponse({ user_id: userId, password_reset: true });
}

async function handleSetStatus(
  request: Request,
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<Response> {
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "not_allowed", message: "Only an administrator can deactivate an account." },
      403,
    );
  }
  const body = await readJson(request);
  const userId = text(body["user_id"]);
  const active = body["active"] !== false;
  if (!userId) return badRequest("Choose whose account to change.");
  if (userId === caller.id) return badRequest("You cannot deactivate your own account.");
  const target = await targetInCompany(cfg, caller, userId);
  if (!target) {
    return jsonResponse({ error: "not_found", message: "That person is not on your team." }, 404);
  }
  if (target.role === "admin" && !active) {
    const admins = await serviceRest(
      cfg,
      `memberships?company_id=eq.${encodeURIComponent(caller.companyId)}&role=eq.admin&select=user_id`,
      "GET",
    );
    if (admins.ok && Array.isArray(admins.data) && admins.data.length <= 1) {
      return badRequest("A company needs at least one active administrator.");
    }
  }
  // Deactivation is a long ban: the account cannot sign in, its rows stay.
  const res = await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "PUT",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ban_duration: active ? "none" : "876000h" }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return jsonResponse(
      { error: "status_failed", message: messageFrom(data, "That account could not be changed.") },
      400,
    );
  }
  return jsonResponse({ user_id: userId, active });
}

/**
 * Which accounts are switched off.
 *
 * Deactivating someone bans their auth user; the membership row keeps no state
 * of its own. Without this the team list cannot tell a deactivated person from
 * an active one, and an admin who just deactivated someone sees the row come
 * back exactly as it was. Returns null when auth cannot be read, so the screen
 * shows no state rather than a wrong one.
 */
async function bannedUserIds(cfg: SupabaseConfig): Promise<Set<string> | null> {
  if (!cfg.serviceKey) return null;
  try {
    const res = await fetch(`${cfg.url}/auth/v1/admin/users?per_page=200`, {
      headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as
      | { users?: Array<{ id?: string; banned_until?: string | null }> }
      | Array<{ id?: string; banned_until?: string | null }>
      | null;
    const users = Array.isArray(data) ? data : data?.users;
    if (!Array.isArray(users)) return null;
    const now = Date.now();
    const banned = new Set<string>();
    for (const user of users) {
      if (!user?.id) continue;
      const until = user.banned_until ? Date.parse(user.banned_until) : Number.NaN;
      if (Number.isFinite(until) && until > now) banned.add(user.id);
    }
    return banned;
  } catch {
    return null;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Remove a member for good.
 *
 * Deactivating keeps the row, so a company had no way to take someone off the
 * team at all. This deletes the account itself; the membership row follows by
 * the cascade on auth.users. It takes exactly one account id, and only an
 * administrator of the same company can call it.
 */
async function handleRemoveMember(
  request: Request,
  cfg: SupabaseConfig,
  caller: Caller,
): Promise<Response> {
  if (caller.role !== "admin") {
    return jsonResponse(
      { error: "not_allowed", message: "Only an administrator can remove a team member." },
      403,
    );
  }
  const body = await readJson(request);
  const userId = text(body["user_id"]);
  if (!userId) return badRequest("Choose whose account to remove.");
  // One id, in the shape an id has. Nothing here takes a list or a pattern.
  if (!UUID_PATTERN.test(userId)) return badRequest("That is not an account id.");
  if (userId === caller.id) return badRequest("You cannot remove your own account.");
  const target = await targetInCompany(cfg, caller, userId);
  if (!target) {
    return jsonResponse({ error: "not_found", message: "That person is not on your team." }, 404);
  }
  if (target.role === "admin") {
    const admins = await serviceRest(
      cfg,
      `memberships?company_id=eq.${encodeURIComponent(caller.companyId)}&role=eq.admin&select=user_id`,
      "GET",
    );
    if (admins.ok && Array.isArray(admins.data) && admins.data.length <= 1) {
      return badRequest("A company needs at least one administrator.");
    }
  }
  const res = await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    return jsonResponse(
      {
        error: "remove_failed",
        message: messageFrom(
          data,
          "That account could not be removed. Deactivating it keeps them out.",
        ),
      },
      400,
    );
  }
  const auditError = await recordAudit(
    { url: cfg.url, serviceKey: cfg.serviceKey },
    caller.companyId,
    { id: caller.id, email: caller.email },
    {
      action: "member.removed",
      entityType: "membership",
      entityId: userId,
      summary: `Removed ${target.email ?? "a member"} from the company.`,
    },
  );
  return jsonResponse({ user_id: userId, removed: true, ...(auditError ? { auditError } : {}) });
}

async function handleMembers(cfg: SupabaseConfig, caller: Caller): Promise<Response> {  // The caller's own token: the memberships policy lets a member read their
  // company's members and nothing else.
  const res = await fetch(
    `${cfg.url}/rest/v1/memberships?company_id=eq.${encodeURIComponent(caller.companyId)}&select=user_id,email,name,role,created_at&order=created_at.asc`,
    {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${caller.token}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return jsonResponse(
      { error: "read_failed", message: messageFrom(data, "Could not read your team.") },
      400,
    );
  }
  const banned = await bannedUserIds(cfg);
  const members = (Array.isArray(data) ? data : []).map((row) => {
    const record = row as Record<string, unknown>;
    const id = String(record["user_id"] ?? "");
    return { ...record, active: banned ? !banned.has(id) : null };
  });
  return jsonResponse({ members, you: caller.id, role: caller.role });
}

export async function handleTeamRequest(request: Request): Promise<Response> {
  const cfg = config();
  if (!cfg) {
    return jsonResponse(
      {
        error: "not_configured",
        message: "Account management is not configured on this deployment.",
      },
      503,
    );
  }
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/provision/first-admin") {
    if (request.method !== "POST") {
      return jsonResponse({ error: "method_not_allowed" }, 405);
    }
    return handleFirstAdmin(request, cfg);
  }

  const caller = await identify(request, cfg);
  if (caller instanceof Response) return caller;

  if (path === "/api/team/members" && request.method === "GET") {
    return handleMembers(cfg, caller);
  }
  if (path === "/api/team/invites" && request.method === "POST") {
    return handleInviteByEmail(request, cfg, caller);
  }
  if (path === "/api/team/agents" && request.method === "POST") {
    return handleCreateAgent(request, cfg, caller);
  }
  if (path === "/api/team/agents/password" && request.method === "POST") {
    return handleSetPassword(request, cfg, caller);
  }
  if (path === "/api/team/members" && request.method === "DELETE") {
    return handleRemoveMember(request, cfg, caller);
  }
  if (path === "/api/team/agents/status" && request.method === "POST") {
    return handleSetStatus(request, cfg, caller);
  }
  return jsonResponse({ error: "not_found", message: "Not found." }, 404);
}
