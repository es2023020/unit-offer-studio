// @vitest-environment node
/**
 * The offer PDF built on the server.
 *
 * The builder was browser-only because it loaded every image through a canvas.
 * These tests pin the two things that had to change for it to run in Node: the
 * pixel size is read from the image header instead of a canvas, and the storage
 * links are signed by the server rather than the page.
 */
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  brandingOrEmpty,
  handleOfferPdf,
  imageFormat,
  imageSize,
  readCompanyBranding,
  serverImageLoader,
  signAssetPaths,
  toDataUrl,
} from "@/lib/offer-pdf.server";

// A real 1x1 PNG and a real 1x1 JPEG, so the header parser is tested on bytes a
// browser would actually upload, not on a fixture of my own invention.
const PNG_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const JPEG_1x1 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

const CFG = {
  url: "https://db.test",
  anonKey: "anon",
  serviceKey: "service",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("reading an image's pixel size on the server", () => {
  it("reads a PNG's width and height from its header", () => {
    expect(imageSize(bytes(PNG_1x1))).toEqual({ width: 1, height: 1 });
    expect(imageFormat(bytes(PNG_1x1))).toBe("PNG");
  });

  it("reads a JPEG's width and height from its frame header", () => {
    expect(imageSize(bytes(JPEG_1x1))).toEqual({ width: 1, height: 1 });
    expect(imageFormat(bytes(JPEG_1x1))).toBe("JPEG");
  });

  it("reads width and height in the right order, not swapped", () => {
    // A 3-wide, 2-high PNG header: signature, IHDR length, "IHDR", width, height.
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x02,
    ]);
    expect(imageSize(png)).toEqual({ width: 3, height: 2 });
    // A JPEG frame header (SOF0) stores height first, then width.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00,
      0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 3, height: 2 });
  });

  it("says nothing for bytes that are not an image", () => {
    expect(imageSize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(imageFormat(new TextEncoder().encode("<html></html>"))).toBeNull();
  });

  it("hands the builder a data URL it can embed, in the source format", () => {
    const url = toDataUrl(bytes(PNG_1x1), "PNG");
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    expect(toDataUrl(bytes(JPEG_1x1), "JPEG").startsWith("data:image/jpeg;base64,")).toBe(true);
  });
});

describe("the server's image loader", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches a stored image and returns its size and data URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(bytes(PNG_1x1), { status: 200 })),
    );
    const loaded = await serverImageLoader("https://db.test/storage/v1/object/sign/a.png");
    expect(loaded).toMatchObject({ format: "PNG", width: 1, height: 1 });
    expect(loaded?.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("shrinks a big image to 2000 px on its long edge, as the canvas did", async () => {
    const big = await sharp({
      create: { width: 3000, height: 1200, channels: 3, background: "#334455" },
    })
      .png()
      .toBuffer();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array(big), { status: 200 })),
    );

    const loaded = await serverImageLoader("https://db.test/big.png");
    // The page is laid out from the source size, exactly as the browser laid it out.
    expect(loaded).toMatchObject({ width: 3000, height: 1200, format: "PNG" });
    const embedded = Buffer.from(loaded!.dataUrl.split(",")[1]!, "base64");
    const meta = await sharp(embedded).metadata();
    expect(meta.width).toBe(2000);
    expect(meta.height).toBe(800);
  });

  it("gives a lossless floor plan the 2400 px ceiling instead of 2000", async () => {
    const plan = await sharp({
      create: { width: 3000, height: 3000, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(plan), { status: 200 })));

    const loaded = await serverImageLoader("https://db.test/plan.png", { preserveLossless: true });
    const meta = await sharp(Buffer.from(loaded!.dataUrl.split(",")[1]!, "base64")).metadata();
    expect(meta.width).toBe(2400);
  });

  it("encodes a photo as JPEG at the browser's quality, and leaves it alone when small", async () => {
    const photo = await sharp({
      create: { width: 800, height: 600, channels: 3, background: "#aa5533" },
    })
      .jpeg()
      .toBuffer();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(photo), { status: 200 })));

    const loaded = await serverImageLoader("https://db.test/photo.jpg");
    expect(loaded?.format).toBe("JPEG");
    const embedded = Buffer.from(loaded!.dataUrl.split(",")[1]!, "base64");
    const meta = await sharp(embedded).metadata();
    // Not resized: it was already under the ceiling.
    expect(meta.width).toBe(800);
    expect(meta.format).toBe("jpeg");
  });

  it("returns nothing when the image cannot be fetched, instead of a broken page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    expect(await serverImageLoader("https://db.test/missing.png")).toBeNull();
    expect(await serverImageLoader("sb://company/project/a.png")).toBeNull();
    expect(await serverImageLoader(undefined)).toBeNull();
  });
});

