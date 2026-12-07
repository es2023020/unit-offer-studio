/**
 * Server-side view of the backend configuration. Values are never returned,
 * only whether they are present and whether the database answers.
 */
export type BackendStatus = {
  configured: boolean;
  databaseReachable: boolean;
  aiConfigured: boolean;
  checkedAt: string;
};

function envValue(...keys: string[]): string {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export async function readBackendStatus(): Promise<BackendStatus> {
  const url = envValue("SUPABASE_URL", "VITE_SUPABASE_URL");
  const key = envValue("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY");
  const aiConfigured = Boolean(envValue("OPENROUTER_API_KEY"));
  const configured = Boolean(url && key);
  let databaseReachable = false;
  if (configured) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const response = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
        headers: { apikey: key, authorization: `Bearer ${key}` },
        signal: controller.signal,
      });
      clearTimeout(timer);
      databaseReachable = response.ok;
    } catch {
      databaseReachable = false;
    }
  }
  return { configured, databaseReachable, aiConfigured, checkedAt: new Date().toISOString() };
}
