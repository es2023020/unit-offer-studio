/**
 * The offer PDF, built on the server.
 *
 * It used to be built in the browser: the page loaded every brochure image, held
 * them in memory, and drew a 22-page document on the client. A slow laptop, a
 * phone, or one image that failed to load decided whether the client got the
 * offer, and the same offer could come out different on two machines.
 *
 * The builder itself is unchanged - the same jsPDF drawing code, so the pages are
 * the same pages. What moves is where it runs: here, where the images are signed
 * by the server, the memory is the server's, and the file arrives as a download.
 *
 * The one browser dependency in the builder was image loading: it drew each image
 * through a canvas to resize it. In Node there is no canvas, so this module hands
 * the builder an image loader that reads the bytes and the pixel size straight
 * from the PNG or JPEG header, and prints them at the same aspect ratio.
 */
import { collectSnapshotAssetPaths } from "@/lib/asset-paths";
import { recalculateSnapshot } from "@/lib/offer-engine";
import { buildOfferPdfDocument, type OfferPdfOptions } from "@/lib/offer-pdf";
import { SUPABASE_ASSET_BUCKET, SUPABASE_PATH_PREFIX } from "@/lib/supabase";
import {
  callerCompany,
  config,
  verifyCaller,
  type SupabaseConfig,
} from "@/lib/offers-write.server";

type ImageBox = { width: number; height: number };

function pngSize(bytes: Uint8Array): ImageBox | null {
  // 89 50 4E 47 0D 0A 1A 0A, then the IHDR chunk: width and height are the first
  // two big-endian 32-bit values after the 8-byte length and 4-byte type.
  if (bytes.length < 24) return null;
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((byte, index) => bytes[index] === byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function jpegSize(bytes: Uint8Array): ImageBox | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 carry the frame size.
    const isFrameHeader =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
    if (isFrameHeader) {
      const height = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0);
      const width = ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0);
      return width && height ? { width, height } : null;
    }
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

/** The pixel size of a PNG or JPEG, read from its header. */
export function imageSize(bytes: Uint8Array): ImageBox | null {
  return pngSize(bytes) ?? jpegSize(bytes);
}

export function imageFormat(bytes: Uint8Array): "PNG" | "JPEG" | null {
  return pngSize(bytes) ? "PNG" : jpegSize(bytes) ? "JPEG" : null;
}

export function toDataUrl(bytes: Uint8Array, format: "PNG" | "JPEG"): string {
  const base64 = Buffer.from(bytes).toString("base64");
  return `data:image/${format === "PNG" ? "png" : "jpeg"};base64,${base64}`;
}

/**
 * The image loader the builder uses on the server.
 *
 * Same contract as the browser one: a data URL, its format, and the size in
 * pixels. It does not downscale - there is no canvas to do it with - so an image
 * is embedded as it was uploaded. The builder draws it by its aspect ratio, so the
 * page looks the same; the file is larger for a very large source image.
 */
export async function serverImageLoader(
  src: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<{ dataUrl: string; format: "PNG" | "JPEG"; width: number; height: number } | null> {
  if (!src) return null;
  if (src.startsWith("data:image/")) {
    const comma = src.indexOf(",");
    if (comma < 0) return null;
    const header = src.slice(0, comma);
    const isBase64 = header.includes(";base64");
    const payload = src.slice(comma + 1);
    const bytes = isBase64
      ? new Uint8Array(Buffer.from(payload, "base64"))
      : new Uint8Array(Buffer.from(decodeURIComponent(payload), "binary"));
    const format = imageFormat(bytes);
    const size = imageSize(bytes);
    if (!format || !size) return null;
    return { dataUrl: toDataUrl(bytes, format), format, width: size.width, height: size.height };
  }
  if (!/^https?:\/\//i.test(src)) return null;
  const res = await fetchImpl(src, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const format = imageFormat(bytes);
  const size = imageSize(bytes);
  if (!format || !size) return null;
  return { dataUrl: toDataUrl(bytes, format), format, width: size.width, height: size.height };
}

/**
 * A short-lived link for one stored asset.
 *
 * The server signs with its own key, so the browser never needs the storage
 * permission to print an offer, and a path that is not a stored asset (an http
 * link, a data URL, a local preview) is passed through untouched.
 */
export async function signAssetPaths(
  cfg: SupabaseConfig,
  paths: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const key = cfg.serviceKey || cfg.anonKey;
  const entries = await Promise.all(
    [...new Set(paths)].map(async (path) => {
      if (!path) return null;
      if (/^(https?:|data:)/i.test(path)) return [path, path] as const;
      if (!path.startsWith(SUPABASE_PATH_PREFIX)) return null;
      const objectPath = path.slice(SUPABASE_PATH_PREFIX.length);
      const res = await fetchImpl(
        `${cfg.url}/storage/v1/object/sign/${SUPABASE_ASSET_BUCKET}/${objectPath}`,
        {
          method: "POST",
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ expiresIn: 900 }),
          signal: AbortSignal.timeout(10_000),
        },
      ).catch(() => null);
      if (!res || !res.ok) return null;
      const body = (await res.json().catch(() => null)) as { signedURL?: string } | null;
      if (!body?.signedURL) return null;
      return [path, `${cfg.url}/storage/v1${body.signedURL}`] as const;
    }),
  );
  return Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => !!entry));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function safeSlug(value: string, fallback: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || fallback;
}

