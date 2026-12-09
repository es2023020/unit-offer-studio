/**
 * Who may call the model, how often, and with which models.
 *
 * Why this exists: the AI route spends the workspace owner's key. Three things have
 * to be true before a request reaches the provider. The caller has to be signed in,
 * and the company is read from that session rather than from anything the request
 * says. The company has a ceiling on how much it can spend, and a caller over it is
 * told so instead of getting an empty answer. And the model has to be one the
 * workspace offers, checked before the provider is called.
 *
 * The counters here live in the server instance's memory. That is enough to stop a
 * loop from one browser, and it is honest about what it is: a durable daily quota
 * needs somewhere to store the count, and that is a schema decision, not this file's.
 */
import { OPENROUTER_MODELS } from "@/lib/openrouter-models";

export type AiCaller = {
  userId: string;
  companyId: string;
};

export type AiRejection = {
  status: number;
  message: string;
  /** A stable name the browser turns into the sentence it shows, so each refusal reads as itself. */
  code:
    | "auth_required"
    | "session_expired"
    | "no_company"
    | "database_unconfigured"
    | "rate_limited"
    | "model_not_allowed"
    | "invalid_input";
  retryAfterSeconds?: number;
};

export const AI_LIMITS = {
  /** The per-person ceiling that the route already had: 30 calls in ten minutes. */
  userPerWindow: 30,
  windowMs: 10 * 60 * 1000,
  /** A whole company shares a wider ceiling, so one person cannot drain it. */
  companyPerWindow: 120,
  /** And a daily ceiling, so a slow trickle cannot run all day either. */
  companyPerDay: 500,
} as const;

type Bucket = { count: number; resetAt: number };

const userBuckets = new Map<string, Bucket>();
const companyWindowBuckets = new Map<string, Bucket>();
const companyDayBuckets = new Map<string, Bucket>();

/** Tests call this between cases; the server never needs it. */
export function resetAiLimits(): void {
  userBuckets.clear();
  companyWindowBuckets.clear();
  companyDayBuckets.clear();
}

function startOfDay(now: number): number {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

function take(
  store: Map<string, Bucket>,
  key: string,
  max: number,
  windowMs: number,
  now: number,
): { ok: true } | { ok: false; retryAfterSeconds: number } {
  const bucket = store.get(key);
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (bucket.count >= max) {
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count += 1;
  return { ok: true };
}

/**
 * The three ceilings, checked in order. The first one that trips is the answer, and
 * each says what happened in words the person reading the screen can act on.
 */
export function checkAiLimits(caller: AiCaller, now = Date.now()): AiRejection | null {
  const perUser = take(userBuckets, `user:${caller.userId}`, AI_LIMITS.userPerWindow, AI_LIMITS.windowMs, now);
  if (!perUser.ok) {
    return {
      status: 429,
      code: "rate_limited",
      message: `You have used the AI ${AI_LIMITS.userPerWindow} times in the last ten minutes. Try again in ${Math.ceil(perUser.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: perUser.retryAfterSeconds,
    };
  }
  const perCompany = take(
    companyWindowBuckets,
    `company:${caller.companyId}`,
    AI_LIMITS.companyPerWindow,
    AI_LIMITS.windowMs,
    now,
  );
  if (!perCompany.ok) {
    return {
      status: 429,
      code: "rate_limited",
      message: `Your company has used the AI ${AI_LIMITS.companyPerWindow} times in the last ten minutes. Try again in ${Math.ceil(perCompany.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: perCompany.retryAfterSeconds,
    };
  }
  return checkCompanyDayQuota(caller.companyId, now);
}

/**
 * The daily ceiling on its own. Kept separate from the ten-minute windows because
 * the day is what a person hits slowly rather than in a burst, and because a test
 * can drive it without also having to drive 500 minutes of clock.
 */
export function checkCompanyDayQuota(companyId: string, now = Date.now()): AiRejection | null {
  const dayStart = startOfDay(now);
  const perDay = take(
    companyDayBuckets,
    `company:${companyId}:${dayStart}`,
    AI_LIMITS.companyPerDay,
    24 * 60 * 60 * 1000,
    now,
  );
  if (perDay.ok) return null;
  return {
    status: 429,
    code: "rate_limited",
    message: `Your company has used the AI ${AI_LIMITS.companyPerDay} times today. The allowance starts again after midnight UTC.`,
    retryAfterSeconds: perDay.retryAfterSeconds,
  };
}

/**
 * The model has to be one the workspace offers, and the check happens before any
 * request leaves the server: an unknown name never reaches the provider.
 */
export function modelRejection(model: string): AiRejection | null {
  const clean = model.trim();
  if (!clean) {
    return { status: 400, code: "invalid_input", message: "Choose a model before asking the AI to run." };
  }
  if (!OPENROUTER_MODELS.some((entry) => entry.id === clean)) {
    return {
      status: 400,
      code: "model_not_allowed",
      message: `Model "${clean}" is not on the workspace allow-list.`,
    };
  }
  return null;
}

/**
 * The caller, from the session.
 *
 * The company comes from the caller's own membership row, read with the caller's
 * token, so a request cannot choose a company by asking for one. No token, an
 * expired token, or a user with no company is a refusal, not a fallback to the
 * caller's IP address.
 */
export async function resolveAiCaller(input: {
  request: Request;
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}): Promise<AiCaller | AiRejection> {
  const fetchImpl = input.fetchImpl ?? fetch;
  if (!input.url || !input.anonKey) {
    return {
      status: 503,
      code: "database_unconfigured",
      message: "AI is not available: the workspace database is not configured on this server.",
    };
  }
  const header = input.request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return { status: 401, code: "auth_required", message: "Sign in to use the AI features." };
  }
  let userId = "";
  try {
    const res = await fetchImpl(`${input.url}/auth/v1/user`, {
      headers: { apikey: input.anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return { status: 401, code: "session_expired", message: "Your session has expired. Sign in again." };
    }
    const user = (await res.json()) as { id?: string };
    userId = user?.id ?? "";
  } catch {
    return { status: 502, code: "session_expired", message: "Could not verify your session. Try again." };
  }
  if (!userId) {
    return { status: 401, code: "session_expired", message: "Your session has expired. Sign in again." };
  }

  let companyId = "";
  try {
    const res = await fetchImpl(
      `${input.url}/rest/v1/memberships?user_id=eq.${encodeURIComponent(userId)}&select=company_id&limit=1`,
      {
        headers: { apikey: input.anonKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!res.ok) return { status: 502, code: "no_company", message: "Could not read your company. Try again." };
    const rows = (await res.json()) as Array<{ company_id?: string }>;
    companyId = rows[0]?.company_id ?? "";
  } catch {
    return { status: 502, code: "no_company", message: "Could not read your company. Try again." };
  }
  if (!companyId) {
    return {
      status: 403,
      code: "no_company",
      message: "Your account is not in a company yet, so the AI is not available.",
    };
  }
  return { userId, companyId };
}
