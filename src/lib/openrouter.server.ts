import { z } from "zod";

import {
  checkAiLimits,
  modelRejection,
  resolveAiCaller,
  type AiRejection,
} from "@/lib/ai-guard.server";
import {
  OPENROUTER_MODELS,
  type AiExtractedPlan,
  type AiExtractedProject,
  type AiExtractedUnitRow,
  type OpenRouterCompleteResponse,
  type OpenRouterStatusResponse,
  type OpenRouterTask,
} from "@/lib/openrouter-models";

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MODEL_SLUG_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+$/;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

const requestSchema = z.object({
  task: z.enum([
    "extract_project",
    "extract_units",
    "extract_plan",
    "draft_offer_note",
    "draft_client_message",
  ]),
  model: z.string().trim().regex(MODEL_SLUG_RE, "Invalid OpenRouter model identifier.").optional(),
  documentText: z.string().max(200_000).optional(),
  imageDataUrls: z
    .array(z.string().regex(SAFE_IMAGE_DATA_URL_RE, "Only PNG, JPEG, or WebP images are supported."))
    .max(8)
    .optional(),
  language: z.string().trim().max(40).optional(),
  context: z.record(z.unknown()).optional(),
});

const extractedProjectSchema = z.object({
  name: z.string().trim().optional(),
  developer_name: z.string().trim().optional(),
  location: z.string().trim().optional(),
  currency: z.string().trim().max(8).optional(),
  developer_email: z.string().trim().optional(),
  developer_phone: z.string().trim().optional(),
  disclaimer: z.string().trim().optional(),
  buildings: z.array(z.string().trim()).max(50).optional(),
  buildingTypes: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        area: z.coerce.number().nonnegative().default(0),
        bedrooms: z.coerce.number().int().nonnegative().default(0),
        floor: z.string().trim().optional(),
      }),
    )
    .max(50)
    .optional(),
});

const extractedUnitSchema = z.object({
  code: z.string().trim().min(1),
  building: z.string().trim().min(1),
  building_type: z.string().trim().optional(),
  floor: z.string().trim().optional(),
  unit_number: z.string().trim().optional(),
  area: z.coerce.number().positive(),
  bedrooms: z.coerce.number().int().nonnegative().optional(),
  finishing: z.string().trim().optional(),
  delivery_period: z.string().trim().optional(),
  status: z.enum(["available", "reserved", "sold"]).optional(),
  list_price: z.coerce.number().positive(),
  garage_price: z.coerce.number().nonnegative().optional(),
  price_valid_until: z.string().trim().optional(),
  maintenance_percent: z.coerce.number().nonnegative().optional(),
  maintenance_base: z.enum(["list_plus_garage", "list_price", "plan_price"]).optional(),
});

const extractedScheduleRowSchema = z.object({
  label: z.string().trim().min(1),
  percentage: z.number().min(0).max(100).nullable(),
  installments: z.coerce.number().int().min(1).max(240),
  remainder: z.boolean(),
  deliveryMilestone: z.boolean(),
  timingMode: z.enum(["sequence", "immediate", "months_after_start", "custom_date"]).optional(),
  offsetMonths: z.coerce.number().int().min(0).max(240).optional(),
  customDate: z.string().trim().optional(),
});

const singlePlanSchema = z.object({
  name: z.string().trim().min(1),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
  monthsBetweenInstallments: z.coerce.number().int().min(1).max(60).default(3),
  garageInstallments: z.coerce.number().int().min(1).max(120).default(1),
  startDate: z.string().trim().optional(),
  validityEnd: z.string().trim().optional(),
  // The terms as the document states them. They let the form fill the same inputs
  // the sales desk types into, instead of only handing back a finished schedule.
  downPaymentPercent: z.coerce.number().min(0).max(100).optional(),
  years: z.coerce.number().positive().max(60).optional(),
  handoverYear: z.coerce.number().int().min(2000).max(2200).optional(),
  extraTerm: z.string().trim().max(600).optional(),
  scheduleRows: z.array(extractedScheduleRowSchema).min(1).max(24),
});