/**
 * POST /api/offers/pdf  { offerId, preparedBy? }
 *
 * The offer is read from the caller's own company, so an id from somewhere else
 * is not found rather than printed.
 */
export async function handleOfferPdf(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "bad_request", message: "Ask for the offer PDF with a POST." }, 405);
  }
  const cfg = config();
  if (!cfg) {
    return json(
      { error: "not_configured", message: "The server is not configured, so the PDF cannot be built." },
      503,
    );
  }
  const caller = await verifyCaller(request, cfg);
  if (caller instanceof Response) return caller;
  const company = await callerCompany(cfg, caller);
  if (company instanceof Response) return company;

  const body = (await request.json().catch(() => null)) as {
    offerId?: string;
    preparedBy?: string;
    /** What is on screen, so the file prints the page the person is looking at. */
    snapshot?: unknown;
  } | null;
  const offerId = typeof body?.offerId === "string" ? body.offerId.trim() : "";
  if (!offerId) {
    return json({ error: "bad_request", message: "An offer id is needed to build the PDF." }, 400);
  }

  const key = cfg.serviceKey || caller.token;
  const res = await fetch(
    `${cfg.url}/rest/v1/offers?id=eq.${encodeURIComponent(offerId)}&company_id=eq.${encodeURIComponent(company.companyId)}&select=*&limit=1`,
    {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  if (!res || !res.ok) {
    return json({ error: "read_failed", message: "Could not read that offer." }, 502);
  }
  const rows = (await res.json().catch(() => [])) as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) {
    return json({ error: "not_found", message: "That offer is not in this company." }, 404);
  }

  const posted = body?.snapshot && typeof body.snapshot === "object" ? body.snapshot : null;
  const stored = (posted ?? row["snapshot"] ?? {}) as Record<string, unknown>;
  const snapshot = recalculateSnapshot(stored as never) as unknown as {
    project?: unknown;
    unit?: { code?: string };
    includedBrochurePages?: unknown;
  };
  const assetUrls = await signAssetPaths(
    cfg,
    collectSnapshotAssetPaths(snapshot as never),
  );

  let buffer: ArrayBuffer;
  try {
    const doc = await buildOfferPdfDocument(
      row as never,
      { ...(snapshot as object), fullProposal: true } as never,
      assetUrls,
      {
        preparedBy: typeof body?.preparedBy === "string" ? body.preparedBy : undefined,
        imageLoader: (src) => serverImageLoader(src),
      } as OfferPdfOptions,
    );
    buffer = doc.output("arraybuffer") as ArrayBuffer;
  } catch (cause) {
    const message =
      cause instanceof Error ? cause.message : "The offer PDF could not be built.";
    return json({ error: "pdf_failed", message }, 422);
  }

  const unitCode = String((snapshot.unit?.code as string | undefined) ?? "");
  const clientName = String(row["client_name"] ?? "");
  const filename = `Offer-${safeSlug(unitCode, "Unit")}-${safeSlug(clientName, "Client")}.pdf`;
  return new Response(buffer, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
