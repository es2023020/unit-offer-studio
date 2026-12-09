import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SUPABASE_ASSET_BUCKET = "unit-offer-assets";
export const SUPABASE_PATH_PREFIX = "sb://";

let cachedClient: SupabaseClient | null | undefined;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

function getEnvString(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.[key]?.trim() ?? "";
  } catch {
    return "";
  }
}

export function getSupabaseConfig(): { url: string; key: string } {
  const url = getEnvString("VITE_SUPABASE_URL");
  const key =
    getEnvString("VITE_SUPABASE_PUBLISHABLE_KEY") || getEnvString("VITE_SUPABASE_ANON_KEY");
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;
  const { url, key } = getSupabaseConfig();
  if (!url || !key) {
    cachedClient = null;
    return null;
  }
  // Read the link before the client consumes it.
  if (readRecoveryLink()) recoveryLinkSeen = true;
  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
}

/**
 * Sends the recovery email. The address is not confirmed either way: a caller learns
 * nothing about whether an account exists, and the account owner gets the only signal.
 * The sender is Supabase's default until the product has a verified sending domain, so
 * the message reads as coming from the product, not from a developer's company.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Password reset is not configured on this deployment.");
  }
  const options = typeof window === "undefined" ? {} : { redirectTo: `${window.location.origin}/` };
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), options);
  if (error) throw new Error(error.message);
}

/** Sets the new password on the session the recovery link opened. */
export async function updatePassword(password: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Password reset is not configured on this deployment.");
  }
  const { error } = await client.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

/**
 * A recovery link puts its tokens in the URL, and the Supabase client strips them the
 * first time it reads the session. This is captured at that moment so the page can
 * still tell a reset link from an ordinary visit after the address bar is clean.
 */
let recoveryLinkSeen = false;

function readRecoveryLink(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.replace(/^#/, "");
  const query = window.location.search.replace(/^\?/, "");
  const params = new URLSearchParams(hash || query);
  return params.get("type") === "recovery";
}

/** True while the page is holding a recovery link's session rather than a normal one. */
export function isRecoveryLink(): boolean {
  if (readRecoveryLink()) recoveryLinkSeen = true;
  return recoveryLinkSeen;
}

type WorkspaceIdentity = {
  role: "admin" | "agent";
  name: string;
  email: string;
  companyId: string | null;
};

/**
 * Who this account is inside the workspace. After the tenancy migration the
 * answer lives in public.memberships, which carries the company. public.user_roles
 * is only read as a fallback, for a database that has not been migrated yet.
 */
async function loadWorkspaceIdentity(
  client: SupabaseClient,
  userId: string,
  fallbackEmail: string,
  fallbackName: string,
): Promise<WorkspaceIdentity | null> {
  const membership = await client
    .from("memberships")
    .select("role, name, email, company_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership.error && membership.data) {
    return {
      role: membership.data.role === "admin" ? "admin" : "agent",
      name: String(membership.data.name ?? "") || fallbackName,
      email: String(membership.data.email ?? "") || fallbackEmail,
      companyId: membership.data.company_id ? String(membership.data.company_id) : null,
    };
  }

  // No user_roles fallback: the table was revoked from authenticated when roles
  // moved to memberships, so asking it can only ever return 42501. An account
  // without a membership has no role in this app.
  return null;
}

export async function signInWithSupabaseAuth(
  email: string,
  password: string,
): Promise<{
  id: string;
  email: string;
  name: string;
  role: "admin" | "agent";
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message ?? "Invalid email or password.");
  }
  const identity = await loadWorkspaceIdentity(
    client,
    data.user.id,
    data.user.email || email,
    data.user.email?.split("@")[0] ?? "Team Member",
  );
  if (!identity) {
    throw new Error("No workspace membership for this account.");
  }
  return {
    id: data.user.id,
    email: identity.email,
    name: identity.name,
    role: identity.role,
  };
}

export async function signUpWithSupabaseAuth(
  email: string,
  password: string,
  name?: string,
): Promise<{
  id: string;
  email: string;
  name: string;
  role: "admin" | "agent";
  needsEmailConfirmation: boolean;
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { name: name?.trim() || "" } },
  });
  if (error || !data.user) {
    const message = error?.message ?? "";
    // Supabase reports a refused insert into auth.users as this generic line.
    // Here it means the invitation trigger said no, and the user needs to know
    // that an invitation is what is missing rather than that the site is broken.
    if (/database error saving new user/i.test(message)) {
      throw new Error(
        "Sign-ups are invitation-only. Ask an administrator for an invitation to this company, then create the account with the same email address.",
      );
    }
    if (/already registered|already been registered/i.test(message)) {
      throw new Error("That email already has an account. Sign in instead.");
    }
    throw new Error(message || "Could not create Supabase account.");
  }
  // No session means the project requires the confirmation link to be clicked
  // before the account can sign in. Saying so here is the difference between a
  // user waiting for an email and a user believing the app is broken.
  const needsEmailConfirmation = !data.session;
  const identity = needsEmailConfirmation
    ? null
    : await loadWorkspaceIdentity(
        client,
        data.user.id,
        data.user.email || email,
        name?.trim() || (email.split("@")[0] ?? "Team Member"),
      );
  return {
    id: data.user.id,
    email: identity?.email ?? data.user.email ?? email,
    name: identity?.name ?? name?.trim() ?? email.split("@")[0] ?? "Team Member",
    role: identity?.role ?? "agent",
    needsEmailConfirmation,
  };
}

