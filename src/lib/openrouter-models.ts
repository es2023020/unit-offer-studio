import type { PaymentScheduleRow } from "@/lib/offer-engine";

export type OpenRouterTask =
  | "extract_project"
  | "extract_units"
  | "extract_plan"
  | "draft_offer_note"
  | "draft_client_message";

export type OpenRouterModelOption = {
  id: string;
  label: string;
  provider: string;
  supportsVision: boolean;
};

export const OPENROUTER_MODELS: OpenRouterModelOption[] = [
  {
    id: "openai/gpt-4o-mini",
    label: "GPT-4o Mini (Fast · Vision & JSON)",
    provider: "OpenAI",
    supportsVision: true,
  },
  {
    id: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash (Multimodal · Long Docs)",
    provider: "Google",
    supportsVision: true,
  },
  {
    id: "anthropic/claude-3.5-sonnet",
    label: "Claude 3.5 Sonnet (High Precision)",
    provider: "Anthropic",
    supportsVision: true,
  },
  {
    id: "openai/gpt-4o",
    label: "GPT-4o (Complex Tables & Floor Plans)",
    provider: "OpenAI",
    supportsVision: true,
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    label: "Llama 3.3 70B Instruct (Text Only)",
    provider: "Meta",
    supportsVision: false,
  },
];

export const OPENROUTER_LANGUAGES = [
  "English",
  "Arabic",
  "French",
  "Spanish",
  "German",
  "Italian",
  "Portuguese",
] as const;

export type OpenRouterStatusResponse = {
  configured: boolean;
  defaultModel: string;
  models: OpenRouterModelOption[];
};

export type AiExtractedBuildingType = {
  name: string;
  area: number;
  bedrooms: number;
  floor?: string;
};

export type AiExtractedProject = {
  name?: string;
  developer_name?: string;
  location?: string;
  currency?: string;
  developer_email?: string;
  developer_phone?: string;
  disclaimer?: string;
  buildings?: string[];
  buildingTypes?: AiExtractedBuildingType[];
};

export type AiExtractedUnitRow = {
  code: string;
  building: string;
  building_type?: string;
  floor?: string;
  unit_number?: string;
  area: number;
  bedrooms?: number;
  finishing?: string;
  delivery_period?: string;
  status?: "available" | "reserved" | "sold";
  list_price: number;
  garage_price?: number;
  price_valid_until?: string;
  maintenance_percent?: number;
  maintenance_base?: "list_plus_garage" | "list_price" | "plan_price";
};

export type AiExtractedPlan = {
  name: string;
  discountPercent: number;
  monthsBetweenInstallments: number;
  garageInstallments: number;
  startDate?: string;
  validityEnd?: string;
  /** The terms as the document states them, when it states them plainly. */
  downPaymentPercent?: number;
  years?: number;
  handoverYear?: number;
  /** Any other term the document states, in its own words. */
  extraTerm?: string;
  scheduleRows: PaymentScheduleRow[];
};

export type OpenRouterCompleteRequest = {
  task: OpenRouterTask;
  model?: string;
  documentText?: string;
  imageDataUrls?: string[];
  language?: string;
  context?: Record<string, unknown>;
};

export type OpenRouterCompleteResponse =
  | { task: "extract_project"; model: string; data: AiExtractedProject }
  | { task: "extract_units"; model: string; data: AiExtractedUnitRow[] }
  | {
      task: "extract_plan";
      model: string;
      /** The document's first plan: the one that fills the form. */
      data: AiExtractedPlan;
      /** Any further alternatives the document states, in its own order. */
      alternatives?: AiExtractedPlan[];
    }
  | { task: "draft_offer_note"; model: string; text: string }
  | { task: "draft_client_message"; model: string; text: string };
