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
 * Record that a WhatsApp draft was opened for an offer.
 *
 * Opening the composer is not a delivery. The salesperson still presses Send in
 * WhatsApp, and may close the tab, so this sends no status at all: the offer stays
 * where it was and the server writes a trail line that says only that a draft was
 * opened, for which number. Marking an offer sent stays an administrator's own
 * action.
 */
export async function recordWhatsappDraftOnServer(
  id: string,
  number: string,
): Promise<{ ok?: boolean }> {
  return await call<{ ok?: boolean }>("/api/offers", "PATCH", {
    id,
    draftShared: { channel: "whatsapp", number },
  });
}

export async function approveOfferOnServer<T extends Record<string, unknown>>(
  offerId: string,
  decision: "approved" | "rejected",
  reason?: string,
): Promise<T> {
  const row = await call<T>("/api/offers/approve", "POST", { offerId, decision, reason });
  return row;
}

/**
 * The offer PDF, built by the server and handed back as a file.
 *
 * It used to be drawn in the browser, image by image, and one image that failed to
 * load could leave the client with a blank page. The snapshot is sent with the
 * request so the file prints exactly what is on screen, unsaved edits included;
 * the server still checks that the offer belongs to the caller's company.
 */
export async function fetchOfferPdfBlob(input: {
  offerId: string;
  snapshot?: unknown;
  preparedBy?: string | undefined;
}): Promise<{ blob: Blob; filename: string }> {
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch("/api/offers/pdf", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
  } catch {
    throw new ServerWriteError("Could not reach the server. The offer PDF was not built.", 0);
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: string; message?: string }
      | null;
    if (response.status === 401 || payload?.error === "session_expired") {
      throw new SessionExpiredError(payload?.message ?? undefined);
    }
    throw new ServerWriteError(
      payload?.message ?? "The offer PDF could not be built.",
      response.status,
    );
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "offer.pdf";
  return { blob, filename };
}

/**
 * The offer PDF, built by the server, saved to the person's machine.
 *
 * It used to be drawn in the browser, image by image, and one image that failed to
 * load could leave the client with a blank page. The snapshot is sent with the
 * request so the file prints exactly what is on screen, unsaved edits included;
 * the server still checks that the offer belongs to the caller's company.
 */
export async function downloadOfferPdfFromServer(input: {
  offerId: string;
  snapshot?: unknown;
  preparedBy?: string | undefined;
}): Promise<string> {
  const { blob, filename } = await fetchOfferPdfBlob(input);
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    URL.revokeObjectURL(url);
  }
  return filename;
}