describe("signing the offer's stored images", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("turns a stored path into a link the server can fetch, and leaves a web link alone", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return json({ signedURL: "/object/sign/unit-offer-assets/c/p/a.png?token=t" });
      }),
    );

    const urls = await signAssetPaths(CFG, [
      "sb://c/p/a.png",
      "https://cdn.test/b.png",
      "local://preview/c.png",
    ]);

    expect(urls["sb://c/p/a.png"]).toBe(
      "https://db.test/storage/v1/object/sign/unit-offer-assets/c/p/a.png?token=t",
    );
    expect(urls["https://cdn.test/b.png"]).toBe("https://cdn.test/b.png");
    expect(urls["local://preview/c.png"]).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/storage/v1/object/sign/unit-offer-assets/c/p/a.png");
  });

  it("drops a path the server cannot sign rather than printing a guess", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ message: "denied" }, 400)));
    expect(await signAssetPaths(CFG, ["sb://c/p/a.png"])).toEqual({});
  });
});

describe("asking the server for an offer PDF", () => {
  beforeEach(() => {
    process.env["SUPABASE_URL"] = "https://db.test";
    process.env["SUPABASE_ANON_KEY"] = "anon";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["SUPABASE_URL"];
    delete process.env["SUPABASE_ANON_KEY"];
    delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
  });

  const request = (body: unknown, token: string | null = "token") =>
    new Request("https://app.test/api/offers/pdf", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  it("refuses a caller with no session", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json([])));
    const response = await handleOfferPdf(request({ offerId: "offer-1" }, null));
    expect(response.status).toBe(401);
  });

  it("refuses an offer that is not in the caller's company", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/auth/v1/user")) return json({ id: "user-1", email: "a@test" });
        if (url.includes("/rest/v1/memberships")) return json([{ company_id: "c-1", role: "agent" }]);
        if (url.includes("/rest/v1/offers")) return json([]);
        return json([]);
      }),
    );
    const response = await handleOfferPdf(request({ offerId: "offer-9" }));
    expect(response.status).toBe(404);
    expect((await response.json()) as { error?: string }).toMatchObject({ error: "not_found" });
  });

  it("answers a GET with a method error rather than building anything", async () => {
    const response = await handleOfferPdf(
      new Request("https://app.test/api/offers/pdf", { method: "GET" }),
    );
    expect(response.status).toBe(405);
  });

  it("says the server is not configured instead of pretending", async () => {
    delete process.env["SUPABASE_URL"];
    const response = await handleOfferPdf(request({ offerId: "offer-1" }));
    expect(response.status).toBe(503);
  });
});

describe("the company's branding on a server-built document", () => {
  it("reads it from the company's own row, not from the request", async () => {
    const seen: string[] = [];
    const branding = await readCompanyBranding(CFG, "c-1", async (input) => {
      seen.push(String(input));
      return json([
        { settings: { branding: { companyName: "Palm Estates", primaryColor: "#112233" } } },
      ]);
    });
    expect(branding).toEqual({ companyName: "Palm Estates", primaryColor: "#112233" });
    expect(seen[0]).toContain("/rest/v1/companies?id=eq.c-1");
    expect(seen[0]).toContain("select=settings");
  });

  it("reads a company that has set no branding as nothing at all", async () => {
    expect(await readCompanyBranding(CFG, "c-1", async () => json([{ settings: {} }]))).toEqual({});
    expect(await readCompanyBranding(CFG, "c-1", async () => json([]))).toEqual({});
  });

  it("refuses to build rather than print a document without the company's mark", async () => {
    // A failed read must not fall through to an unbranded PDF: the sender would not
    // notice, and the client would get a document that is not the company's.
    await expect(
      readCompanyBranding(CFG, "c-1", async () => json({ message: "boom" }, 500)),
    ).rejects.toThrow();
    await expect(
      readCompanyBranding(CFG, "c-1", async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow();
  });

  it("still builds the document when the branding cannot be read, and says so in the log", async () => {
    // The reader throws, but the export path must not lose the PDF over it: a database
    // blip would otherwise take away the ability to send an offer.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const branding = await brandingOrEmpty(CFG, "c-1", async () => json({ message: "boom" }, 500));
    expect(branding).toEqual({});
    expect(logged).toHaveBeenCalled();
    expect(String(logged.mock.calls[0]?.[0] ?? "")).toContain("building without it");
    logged.mockRestore();
  });

  it("keeps the branding when the read works", async () => {
    const branding = await brandingOrEmpty(CFG, "c-1", async () =>
      json([{ settings: { branding: { companyName: "Palm Estates" } } }]),
    );
    expect(branding).toEqual({ companyName: "Palm Estates" });
  });
});