/**
 * One document can state more than one plan - "20% down over three years, or 30%
 * over four" - and each is its own plan, never a merge of the two. The first is the
 * one that fills the form; the rest are offered as alternatives.
 */
const extractedPlanSchema = z.object({
  plans: z.array(singlePlanSchema).min(1).max(3),
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function getDefaultModel(): string {
  const configured = process.env["OPENROUTER_DEFAULT_MODEL"]?.trim();
  if (configured && MODEL_SLUG_RE.test(configured)) {
    return configured;
  }
  return OPENROUTER_MODELS[0]!.id;
}

function verifySameOriginOrHeader(request: Request): boolean {
  if (request.headers.get("x-requested-with") === "UnitOfferStudio") {
    return true;
  }
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstObj = trimmed.indexOf("{");
  const firstArr = trimmed.indexOf("[");
  if (firstObj >= 0 && (firstArr < 0 || firstObj < firstArr)) {
    const lastObj = trimmed.lastIndexOf("}");
    if (lastObj > firstObj) return trimmed.slice(firstObj, lastObj + 1);
  }
  if (firstArr >= 0) {
    const lastArr = trimmed.lastIndexOf("]");
    if (lastArr > firstArr) return trimmed.slice(firstArr, lastArr + 1);
  }
  return trimmed;
}

function systemPromptFor(task: OpenRouterTask, language: string): string {
  switch (task) {
    case "extract_project":
      return [
        "You extract structured real-estate project details from developer brochures and fact sheets.",
        "Return ONLY valid JSON (no markdown, no explanation) matching this shape:",
        '{"name":"","developer_name":"","location":"","currency":"USD","developer_email":"","developer_phone":"","disclaimer":"","buildings":["A","B"],"buildingTypes":[{"name":"2-Bedroom Suite","area":96,"bedrooms":2,"floor":"Typical"}]}',
        "Omit fields you cannot determine with confidence. Use 3-letter ISO currency codes (e.g. USD, EUR, EGP, AED, SAR).",
        "Copy the location exactly as the source writes it. Never shorten it and never drop the development name out of it: if the source says Badya, 6th of October City, West Cairo, Egypt, return all of it.",
        "Repair obvious character-encoding damage in a name or a place, for example a stray mojibake character at the end of a word, and return the clean word the source means.",
      ].join("\n");
    case "extract_units":
      return [
        "You extract residential or commercial unit inventory tables from developer availability sheets, PDFs, screenshots, or pasted text.",
        "Return ONLY a JSON object with a `units` array (no markdown, no commentary):",
        '{"units":[{"code":"A-101","building":"A","building_type":"","floor":"1","unit_number":"01","area":95,"bedrooms":2,"finishing":"Turnkey","delivery_period":"Q4 2027","status":"available","list_price":250000,"garage_price":15000,"price_valid_until":"2026-12-31","maintenance_percent":5,"maintenance_base":"list_plus_garage"}]}',
        "Every unit MUST have code, building, positive numeric area, and positive numeric list_price. Normalize status to available, reserved, or sold. Do not invent rows.",
      ].join("\n");
    case "extract_plan":
      return [
        "You convert real-estate payment terms into exact installment rules.",
        "Return ONLY valid JSON (no markdown, no explanation):",
        '{"plans":[{"name":"8-Year Standard Plan","discountPercent":0,"monthsBetweenInstallments":3,"garageInstallments":1,"downPaymentPercent":15,"years":8,"handoverYear":2032,"extraTerm":"","scheduleRows":[{"label":"Down payment","percentage":15,"installments":1,"remainder":false,"deliveryMilestone":false,"timingMode":"immediate"},{"label":"Quarterly installment","percentage":null,"installments":12,"remainder":true,"deliveryMilestone":false,"timingMode":"sequence"},{"label":"Handover milestone","percentage":25,"installments":1,"remainder":false,"deliveryMilestone":true,"timingMode":"months_after_start","offsetMonths":36}]}]}',
        "When the document offers more than one alternative - 20% down over three years, or 30% over four - return each as its own entry in the plans array, in the order the document gives them. Never merge two alternatives into one plan, never average them, and never invent a third one.",
        "Rules: (1) Exact percentages plus exactly one remainder row (or fixed percentages summing to 100%). (2) Exactly one row MUST have deliveryMilestone: true with installments: 1. (3) timingMode must be one of sequence, immediate, months_after_start, custom_date.",
        "Also state the terms the document itself gives, and omit any you cannot read with confidence: downPaymentPercent (the down payment as a share of the price), years (how many years the instalments run), handoverYear (the calendar year of handover, never a percentage), and extraTerm (any other condition the document states, copied in its own words, such as a maintenance reserve or a delivery instalment).",
        "Never compute a figure the document does not state, and never turn a handover percentage into a year or a year into a percentage.",
      ].join("\n");
    case "draft_offer_note":
      return [
        `You are a senior real-estate sales advisor writing an executive proposal cover note in ${language}.`,
        "Use ONLY the exact unit, project, and payment figures provided in the JSON context. Do not invent discounts, amenities, or dates not present in the context.",
        "Sign off with the advisor's real name and contact details from agentName and agentContact in the JSON context. Never leave a placeholder such as [Your Name], and never invent a different name.",
        "Write every area with the square-metre symbol, for example 84 m², never 'sqm' or 'square meters'.",
        "Keep it crisp, warm, and professional (2 short paragraphs, under 120 words, plain text with no markdown formatting).",
      ].join("\n");
    case "draft_client_message":
      return [
        `You are a senior real-estate sales advisor writing a client-ready WhatsApp / Email follow-up summary in ${language}.`,
        "Cite ONLY the exact frozen figures, unit code, validity date, and payment plan summary provided in the JSON context.",
        "Keep it scannable, polite, and under 160 words. Plain text only.",
      ].join("\n");
  }
}

/**
 * Who is allowed to spend the workspace's OpenRouter credits, and how often.
 *
 * When the Supabase project is configured, every AI request must carry the
 * signed-in user's access token: the token is checked against Supabase and the
 * request is metered per user. Before Supabase is configured the app runs
 * local-only, so the same-origin check above plus a per-address limit is the
 * most that can be enforced.
 *
 * The counter lives in memory, so it is per server instance rather than global.
 * It stops a runaway client or a script hammering one instance; it is not a
 * billing system.
 */
function supabaseServerConfig(): { url: string; anonKey: string } {
  const url = (process.env["SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (
    process.env["SUPABASE_ANON_KEY"] ??
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    ""
  ).trim();
  return { url, anonKey };
}

function rejectionResponse(rejection: AiRejection): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  if (rejection.retryAfterSeconds) headers["retry-after"] = String(rejection.retryAfterSeconds);
  return new Response(JSON.stringify({ error: rejection.message, code: rejection.code }), {
    status: rejection.status,
    headers,
  });
}

/**
 * A failure the browser can name.
 *
 * Every refusal carries a code, because the screen has to say what happened: not
 * signed in, out of allowance, file too big, the model's answer unreadable, or
 * terms that are not a payment plan at all. One generic sentence for all of them
 * leaves the person guessing at their own document.
 */
function fail(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message, code }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[%\s]/g, "").replace(/,/g, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toBooleanFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return /^(true|yes|1)$/i.test(value.trim());
  return false;
}

/**
 * A model writes "15%" or "true" as readily as 15 or true, and it drops a flag it
 * considers obvious. Cleaning those into the stored shape is not guessing: the
 * meaning is the one the answer already carries. Only the fields that exist are
 * cleaned, so a genuinely wrong answer still fails and still gets named.
 */
function normalizeScheduleRow(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const row = raw as Record<string, unknown>;
  const remainder = toBooleanFlag(row["remainder"]);
  const deliveryMilestone = toBooleanFlag(row["deliveryMilestone"] ?? row["delivery_milestone"]);
  const percentage = remainder ? null : toNumberOrNull(row["percentage"]);
  const timingRaw =
    typeof row["timingMode"] === "string" ? String(row["timingMode"]).trim().toLowerCase() : "";
  const timingMode = ["sequence", "immediate", "months_after_start", "custom_date"].includes(timingRaw)
    ? timingRaw
    : undefined;
  const offsetMonths = toNumberOrNull(row["offsetMonths"]);
  const installments = toNumberOrNull(row["installments"]) ?? 1;
  const label = typeof row["label"] === "string" ? row["label"].trim() : String(row["label"] ?? "").trim();
  const customDate = typeof row["customDate"] === "string" ? row["customDate"].trim() : "";
  return {
    label,
    percentage,
    installments: Math.max(1, Math.round(installments)),
    remainder,
    deliveryMilestone,
    ...(timingMode ? { timingMode } : {}),
    ...(offsetMonths !== null ? { offsetMonths: Math.max(0, Math.round(offsetMonths)) } : {}),
    ...(customDate ? { customDate } : {}),
  };
}

function normalizePlanCandidate(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const plan = raw as Record<string, unknown>;
  const rowsRaw = plan["scheduleRows"] ?? plan["schedule_rows"];
  const num = (key: string, alternate?: string) =>
    toNumberOrNull(plan[key] ?? (alternate ? plan[alternate] : undefined));
  const text = (key: string) =>
    typeof plan[key] === "string" && String(plan[key]).trim() ? String(plan[key]).trim() : undefined;
  const discount = num("discountPercent", "discount_percent");
  const months = num("monthsBetweenInstallments", "months_between_installments");
  const garage = num("garageInstallments", "garage_installments");
  const down = num("downPaymentPercent", "down_payment_percent");
  const years = num("years");
  const handover = num("handoverYear", "handover_year");
  return {
    ...(text("name") ? { name: text("name") } : {}),
    ...(discount !== null ? { discountPercent: discount } : {}),
    ...(months !== null ? { monthsBetweenInstallments: months } : {}),
    ...(garage !== null ? { garageInstallments: garage } : {}),
    ...(text("startDate") ? { startDate: text("startDate") } : {}),
    ...(text("validityEnd") ? { validityEnd: text("validityEnd") } : {}),
    ...(down !== null ? { downPaymentPercent: down } : {}),
    ...(years !== null ? { years } : {}),
    ...(handover !== null ? { handoverYear: handover } : {}),
    ...(text("extraTerm") ? { extraTerm: text("extraTerm") } : {}),
    scheduleRows: Array.isArray(rowsRaw) ? rowsRaw.map(normalizeScheduleRow) : rowsRaw,
  };
}

/**
 * Each plan is judged on its own. A document that states three alternatives and
 * has one unreadable row in the third should still give him the first two, with
 * the third named as the one that could not be read.
 */
function parseStatedPlans(raw: unknown): {
  plans: z.infer<typeof singlePlanSchema>[];
  problems: string[];
} {
  const candidates: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { plans?: unknown }).plans)
      ? ((raw as { plans: unknown[] }).plans as unknown[])
      : [raw];
  const plans: z.infer<typeof singlePlanSchema>[] = [];
  const problems: string[] = [];
  candidates.forEach((candidate, index) => {
    const checked = singlePlanSchema.safeParse(normalizePlanCandidate(candidate));
    if (checked.success) {
      plans.push(checked.data);
      return;
    }
    const issue = checked.error.issues[0];
    const where = issue && issue.path.length ? issue.path.join(".") : "the plan";
    problems.push(`plan ${index + 1}, ${where}: ${issue?.message ?? "did not validate"}`);
  });
  return { plans: plans.slice(0, 3), problems };
}

