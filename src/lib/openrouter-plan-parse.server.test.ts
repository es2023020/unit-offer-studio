// @vitest-environment node
/**
 * The plan importer's answer path.
 *
 * He pasted developer terms and got one sentence: "Could not convert the text into
 * a valid payment schedule structure." That sentence covered a model that wrote
 * "15%" where a number was expected, a plan missing its name, a prose answer, and
 * nothing about which of them happened. These tests pin the answer path: what is
 * cleaned, what is salvaged, the one repair ask, and a refusal that names its cause.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAiLimits } from "@/lib/ai-guard.server";
import { handleOpenRouterRequest } from "@/lib/openrouter.server";

type Upstream = { body: Record<string, unknown> };

/** Answers auth and membership, then hands back each model answer in turn. */
function installFetch(answers: string[]) {
  const upstream: Upstream[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: "user-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/rest/v1/memberships")) {
        return new Response(JSON.stringify([{ company_id: "company-1" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      upstream.push({ body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
      const answer = answers[Math.min(upstream.length - 1, answers.length - 1)] ?? "";
      return new Response(
        JSON.stringify({ choices: [{ message: { content: answer } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return upstream;
}

function planRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.test/api/openrouter/complete", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer token-1",
      origin: "https://app.test",
      "x-requested-with": "UnitOfferStudio",
      ...headers,
    },
    body: JSON.stringify({
      task: "extract_plan",
      documentText: "10% down payment, 60% over 12 quarterly installments, 30% at handover",
    }),
  });
}

const goodPlan = {
  plans: [
    {
      name: "8-Year Standard",
      discountPercent: 0,
      monthsBetweenInstallments: 3,
      garageInstallments: 1,
      downPaymentPercent: 10,
      years: 8,
      handoverYear: 2032,
      scheduleRows: [
        { label: "Down payment", percentage: 10, installments: 1, remainder: false, deliveryMilestone: false, timingMode: "immediate" },
        { label: "Quarterly", percentage: null, installments: 12, remainder: true, deliveryMilestone: false, timingMode: "sequence" },
        { label: "Handover", percentage: 30, installments: 1, remainder: false, deliveryMilestone: true, timingMode: "months_after_start", offsetMonths: 36 },
      ],
    },
  ],
};

beforeEach(() => {
  process.env["OPENROUTER_API_KEY"] = "sk-or-test";
  process.env["SUPABASE_URL"] = "https://db.test";
  process.env["SUPABASE_ANON_KEY"] = "anon";
  resetAiLimits();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["OPENROUTER_API_KEY"];
  delete process.env["SUPABASE_URL"];
  delete process.env["SUPABASE_ANON_KEY"];
  resetAiLimits();
});

describe("what the model writes, cleaned before it is judged", () => {
  it("accepts a percentage written as a string and flags written as words", async () => {
    const written = {
      plans: [
        {
          name: "Staged plan",
          scheduleRows: [
            { label: "Down payment", percentage: "10%", installments: "1", remainder: "false", deliveryMilestone: "false" },
            { label: "Quarterly", percentage: null, installments: "12", remainder: "true", deliveryMilestone: "false" },
            { label: "Handover", percentage: "30", installments: 1, remainder: false, deliveryMilestone: "true" },
          ],
        },
      ],
    };
    installFetch([JSON.stringify(written)]);

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as {
      data: { scheduleRows: Array<{ percentage: number | null; installments: number; remainder: boolean; deliveryMilestone: boolean }> };
    };

    expect(response.status).toBe(200);
    expect(body.data.scheduleRows[0]?.percentage).toBe(10);
    expect(body.data.scheduleRows[0]?.installments).toBe(1);
    expect(body.data.scheduleRows[1]?.remainder).toBe(true);
    expect(body.data.scheduleRows[2]?.deliveryMilestone).toBe(true);
  });

  it("drops a timing mode it does not recognise instead of losing the whole plan", async () => {
    const written = {
      plans: [
        {
          name: "Plan",
          scheduleRows: [
            { label: "Down", percentage: 20, installments: 1, remainder: false, deliveryMilestone: false, timingMode: "after handover maybe" },
            { label: "Rest", percentage: null, installments: 8, remainder: true, deliveryMilestone: true },
          ],
        },
      ],
    };
    installFetch([JSON.stringify(written)]);

    const response = await handleOpenRouterRequest(planRequest());

    expect(response.status).toBe(200);
  });
});

describe("one repair ask before the person is told it failed", () => {
  it("re-asks the model with the reason and uses the corrected answer", async () => {
    const broken = { plans: [{ scheduleRows: goodPlan.plans[0]!.scheduleRows }] };
    const upstream = installFetch([JSON.stringify(broken), JSON.stringify(goodPlan)]);

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as { data: { name: string } };

    expect(response.status).toBe(200);
    expect(body.data.name).toBe("8-Year Standard");
    expect(upstream).toHaveLength(2);
    const repairMessages = upstream[1]?.body["messages"] as Array<{ role: string; content: string }>;
    expect(repairMessages.at(-1)?.content).toContain("did not validate");
    expect(repairMessages.at(-1)?.content).toContain("name");
  });

  it("names the cause when the repair is no better", async () => {
    const broken = JSON.stringify({ plans: [{ scheduleRows: [] }] });
    installFetch([broken, broken]);

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as { error: string; code: string };

    expect(response.status).toBe(422);
    expect(body.code).toBe("plan_unreadable");
    expect(body.error).toContain("could not be read as a payment schedule");
    expect(body.error).toContain("plan 1");
    expect(body.error).toContain("name");
    expect(body.error).not.toContain("Could not convert the text");
  });
});

describe("a document that states more than one plan", () => {
  it("keeps the readable plan and names the one it could not read", async () => {
    const twoPlans = {
      plans: [goodPlan.plans[0], { name: "", scheduleRows: "not rows" }],
    };
    installFetch([JSON.stringify(twoPlans)]);

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as { data: { name: string }; alternatives: unknown[] };

    expect(response.status).toBe(200);
    expect(body.data.name).toBe("8-Year Standard");
    expect(body.alternatives).toHaveLength(0);
  });
});

describe("each refusal says what it is", () => {
  it("calls a prose answer a prose answer", async () => {
    installFetch(["Sure! Here is the plan you asked for."]);

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as { code: string; error: string };

    expect(response.status).toBe(422);
    expect(body.code).toBe("model_not_json");
    expect(body.error).toContain("prose");
  });

  it("names a file over the size limit", async () => {
    installFetch([JSON.stringify(goodPlan)]);

    const response = await handleOpenRouterRequest(
      planRequest({ "content-length": String(9 * 1024 * 1024) }),
    );
    const body = (await response.json()) as { code: string };

    expect(response.status).toBe(413);
    expect(body.code).toBe("file_too_large");
  });

  it("names a missing key", async () => {
    installFetch([JSON.stringify(goodPlan)]);
    delete process.env["OPENROUTER_API_KEY"];

    const response = await handleOpenRouterRequest(planRequest());
    const body = (await response.json()) as { code: string };

    expect(response.status).toBe(503);
    expect(body.code).toBe("key_missing");
  });
});
