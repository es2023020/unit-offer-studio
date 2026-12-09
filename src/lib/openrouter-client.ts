import type {
  OpenRouterCompleteRequest,
  OpenRouterCompleteResponse,
  OpenRouterStatusResponse,
} from "@/lib/openrouter-models";

/**
 * Once the workspace runs on Supabase, every AI call must carry the signed-in
 * user's access token so the server can verify the caller and meter usage per
 * user. Local-only mode has no session and sends no header.
 */
async function aiAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { getSupabaseClient } = await import("@/lib/supabase");
    const client = getSupabaseClient();
    if (!client) return {};
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * What the screen says when the AI route refuses.
 *
 * The route answers with a code as well as a message. Each code is a different
 * situation with a different next step: sign in again, wait for the allowance,
 * pick another model, try a smaller file, or accept that the model's answer could
 * not be read. Turning them all into one sentence is how a signed-out import once
 * looked like a broken parser.
 */
export function describeAiFailure(status: number, body: unknown): string {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const code = typeof record["code"] === "string" ? record["code"] : "";
  const message = typeof record["error"] === "string" ? record["error"] : "";
  switch (code) {
    case "auth_required":
    case "session_expired":
      return "Your session has expired. Sign in again, then retry the import. Nothing was saved.";
    case "rate_limited":
      return message || "The AI allowance is used up for now. Try again in a few minutes.";
    case "no_company":
    case "database_unconfigured":
    case "key_missing":
      return message || "The AI is not available on this workspace yet. Ask your administrator.";
    case "file_too_large":
      return message || "That file is larger than the 8 MB limit. Upload a smaller file, or paste the terms as text.";
    case "model_not_allowed":
      return message || "That model is not offered on this workspace. Pick another one in Settings.";
    case "invalid_input":
      return message || "The import request was incomplete. Paste the terms or attach a file, then try again.";
    case "plan_unreadable":
      return message || "The model's answer could not be read as a payment schedule. Try again, or switch model.";
    case "model_not_json":
      return message || "The model answered with prose instead of JSON. Try again, or switch model.";
    case "units_unreadable":
    case "project_unreadable":
      return message || "The model's answer could not be read. Try again, or switch model.";
    case "upstream_unreachable":
    case "upstream_failed":
      return message || "The AI provider did not answer. Try again in a moment.";
    default:
      break;
  }
  if (message) return message;
  return `The AI request failed (HTTP ${status}). Try again.`;
}

export async function fetchOpenRouterStatus(): Promise<OpenRouterStatusResponse> {
  const response = await fetch("/api/openrouter/status", {
    headers: { "X-Requested-With": "UnitOfferStudio", ...(await aiAuthHeaders()) },
  });
  if (!response.ok) {
    throw new Error("Could not check the AI configuration status.");
  }
  return (await response.json()) as OpenRouterStatusResponse;
}

export async function runOpenRouterTask(
  payload: OpenRouterCompleteRequest,
): Promise<OpenRouterCompleteResponse> {
  let response: Response;
  try {
    response = await fetch("/api/openrouter/complete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "UnitOfferStudio",
        ...(await aiAuthHeaders()),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      "Could not reach the app's AI route. Check your connection, then try again. Nothing was saved.",
    );
  }

  const body = (await response.json().catch(() => null)) as
    | OpenRouterCompleteResponse
    | { error?: string; code?: string }
    | null;

  if (!response.ok) {
    throw new Error(describeAiFailure(response.status, body));
  }
  if (!body || !("task" in body)) {
    throw new Error("Unexpected response format from the AI service.");
  }
  return body;
}

export async function fileToBoundedDataUrl(file: File | Blob, maxDimension = 1600): Promise<string> {
  if (typeof document === "undefined") {
    throw new Error("Image conversion requires a browser environment.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not decode uploaded image."));
      element.src = objectUrl;
    });
    const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
