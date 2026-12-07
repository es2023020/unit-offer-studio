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
  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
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

  const legacy = await client
    .from("user_roles")
    .select("role, name, email")
    .eq("user_id", userId)
    .maybeSingle();
  if (!legacy.error && legacy.data) {
    return {
      role: legacy.data.role === "admin" ? "admin" : "agent",
      name: String(legacy.data.name ?? "") || fallbackName,
      email: String(legacy.data.email ?? "") || fallbackEmail,
      companyId: null,
    };
  }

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
    name: identity?.name ?? name?.trim() ?? (email.split("@")[0] ?? "Team Member"),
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
  const { data: session } = await client.auth.getSession();
  if (!session.session) return null;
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
  const { error } = await client.storage
    .from(SUPABASE_ASSET_BUCKET)
    .upload(objectPath, file, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
    });
  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }
  return `${SUPABASE_PATH_PREFIX}${objectPath}`;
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
