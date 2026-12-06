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
  const { data: roleRow, error: roleError } = await client
    .from("user_roles")
    .select("role, name, email")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (roleError || !roleRow) {
    throw new Error(roleError?.message ?? "No workspace role assigned to this account.");
  }
  return {
    id: data.user.id,
    email: (roleRow.email as string) || data.user.email || email,
    name: (roleRow.name as string) || (data.user.email?.split("@")[0] ?? "Team Member"),
    role: roleRow.role === "admin" ? "admin" : "agent",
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
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { name: name?.trim() || "" } },
  });
  if (error || !data.user) {
    throw new Error(error?.message ?? "Could not create Supabase account.");
  }
  const { data: roleRow } = await client
    .from("user_roles")
    .select("role, name, email")
    .eq("user_id", data.user.id)
    .maybeSingle();
  return {
    id: data.user.id,
    email: (roleRow?.email as string) || data.user.email || email,
    name: (roleRow?.name as string) || name?.trim() || (email.split("@")[0] ?? "Team Member"),
    role: roleRow?.role === "admin" ? "admin" : "agent",
  };
}

export async function signOutSupabaseAuth(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  signedUrlCache.clear();
  await client.auth.signOut();
}

export async function uploadSupabaseStorageAsset(
  projectId: string,
  category: string,
  file: File,
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const extension =
    file.name
      .split(".")
      .pop()
      ?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const objectPath = `${projectId}/${category}/${crypto.randomUUID()}.${extension}`;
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