export async function signOutSupabaseAuth(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  signedUrlCache.clear();
  await client.auth.signOut();
}

/**
 * The company of the signed-in caller, read through their own session.
 *
 * Storage objects are laid out as <company>/<project>/<category>/<file>, and the
 * bucket's policy reads the company from the first folder and refuses anything
 * else, so an upload into another company's folder cannot succeed even if the
 * client asks for one.
 */
async function currentCompanyId(client: SupabaseClient): Promise<string | null> {
  // The local session can outlive the session it describes: revoked on the auth
  // server, or expired while the tab was asleep. Asking the auth server costs one
  // call and turns a confusing policy refusal into a plain "sign in again".
  const { data: user } = await client.auth.getUser();
  if (!user.user) return null;
  const { data, error } = await client
    .from("memberships")
    .select("company_id")
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return (data as { company_id?: string } | null)?.company_id ?? null;
}

export async function uploadSupabaseStorageAsset(
  projectId: string,
  category: string,
  file: File,
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const companyId = await currentCompanyId(client);
  if (!companyId) {
    throw new Error("Sign in to upload files to this workspace.");
  }
  const extension =
    file.name
      .split(".")
      .pop()
      ?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const objectPath = `${companyId}/${projectId}/${category}/${crypto.randomUUID()}.${extension}`;
  const { error } = await client.storage.from(SUPABASE_ASSET_BUCKET).upload(objectPath, file, {
    contentType: file.type || "application/octet-stream",
    upsert: true,
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }
  return `${SUPABASE_PATH_PREFIX}${objectPath}`;
}

/**
 * The offer PDF, stored once per offer under the company's own folder.
 *
 * A re-send replaces the previous file rather than piling copies up, and the
 * path names the offer so a link can be traced back to it.
 */
export async function uploadOfferPdfAsset(
  projectId: string,
  offerId: string,
  blob: Blob,
  filename: string,
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("The server is not configured, so the PDF cannot be stored.");
  const companyId = await currentCompanyId(client);
  if (!companyId) throw new Error("Sign in to send an offer.");
  const objectPath = `${companyId}/${projectId}/offer-${offerId}/${filename}`;
  const { error } = await client.storage
    .from(SUPABASE_ASSET_BUCKET)
    .upload(objectPath, blob, { contentType: "application/pdf", upsert: true });
  if (error) throw new Error(`The PDF could not be stored: ${error.message}`);
  return `${SUPABASE_PATH_PREFIX}${objectPath}`;
}

/** A link that lives exactly as long as the caller asks, up to a year. */
export async function resolveSupabaseSignedUrlFor(
  path: string,
  seconds: number,
): Promise<string | null> {
  if (!path.startsWith(SUPABASE_PATH_PREFIX)) return null;
  const client = getSupabaseClient();
  if (!client) return null;
  const objectPath = path.slice(SUPABASE_PATH_PREFIX.length);
  const { data, error } = await client.storage
    .from(SUPABASE_ASSET_BUCKET)
    .createSignedUrl(objectPath, Math.max(60, Math.min(seconds, 31_536_000)));
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function resolveSupabaseSignedUrl(path: string): Promise<string | null> {
  if (!path.startsWith(SUPABASE_PATH_PREFIX)) return null;
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }
  const client = getSupabaseClient();
  if (!client) return null;
  const objectPath = path.slice(SUPABASE_PATH_PREFIX.length);
  const { data, error } = await client.storage
    .from(SUPABASE_ASSET_BUCKET)
    .createSignedUrl(objectPath, 3600);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(path, {
    url: data.signedUrl,
    expiresAt: Date.now() + 3600 * 1000,
  });
  return data.signedUrl;
}

export async function deleteSupabaseStorageAsset(path: string): Promise<void> {
  if (!path.startsWith(SUPABASE_PATH_PREFIX)) return;
  const client = getSupabaseClient();
  if (!client) return;
  const objectPath = path.slice(SUPABASE_PATH_PREFIX.length);
  signedUrlCache.delete(path);
  await client.storage.from(SUPABASE_ASSET_BUCKET).remove([objectPath]);
}

/**
 * Best-effort background sync helper for mirroring workspace changes to Supabase
 * without blocking local optimistic updates.
 */
export function runSupabaseSync(task: (client: SupabaseClient) => PromiseLike<unknown>): void {
  const client = getSupabaseClient();
  if (!client) return;
  void Promise.resolve(task(client)).catch((err: unknown) => {
    console.warn("[supabase-sync]", err instanceof Error ? err.message : err);
  });
}

/**
 * A stored file, back in the browser.
 *
 * The brochure PDF is kept in storage, and the one thing that needs it again is reading a
 * brochure that was imported before its text was kept: the page images are already stored,
 * the words were never written down. Reading the file the project already holds is the
 * only way to get them without asking anyone to import it a second time.
 */
export async function downloadSupabaseStorageAsset(path: string): Promise<File> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const objectPath = path.startsWith(SUPABASE_PATH_PREFIX)
    ? path.slice(SUPABASE_PATH_PREFIX.length)
    : path;
  const { data, error } = await client.storage.from(SUPABASE_ASSET_BUCKET).download(objectPath);
  if (error || !data) {
    throw new Error(`The stored file could not be read: ${error?.message ?? "not found"}`);
  }
  const name = objectPath.split("/").pop() ?? "brochure.pdf";
  return new File([data], name, { type: data.type || "application/pdf" });
}
