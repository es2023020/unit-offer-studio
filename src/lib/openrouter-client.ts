import type {
  OpenRouterCompleteRequest,
  OpenRouterCompleteResponse,
  OpenRouterStatusResponse,
} from "@/lib/openrouter-models";

export async function fetchOpenRouterStatus(): Promise<OpenRouterStatusResponse> {
  const response = await fetch("/api/openrouter/status", {
    headers: { "X-Requested-With": "UnitOfferStudio" },
  });
  if (!response.ok) {
    throw new Error("Could not check OpenRouter configuration status.");
  }
  return (await response.json()) as OpenRouterStatusResponse;
}

export async function runOpenRouterTask(
  payload: OpenRouterCompleteRequest,
): Promise<OpenRouterCompleteResponse> {
  const response = await fetch("/api/openrouter/complete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "UnitOfferStudio",
    },
    body: JSON.stringify(payload),
  });

  const body = (await response.json().catch(() => null)) as
    | OpenRouterCompleteResponse
    | { error?: string }
    | null;

  if (!response.ok) {
    const msg =
      body && "error" in body && typeof body.error === "string"
        ? body.error
        : `OpenRouter request failed (HTTP ${response.status}).`;
    throw new Error(msg);
  }
  if (!body || !("task" in body)) {
    throw new Error("Unexpected response format from OpenRouter proxy.");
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
