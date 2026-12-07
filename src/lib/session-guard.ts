/**
 * Who is actually signed in, for the route guard.
 *
 * The guard used to read the stored user id and nothing else, so a stored key
 * kept the workspace rendering after the session behind it was gone. A key can
 * outlive its session: it expires, it is revoked, or it was typed into the
 * browser by hand. Rendering the workspace on that key alone is how someone
 * reaches the app with no sign-in at all.
 *
 * The decision is split out from the Supabase call so it can be tested without
 * a network: the caller supplies the stored id, whether Supabase is configured,
 * the server's answer, and the way to clear a stale key.
 */
import { getCurrentUser, signOutWorkspace } from "@/lib/workspace-store";
import { getSupabaseClient } from "@/lib/supabase";

export type SessionGuardDeps = {
  /** The id stored in this browser, if any. */
  localUserId: string | null;
  /** False on a deployment with no Supabase project, where the local demo runs. */
  hasSupabase: boolean;
  /** Asks the auth server who the session belongs to, or null when there is none. */
  askServer: () => Promise<{ id: string } | null>;
  /** Drops the stored id. */
  clearLocal: () => void;
};

export async function resolveSignedInUser(deps: SessionGuardDeps): Promise<string | null> {
  // No Supabase project: the local-only workspace is the whole app, and there is
  // no server to ask. Behaviour is unchanged from before this guard existed.
  if (!deps.hasSupabase) return deps.localUserId;

  const server = await deps.askServer();
  if (!server) {
    // The stored key outlived the session behind it. Clear it, so the next visit
    // starts at sign-in instead of a workspace with no credentials.
    if (deps.localUserId) deps.clearLocal();
    return null;
  }
  if (!deps.localUserId || deps.localUserId !== server.id) {
    // The server knows a session, but this browser points somewhere else, or
    // nowhere. Both are a sign-in away from being right; neither is access.
    if (deps.localUserId) deps.clearLocal();
    return null;
  }
  return server.id;
}

/** The route guard's question, wired to the real store and Supabase client. */
export async function signedInUserId(): Promise<string | null> {
  const client = getSupabaseClient();
  return resolveSignedInUser({
    localUserId: getCurrentUser()?.id ?? null,
    hasSupabase: Boolean(client),
    askServer: async () => {
      if (!client) return null;
      const { data } = await client.auth.getUser();
      return data.user ? { id: data.user.id } : null;
    },
    clearLocal: () => signOutWorkspace(),
  });
}
