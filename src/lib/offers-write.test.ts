// @vitest-environment node
/**
 * What the offer screen sends when a salesperson opens WhatsApp.
 *
 * Opening the composer is not a delivery: the person still presses Send in
 * WhatsApp, and may close the tab. So the request carries the draft and its
 * number, and never a status.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) },
  }),
}));

import { recordWhatsappDraftOnServer } from "@/lib/offers-write";

describe("recording a WhatsApp draft", () => {
  const sent: Array<{ url: string; method: string; body: string }> = [];

  beforeEach(() => {
    sent.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({
          url: String(input),
          method: String(init?.method),
          body: String(init?.body),
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the draft and its number, and no status at all", async () => {
    await recordWhatsappDraftOnServer("offer-1", "+201029324783");
    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0]!.body) as Record<string, unknown>;
    expect(body["id"]).toBe("offer-1");
    expect(body["draftShared"]).toEqual({ channel: "whatsapp", number: "+201029324783" });
    expect(body["fields"]).toBeUndefined();
    expect(body["status"]).toBeUndefined();
  });

  it("is what the offer screen calls, and the screen claims no send", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).toContain("recordWhatsappDraftOnServer(");
    expect(source).not.toContain("markOfferSentOnServer");
    expect(source).not.toContain("The offer is marked Sent");
  });
});
