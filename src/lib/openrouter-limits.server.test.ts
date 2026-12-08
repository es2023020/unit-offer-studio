// @vitest-environment node
/**
 * How much of a document the extractor may send.
 *
 * The extractor used to read twelve pages of text and three page images, so a
 * brochure whose master plan sits around page 6 and whose floor plans come much
 * later was never actually read: the import renamed the project and derived
 * nothing. The ceiling is now a size ceiling rather than a fixed dozen pages, and
 * these tests pin both ends of it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleOpenRouterRequest } from "@/lib/openrouter.server";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function installFetch() {
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-1", email: "a@one.test" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/rest/v1/memberships")) {
        return new Response(JSON.stringify([{ company_id: "company-1", role: "admin" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  name: "BADYA",
                  developer_name: "Palm Hills",
                  location: "Badya, 6th of October City, West Cairo, Egypt",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return bodies;
}

function extractRequest(body: Record<string, unknown>) {
  return new Request("https://app.test/api/openrouter/complete", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer token-1",
      origin: "https://app.test",
      "x-requested-with": "UnitOfferStudio",
    },
    body: JSON.stringify({ task: "extract_project", ...body }),
  });
}

beforeEach(() => {
  process.env["OPENROUTER_API_KEY"] = "key";
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["OPENROUTER_API_KEY"];
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
});

describe("what the extractor is allowed to send", () => {
  it("sends more than the first three page images", async () => {
    const bodies = installFetch();

    const response = await handleOpenRouterRequest(
      extractRequest({ imageDataUrls: Array.from({ length: 5 }, () => PNG) }),
    );

    expect(response.status).toBe(200);
    const messages = bodies[0]?.["messages"] as Array<{ content: unknown }>;
    const parts = messages[1]?.content as Array<{ type: string }>;
    expect(parts.filter((part) => part.type === "image_url")).toHaveLength(5);
  });

  it("sends a long document instead of stopping at the first twelve pages", async () => {
    const bodies = installFetch();
    const longText = `${"[Page 34]\n"}${"Moon Heights floor plan. ".repeat(3000)}`;

    const response = await handleOpenRouterRequest(extractRequest({ documentText: longText }));

    expect(response.status).toBe(200);
    const messages = bodies[0]?.["messages"] as Array<{ content: string }>;
    expect(String(messages[1]?.content).length).toBeGreaterThan(48_000);
  });

  it("still refuses a request that would blow up the model call", async () => {
    installFetch();

    const response = await handleOpenRouterRequest(
      extractRequest({ imageDataUrls: Array.from({ length: 9 }, () => PNG) }),
    );

    expect(response.status).toBe(400);
  });
});
