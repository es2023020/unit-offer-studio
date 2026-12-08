// @vitest-environment node
/**
 * The offer download goes through the server.
 *
 * The browser built the PDF itself, image by image, and one image that failed to
 * load left the client with a blank page. These tests pin that the download now
 * asks the server, and that the page keeps no browser-side build of its own to
 * fall back to.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionExpiredError, fetchOfferPdfBlob } from "@/lib/offers-write";

vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({
      auth: { getSession: async () => ({ data: { session: { access_token: "token-1" } } }) },
    }),
  };
});

const page = readFileSync(
  path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
  "utf8",
);

describe("downloading the offer PDF", () => {
  it("asks the server for the file, in both places that offer a download", () => {
    expect(page.match(/downloadOfferPdfFromServer\(/g) ?? []).toHaveLength(2);
  });

  it("keeps no browser-side download build to fall back to", () => {
    // A fallback would mean the slow, image-dependent path is still reachable for
    // the file he hands to a client. The upload that rides on a send is a separate
    // path and still builds in the page; that one is named in the report, not hidden.
    expect(page).not.toContain("await downloadOfferPdf(");
  });
});

describe("the file a send uploads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is the server's bytes, with the server's filename", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": 'attachment; filename="Offer-D2A8-Ahmed.pdf"',
          },
        });
      }),
    );

    const { blob, filename } = await fetchOfferPdfBlob({
      offerId: "offer-1",
      snapshot: { unit: { code: "D2A8" } },
      preparedBy: "Sayed",
    });

    expect(calls[0]?.url).toBe("/api/offers/pdf");
    expect(calls[0]?.body).toMatchObject({ offerId: "offer-1", preparedBy: "Sayed" });
    expect(filename).toBe("Offer-D2A8-Ahmed.pdf");
    expect(blob.size).toBe(4);
  });

  it("is the same request the download makes, not a second build", async () => {
    const source = readFileSync(path.join(process.cwd(), "src/lib/offers-write.ts"), "utf8");
    // One route, one request builder: the download and the send cannot drift apart.
    expect(source.match(/fetch\("\/api\/offers\/pdf"/g) ?? []).toHaveLength(1);
    expect(source).toContain("const { blob, filename } = await fetchOfferPdfBlob(input);");
  });

  it("refuses to hand back a file when the session is gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: "session_expired", message: "Sign in again." }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(fetchOfferPdfBlob({ offerId: "offer-1" })).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
  });

  it("builds nothing in the page on a send either", () => {
    expect(page).not.toContain("buildOfferPdfFile(");
    expect(page).toContain("await fetchOfferPdfBlob(");
  });
});
