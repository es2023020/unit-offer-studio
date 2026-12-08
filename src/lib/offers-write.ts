/**
 * Client side of the offer write path.
 *
 * Every call here either returns the row the server saved or throws. It never
 * falls back to writing locally: a save that did not reach the database must not
 * be able to look like one that did. The caller decides how to show the failure,
 * and an expired session is its own error so the screen can offer a sign-in
 * rather than a retry that cannot work.
 */
import { getSupabaseClient } from "@/lib/supabase";

export class SessionExpiredError extends Error {
  constructor(message = "Your session has expired. Sign in again.") {
    super(message);
    this.name = "SessionExpiredError";
  }
}

export class ServerWriteError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ServerWriteError";
    this.status = status;
  }
}

async function accessToken(): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new SessionExpiredError("The server is not configured, so this cannot be saved there.");
  }
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new SessionExpiredError();
  return token;
}

async function call<T>(path: string, method: "POST" | "PATCH", body: unknown): Promise<T> {
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ServerWriteError("Could not reach the server. The offer is not saved.", 0);
  }

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; rows?: unknown; error?: string; message?: string }
    | null;

  if (!response.ok) {
    if (response.status === 401 || payload?.error === "session_expired") {
      throw new SessionExpiredError(payload?.message ?? undefined);
    }
    throw new ServerWriteError(
      payload?.message ?? "The offer was not saved.",
      response.status,
    );
  }
  return (payload?.rows ?? payload) as T;
}

export async function createOfferOnServer<T extends Record<string, unknown>>(offer: T): Promise<T> {
  const rows = await call<T[] | T>("/api/offers", "POST", offer);
  return Array.isArray(rows) ? (rows[0] as T) : rows;
}

export async function updateOfferOnServer<T extends Record<string, unknown>>(
  id: string,
  fields: Partial<T>,
): Promise<T> {
  const rows = await call<T[] | T>("/api/offers", "PATCH", { id, fields });
  return Array.isArray(rows) ? (rows[0] as T) : rows;
}

/**
 * Mark an offer sent, naming the number it went to.
 *
 * The status and the number go in one request so the audit line says where the
 * offer went, rather than only that it moved.
 */
export async function markOfferSentOnServer<T extends Record<string, unknown>>(
  id: string,
  sentTo: string,
): Promise<T> {
  const rows = await call<T[] | T>("/api/offers", "PATCH", {
    id,
    fields: { status: "sent" },
    sentTo,
  });
  return Array.isArray(rows) ? (rows[0] as T) : rows;
}

export async function approveOfferOnServer<T extends Record<string, unknown>>(
  offerId: string,
  decision: "approved" | "rejected",
  reason?: string,
): Promise<T> {
  const row = await call<T>("/api/offers/approve", "POST", { offerId, decision, reason });
  return row;
}
