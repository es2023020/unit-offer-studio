/**
 * Client side of account management.
 *
 * Every call either returns what the server did or throws. There is no local
 * fallback: an account that was not created on the server must not appear to be.
 */
import { SessionExpiredError, accessToken, ServerWriteError } from "@/lib/workspace-write";

export type TeamMember = {
  user_id: string;
  email: string;
  name: string;
  role: "admin" | "agent";
  created_at: string;
  /** False when the account is deactivated. Null when the server could not tell. */
  active?: boolean | null;
};

export type TeamList = { members: TeamMember[]; you: string; role: "admin" | "agent" };

async function call<T>(path: string, method: "GET" | "POST" | "DELETE", body?: unknown): Promise<T> {
  const token = await accessToken();
  if (!token) throw new SessionExpiredError();

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ServerWriteError("Could not reach the server. Nothing was changed.", 0);
  }

  const payload = (await response.json().catch(() => null)) as
    | (Record<string, unknown> & { message?: string; error?: string })
    | null;

  if (response.status === 401) {
    throw new SessionExpiredError(payload?.message ?? "Your session has expired. Sign in again.");
  }
  if (!response.ok) {
    throw new ServerWriteError(
      payload?.message ?? "That change was not saved.",
      response.status,
    );
  }
  return payload as T;
}

export function listTeam(): Promise<TeamList> {
  return call<TeamList>("/api/team/members", "GET");
}

/** Invite an address by email. No password is chosen here; the link sets one. */
export function inviteByEmail(input: { email: string; name?: string }): Promise<{ invited: string }> {
  return call("/api/team/invites", "POST", input);
}

export function createAgent(input: {
  email: string;
  password: string;
  name: string;
}): Promise<{ user_id: string; email: string; role: string }> {
  return call("/api/team/agents", "POST", input);
}

export function resetAgentPassword(userId: string, password: string): Promise<unknown> {
  return call("/api/team/agents/password", "POST", { user_id: userId, password });
}

export function setAgentActive(userId: string, active: boolean): Promise<unknown> {
  return call("/api/team/agents/status", "POST", { user_id: userId, active });
}

/**
 * Remove a member for good. One account id, never a list: the server refuses
 * anything else, and only an administrator can call it at all.
 */
export function removeMember(userId: string): Promise<{ user_id: string; removed: boolean }> {
  return call("/api/team/members", "DELETE", { user_id: userId });
}

/** A password an admin can read out to the agent once. No ambiguous characters. */
export function generatePassword(length = 14): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}
