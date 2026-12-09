// @vitest-environment node
/**
 * What the screen says when the AI route refuses.
 *
 * Each refusal is a different situation with a different next step, so each one
 * has to read as itself. The single generic sentence is what made a refused import
 * look like a broken parser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeAiFailure, runOpenRouterTask } from "@/lib/openrouter-client";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("describeAiFailure", () => {
  it("asks a signed-out person to sign in", () => {
    const message = describeAiFailure(401, { code: "auth_required", error: "Sign in to use the AI features." });

    expect(message).toContain("Sign in again");
    expect(message).toContain("Nothing was saved");
  });

  it("treats an expired session the same way", () => {
    expect(describeAiFailure(401, { code: "session_expired" })).toContain("Sign in again");
  });

  it("keeps the server's wait when the allowance is used up", () => {
    const message = describeAiFailure(429, {
      code: "rate_limited",
      error: "You have used the AI 30 times in the last ten minutes. Try again in 4 minute(s).",
    });

    expect(message).toContain("Try again in 4 minute(s)");
  });

  it("says when the workspace has no AI configured", () => {
    expect(describeAiFailure(503, { code: "key_missing" })).toContain("not available on this workspace");
    expect(describeAiFailure(503, { code: "database_unconfigured" })).toContain("not available on this workspace");
  });

  it("names a file that is too large", () => {
    expect(describeAiFailure(413, { code: "file_too_large" })).toContain("8 MB");
  });

  it("names a model that is not offered", () => {
    expect(describeAiFailure(400, { code: "model_not_allowed" })).toContain("not offered on this workspace");
  });

  it("says the model's answer could not be read, and keeps the reason", () => {
    const message = describeAiFailure(422, {
      code: "plan_unreadable",
      error: "The AI's answer could not be read as a payment schedule (plan 1, name: Required). Nothing was saved.",
    });

    expect(message).toContain("could not be read as a payment schedule");
    expect(message).toContain("plan 1, name");
  });

  it("says a prose answer was prose", () => {
    expect(describeAiFailure(422, { code: "model_not_json" })).toContain("prose");
  });

  it("says the provider did not answer", () => {
    expect(describeAiFailure(502, { code: "upstream_failed" })).toContain("did not answer");
  });

  it("falls back to the server's own words for an unknown code", () => {
    expect(describeAiFailure(400, { code: "something_new", error: "Be more specific." })).toBe(
      "Be more specific.",
    );
  });

  it("still says something useful with no body at all", () => {
    expect(describeAiFailure(500, null)).toBe("The AI request failed (HTTP 500). Try again.");
  });
});

describe("runOpenRouterTask", () => {
  it("throws the named cause rather than a generic sentence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: "auth_required", error: "Sign in to use the AI features." }), {
            status: 401,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    await expect(
      runOpenRouterTask({ task: "extract_plan", documentText: "10% down, rest over 8 years" }),
    ).rejects.toThrow("Sign in again");
  });

  it("names a network failure as a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    await expect(
      runOpenRouterTask({ task: "extract_plan", documentText: "10% down, rest over 8 years" }),
    ).rejects.toThrow("Could not reach the app's AI route");
  });
});