/** One more ask, quoting what was wrong, before the person is told it failed. */
async function repairPlanAnswer(input: {
  apiKey: string;
  referer: string;
  model: string;
  messages: unknown;
  previous: string;
  problems: string[];
}): Promise<string> {
  const messages = Array.isArray(input.messages) ? input.messages : [];
  try {
    const res = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": input.referer,
        "X-Title": "Unit Offer Studio",
      },
      body: JSON.stringify({
        model: input.model,
        temperature: 0,
        messages: [
          ...messages,
          { role: "assistant", content: input.previous },
          {
            role: "user",
            content: `That answer did not validate: ${input.problems.join("; ")}. Return only the corrected JSON, same shape, no prose.`,
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return json.choices?.[0]?.message?.content?.trim() ?? "";
  } catch {
    return "";
  }
}

export async function handleOpenRouterRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const apiKey = process.env["OPENROUTER_API_KEY"]?.trim() ?? "";

  if (request.method === "GET" && url.pathname === "/api/openrouter/status") {
    // The status route tells the caller which models exist, so it is for signed-in
    // callers too once the workspace database is configured. Before that the app runs
    // local-only and there is no session to check.
    const statusConfig = supabaseServerConfig();
    if (statusConfig.url && statusConfig.anonKey) {
      const who = await resolveAiCaller({
        request,
        url: statusConfig.url,
        anonKey: statusConfig.anonKey,
      });
      if ("status" in who) return rejectionResponse(who);
    }
    const payload: OpenRouterStatusResponse = {
      configured: Boolean(apiKey),
      defaultModel: getDefaultModel(),
      models: OPENROUTER_MODELS,
    };
    return jsonResponse(payload);
  }

  if (request.method !== "POST" || url.pathname !== "/api/openrouter/complete") {
    return fail("not_found", "Not found.", 404);
  }

  if (!verifySameOriginOrHeader(request)) {
    return fail("forbidden_origin", "Forbidden cross-origin request.", 403);
  }

  // Who is asking, from their session: the company comes from their membership row,
  // never from the request body, and there is no fallback to an IP address.
  const serverConfig = supabaseServerConfig();
  const caller = await resolveAiCaller({
    request,
    url: serverConfig.url,
    anonKey: serverConfig.anonKey,
  });
  if ("status" in caller) return rejectionResponse(caller);

  if (!apiKey) {
    return fail(
      "key_missing",
      "The AI key is not configured on the server. Add it to your environment secrets and restart.",
      503,
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_REQUEST_BYTES) {
    return fail("file_too_large", "Uploaded payload exceeds the 8 MB AI limit.", 413);
  }

  let rawBodyText: string;
  try {
    rawBodyText = await request.text();
  } catch {
    return fail("invalid_input", "Could not read request body.", 400);
  }
  if (Buffer.byteLength(rawBodyText, "utf8") > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "Uploaded payload exceeds the 8 MB AI limit." }, 413);
  }

  let parsedInput: z.infer<typeof requestSchema>;
  try {
    const json = JSON.parse(rawBodyText) as unknown;
    const checked = requestSchema.safeParse(json);
    if (!checked.success) {
      return fail(
        "invalid_input",
        checked.error.issues[0]?.message ?? "Invalid AI request payload.",
        400,
      );
    }
    parsedInput = checked.data;
  } catch {
    return fail("invalid_input", "Request body must be valid JSON.", 400);
  }

  const model = parsedInput.model || getDefaultModel();
  // Checked before anything leaves the server: an unknown model name never reaches
  // the provider, and never spends a call against the company's allowance.
  const modelProblem = modelRejection(model);
  if (modelProblem) return rejectionResponse(modelProblem);

  // Counted here, not before the body is read: a request the allow-list rejects
  // never spends a call against the person's or the company's allowance.
  const limited = checkAiLimits(caller);
  if (limited) return rejectionResponse(limited);
  const language = parsedInput.language || "English";
  const userContentParts: Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  > = [];

  const textSections: string[] = [];
  if (parsedInput.documentText?.trim()) {
    textSections.push(`DOCUMENT TEXT:\n${parsedInput.documentText.trim()}`);
  }
  if (parsedInput.context && Object.keys(parsedInput.context).length > 0) {
    textSections.push(`WORKSPACE CONTEXT JSON:\n${JSON.stringify(parsedInput.context, null, 2)}`);
  }
  if (!textSections.length && !parsedInput.imageDataUrls?.length) {
    return fail(
      "invalid_input",
      "Provide document text, an uploaded page/image, or offer context for AI processing.",
      400,
    );
  }
  userContentParts.push({
    type: "text",
    text: textSections.join("\n\n") || "Analyze the attached document image(s).",
  });

  if (parsedInput.imageDataUrls?.length) {
    for (const imgUrl of parsedInput.imageDataUrls) {
      userContentParts.push({
        type: "image_url",
        image_url: { url: imgUrl },
      });
    }
  }

  const referer = request.headers.get("origin") ?? "https://unit-offer-studio.local";
  const upstreamBody: Record<string, unknown> = {
    model,
    temperature: parsedInput.task.startsWith("draft_") ? 0.45 : 0.1,
    messages: [
      { role: "system", content: systemPromptFor(parsedInput.task, language) },
      {
        role: "user",
        content:
          userContentParts.length === 1 && userContentParts[0]?.type === "text"
            ? userContentParts[0].text
            : userContentParts,
      },
    ],
  };

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": referer,
        "X-Title": "Unit Offer Studio",
      },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (cause) {
    const message =
      cause instanceof Error && cause.name === "TimeoutError"
        ? "OpenRouter request timed out. Try a faster model or smaller file."
        : "Could not reach OpenRouter API.";
    return fail("upstream_unreachable", message, 502);
  }

  if (!upstreamRes.ok) {
    let errDetail = `OpenRouter returned HTTP ${upstreamRes.status}.`;
    try {
      const errJson = (await upstreamRes.json()) as { error?: { message?: string } };
      if (typeof errJson.error?.message === "string" && errJson.error.message.trim()) {
        errDetail = errJson.error.message.trim();
      }
    } catch {
      // ignore non-json upstream errors
    }
    return fail("upstream_failed", errDetail, upstreamRes.status >= 500 ? 502 : upstreamRes.status);
  }

  let assistantText = "";
  try {
    const completion = (await upstreamRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    assistantText = completion.choices?.[0]?.message?.content?.trim() ?? "";
  } catch {
    return fail("upstream_failed", "Invalid response received from OpenRouter.", 502);
  }

  if (!assistantText) {
    return fail("upstream_failed", "OpenRouter returned an empty completion.", 502);
  }

  if (parsedInput.task === "draft_offer_note" || parsedInput.task === "draft_client_message") {
    const result: OpenRouterCompleteResponse = {
      task: parsedInput.task,
      model,
      text: assistantText,
    };
    return jsonResponse(result);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(assistantText)) as unknown;
  } catch {
    return fail(
      "model_not_json",
      "The selected model answered with prose instead of JSON. Try again, or switch model.",
      422,
    );
  }

  if (parsedInput.task === "extract_project") {
    const checked = extractedProjectSchema.safeParse(parsedJson);
    if (!checked.success) {
      return fail("project_unreadable", "Could not validate extracted project details.", 422);
    }
    const cleanData: AiExtractedProject = {
      ...(checked.data.name ? { name: checked.data.name } : {}),
      ...(checked.data.developer_name ? { developer_name: checked.data.developer_name } : {}),
      ...(checked.data.location ? { location: checked.data.location } : {}),
      ...(checked.data.currency ? { currency: checked.data.currency.toUpperCase() } : {}),
      ...(checked.data.developer_email ? { developer_email: checked.data.developer_email } : {}),
      ...(checked.data.developer_phone ? { developer_phone: checked.data.developer_phone } : {}),
      ...(checked.data.disclaimer ? { disclaimer: checked.data.disclaimer } : {}),
      ...(checked.data.buildings ? { buildings: checked.data.buildings } : {}),
      ...(checked.data.buildingTypes
        ? {
            buildingTypes: checked.data.buildingTypes.map((bt) => ({
              name: bt.name,
              area: bt.area,
              bedrooms: bt.bedrooms,
              ...(bt.floor ? { floor: bt.floor } : {}),
            })),
          }
        : {}),
    };
    return jsonResponse({ task: "extract_project", model, data: cleanData });
  }

  if (parsedInput.task === "extract_units") {
    const rawArray = Array.isArray(parsedJson)
      ? parsedJson
      : typeof parsedJson === "object" &&
          parsedJson !== null &&
          "units" in parsedJson &&
          Array.isArray((parsedJson as { units: unknown }).units)
        ? (parsedJson as { units: unknown[] }).units
        : [];

    const validUnits: AiExtractedUnitRow[] = [];
    for (const item of rawArray) {
      const checked = extractedUnitSchema.safeParse(item);
      if (checked.success) {
        const u = checked.data;
        validUnits.push({
          code: u.code,
          building: u.building,
          ...(u.building_type ? { building_type: u.building_type } : {}),
          ...(u.floor ? { floor: u.floor } : {}),
          ...(u.unit_number ? { unit_number: u.unit_number } : {}),
          area: u.area,
          ...(typeof u.bedrooms === "number" ? { bedrooms: u.bedrooms } : {}),
          ...(u.finishing ? { finishing: u.finishing } : {}),
          ...(u.delivery_period ? { delivery_period: u.delivery_period } : {}),
          ...(u.status ? { status: u.status } : {}),
          list_price: u.list_price,
          ...(typeof u.garage_price === "number" ? { garage_price: u.garage_price } : {}),
          ...(u.price_valid_until ? { price_valid_until: u.price_valid_until } : {}),
          ...(typeof u.maintenance_percent === "number"
            ? { maintenance_percent: u.maintenance_percent }
            : {}),
          ...(u.maintenance_base ? { maintenance_base: u.maintenance_base } : {}),
        });
      }
    }
    if (!validUnits.length) {
      return fail("units_unreadable", "No valid unit rows were found in the uploaded content.", 422);
    }
    return jsonResponse({ task: "extract_units", model, data: validUnits });
  }

  const firstPass = parseStatedPlans(parsedJson);
  let stated = firstPass.plans;
  let problems = firstPass.problems;
  if (!stated.length) {
    const repaired = await repairPlanAnswer({
      apiKey,
      referer,
      model,
      messages: upstreamBody["messages"],
      previous: assistantText,
      problems,
    });
    if (repaired) {
      try {
        const retryPass = parseStatedPlans(JSON.parse(stripJsonFences(repaired)));
        stated = retryPass.plans;
        if (stated.length) problems = [];
        else problems = retryPass.problems;
      } catch {
        problems = [...problems, "the corrected answer was not JSON"];
      }
    }
    if (!stated.length) {
      return fail(
        "plan_unreadable",
        `The AI's answer could not be read as a payment schedule (${problems[0] ?? "no reason given"}). Nothing was saved. Try again, or switch model.`,
        422,
      );
    }
  }
  const cleanPlans: AiExtractedPlan[] = stated.map((p) => ({
    name: p.name,
    discountPercent: p.discountPercent,
    monthsBetweenInstallments: p.monthsBetweenInstallments,
    garageInstallments: p.garageInstallments,
    ...(p.startDate ? { startDate: p.startDate } : {}),
    ...(p.validityEnd ? { validityEnd: p.validityEnd } : {}),
    ...(typeof p.downPaymentPercent === "number"
      ? { downPaymentPercent: p.downPaymentPercent }
      : {}),
    ...(typeof p.years === "number" ? { years: p.years } : {}),
    ...(typeof p.handoverYear === "number" ? { handoverYear: p.handoverYear } : {}),
    ...(p.extraTerm ? { extraTerm: p.extraTerm } : {}),
    scheduleRows: p.scheduleRows.map((row) => ({
      label: row.label,
      percentage: row.remainder ? null : (row.percentage ?? 0),
      installments: row.deliveryMilestone ? 1 : row.installments,
      remainder: row.remainder,
      deliveryMilestone: row.deliveryMilestone,
      ...(row.timingMode ? { timingMode: row.timingMode } : {}),
      ...(typeof row.offsetMonths === "number" ? { offsetMonths: row.offsetMonths } : {}),
      ...(row.customDate ? { customDate: row.customDate } : {}),
    })),
  }));
  return jsonResponse({
    task: "extract_plan",
    model,
    data: cleanPlans[0]!,
    alternatives: cleanPlans.slice(1),
  });
}
