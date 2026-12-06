/**
 * The 23-page proposal sequence.
 *
 * Every client offer is assembled in this fixed order. Pages 1-17, 22 and 23
 * are static marketing spreads that come from the project's imported brochure
 * pages. Pages 18-21 are generated per offer: the unit on the master plan,
 * the floor plan with its spec table, and the two payment-plan schedules
 * (A = longer term, B = shorter term).
 */

export const GENERATED_SLOTS = {
  unitMasterPlan: 18,
  floorPlan: 19,
  paymentPlanA: 20,
  paymentPlanB: 21,
} as const;

export type StaticSlotKey =
  | "cover"
  | "tagline"
  | "overview"
  | "location"
  | "facilities"
  | "access"
  | "hotel_retail"
  | "business_dining"
  | "entertainment"
  | "clubhouse"
  | "pools_gym"
  | "lounges_coworking"
  | "restaurants_cafes"
  | "apartments_render"
  | "building_render"
  | "interior_intro"
  | "interior_features"
  | "branded_apartments"
  | "about_developer";

export type ProposalSlot = {
  slot: number;
  key: StaticSlotKey | "unit_master_plan" | "floor_plan" | "payment_plan_a" | "payment_plan_b";
  title: string;
  description: string;
  kind: "brochure" | "generated";
};

export const PROPOSAL_SLOTS: ProposalSlot[] = [
  {
    slot: 1,
    key: "cover",
    title: "Cover",
    description: "Developer logo with hotline and website (left), project logo (right)",
    kind: "brochure",
  },
  {
    slot: 2,
    key: "tagline",
    title: "Tagline",
    description: "The project's tagline on a solid color background",
    kind: "brochure",
  },
  {
    slot: 3,
    key: "overview",
    title: "Overview",
    description: "Illustration (left), project overview text (right)",
    kind: "brochure",
  },
  {
    slot: 4,
    key: "location",
    title: "Location",
    description: "Map with travel times to key landmarks plus location text",
    kind: "brochure",
  },
  {
    slot: 5,
    key: "facilities",
    title: "Facilities and amenities",
    description: "Section opener with a render and a short intro",
    kind: "brochure",
  },
  {
    slot: 6,
    key: "access",
    title: "Access",
    description:
      "Unnumbered master plan next to neighboring development, entry points, roads, and disclaimers",
    kind: "brochure",
  },
  {
    slot: 7,
    key: "hotel_retail",
    title: "Hotel and retail",
    description: "Named hotel brand (rooms, services) and retail outlets",
    kind: "brochure",
  },
  {
    slot: 8,
    key: "business_dining",
    title: "Business and dining",
    description: "Business park and food and beverage outlets",
    kind: "brochure",
  },
  {
    slot: 9,
    key: "entertainment",
    title: "Entertainment",
    description: "Entertainment outlets and entertainment area",
    kind: "brochure",
  },
  {
    slot: 10,
    key: "clubhouse",
    title: "Residential clubhouse",
    description: "Clubhouse dedicated to the apartments zone, with a render",
    kind: "brochure",
  },
  {
    slot: 11,
    key: "pools_gym",
    title: "Pools and gym",
    description: "Swimming pools and gym",
    kind: "brochure",
  },
  {
    slot: 12,
    key: "lounges_coworking",
    title: "Lounges and coworking",
    description: "Lounges and coworking spaces",
    kind: "brochure",
  },
  {
    slot: 13,
    key: "restaurants_cafes",
    title: "Restaurants and cafes",
    description: "Dining inside the clubhouses",
    kind: "brochure",
  },
  {
    slot: 14,
    key: "apartments_render",
    title: "Residential apartments",
    description: "Full-width render of the apartment buildings",
    kind: "brochure",
  },
  {
    slot: 15,
    key: "building_render",
    title: "Building render",
    description: "Front view of the apartment building",
    kind: "brochure",
  },
  {
    slot: 16,
    key: "interior_intro",
    title: "Interior",
    description: "Interior intro with a render",
    kind: "brochure",
  },
  {
    slot: 17,
    key: "interior_features",
    title: "Interior features",
    description: "Clean lines, natural light, open layout, natural wooden elements",
    kind: "brochure",
  },
  {
    slot: 18,
    key: "unit_master_plan",
    title: "Unit on master plan",
    description:
      "Numbered master plan with unit callout (unit number, floor, area, bedrooms, finishing, delivery)",
    kind: "generated",
  },
  {
    slot: 19,
    key: "floor_plan",
    title: "Floor plan",
    description: "Room dimensions, terrace, dressing room, bathrooms, and the spec table",
    kind: "generated",
  },
  {
    slot: 20,
    key: "payment_plan_a",
    title: "Payment plan A",
    description: "Longer plan schedule",
    kind: "generated",
  },
  {
    slot: 21,
    key: "payment_plan_b",
    title: "Payment plan B",
    description: "Shorter plan schedule",
    kind: "generated",
  },
  {
    slot: 22,
    key: "branded_apartments",
    title: "Branded apartments",
    description: "Polished spread about the hotel-branded apartments",
    kind: "brochure",
  },
  {
    slot: 23,
    key: "about_developer",
    title: "About the developer",
    description: "Company history and track record",
    kind: "brochure",
  },
];

/** Static slots in sequence order, for dropdowns and positional assignment. */
export const STATIC_SLOT_ORDER: StaticSlotKey[] = PROPOSAL_SLOTS.filter(
  (slot) => slot.kind === "brochure",
).map((slot) => slot.key as StaticSlotKey);

export function slotTitle(key: StaticSlotKey): string {
  const found = PROPOSAL_SLOTS.find((slot) => slot.key === key);
  return found ? `${found.slot} · ${found.title}` : key;
}

/** Legacy page_type values mapped onto the new slots, for stored rows. */
export const LEGACY_PAGE_TYPE_TO_SLOT: Record<string, StaticSlotKey> = {
  cover: "cover",
  overview: "overview",
  location: "location",
  amenities: "facilities",
  renders: "apartments_render",
  closing: "about_developer",
};

/**
 * Text patterns that mark an imported brochure page as one of the generated
 * pages (18-21) in an existing designed proposal. Those pages are excluded
 * from the static sequence because the app rebuilds them per offer.
 */
const GENERATED_PAGE_PATTERNS: Array<{ pattern: RegExp; weight: number }> = [
  { pattern: /\bpayment\s*plan\b/i, weight: 1 },
  { pattern: /\binstallments?\b/i, weight: 1 },
  { pattern: /\bdown\s*payment\b/i, weight: 1 },
  // A per-unit callout is a strong signal on its own: marketing spreads
  // never carry an individual unit number.
  { pattern: /\bunit\s*(no\.?|number|code)\b/i, weight: 2 },
  { pattern: /\bfloor\s*plan\b/i, weight: 1 },
];

export function looksLikeGeneratedPage(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  let score = 0;
  for (const { pattern, weight } of GENERATED_PAGE_PATTERNS) {
    if (pattern.test(clean)) score += weight;
  }
  return score >= 2;
}

const SLOT_KEYWORDS: Record<StaticSlotKey, RegExp[]> = {
  cover: [/\bcover\b/i],
  tagline: [],
  overview: [/\boverview\b/i, /welcome to/i, /about the project/i, /introduc/i],
  location: [/\blocation\b/i, /\bmap\b/i, /minutes (from|to)/i, /airport/i, /travel time/i],
  facilities: [/facilit/i, /amenit/i],
  access: [/\baccess\b/i, /entry points?/i, /\bgates?\b/i, /main roads?/i],
  hotel_retail: [/\bhotel\b/i, /\bretail\b/i, /\brooms?\b/i],
  business_dining: [/\bbusiness\b/i, /\bdining\b/i, /food and beverage/i, /\bf&b\b/i],
  entertainment: [/entertainment/i, /cinema/i, /\bkids'? area\b/i],
  clubhouse: [/club\s?house/i],
  pools_gym: [/\bpools?\b/i, /\bgym\b/i, /fitness/i, /\bspa\b/i],
  lounges_coworking: [/\blounges?\b/i, /co-?working/i, /\bworkspace\b/i],
  restaurants_cafes: [/restaurants?/i, /caf[eé]/i],
  apartments_render: [/residential/i, /apartments?/i, /residences/i],
  building_render: [/fa[cç]ade/i, /elevation/i, /front view/i, /building render/i],
  interior_intro: [/interior/i],
  interior_features: [/natural light/i, /clean lines/i, /wooden/i, /open layout/i, /finishes/i],
  branded_apartments: [/branded/i, /serviced apartments/i],
  about_developer: [/about (us|the developer)/i, /track record/i, /developer\b/i, /our history/i],
};

function scorePageAgainstSlot(text: string, key: StaticSlotKey): number {
  let score = 0;
  for (const pattern of SLOT_KEYWORDS[key]) {
    if (pattern.test(text)) score += 1;
  }
  return score;
}

/**
 * Assign each imported brochure page (in page order) a static slot.
 *
 * - A brochure with exactly one page per static slot (19 pages) maps
 *   positionally: page 1 -> cover, page 2 -> tagline, and so on.
 * - Pages that look like the generated unit/payment pages of an existing
 *   proposal return null (excluded; the app regenerates those per offer).
 * - Otherwise pages are matched by keyword scoring with a monotonic
 *   constraint: a page can never take a slot earlier than the previous
 *   page's slot, and several consecutive pages may share one slot.
 */
export function assignBrochureSlots(pageTexts: string[]): (StaticSlotKey | null)[] {
  const result: (StaticSlotKey | null)[] = pageTexts.map((text) =>
    looksLikeGeneratedPage(text) ? null : undefined,
  ) as (StaticSlotKey | null)[];

  const assignableIndexes = pageTexts
    .map((_, index) => index)
    .filter((index) => result[index] !== null);

  if (assignableIndexes.length === STATIC_SLOT_ORDER.length) {
    // Perfect cover-to-back brochure: trust the page order.
    assignableIndexes.forEach((pageIndex, i) => {
      result[pageIndex] = STATIC_SLOT_ORDER[i]!;
    });
    return result;
  }

  let minSlotIndex = 0;
  for (const pageIndex of assignableIndexes) {
    const text = pageTexts[pageIndex] ?? "";
    let bestSlot = Math.min(minSlotIndex, STATIC_SLOT_ORDER.length - 1);
    let bestScore = -Infinity;
    for (let s = minSlotIndex; s < STATIC_SLOT_ORDER.length; s += 1) {
      const keywordScore = scorePageAgainstSlot(text, STATIC_SLOT_ORDER[s]!) * 10;
      // Mild pull toward the natural position so untagged text stays ordered.
      const positionalScore = -Math.abs(s - pageIndex) * 0.1;
      const total = keywordScore + positionalScore;
      if (total > bestScore) {
        bestScore = total;
        bestSlot = s;
      }
    }
    result[pageIndex] = STATIC_SLOT_ORDER[bestSlot]!;
    minSlotIndex = bestSlot;
  }
  return result;
}

export type OfferPagePlanEntry =
  | { kind: "brochure"; slotKey: StaticSlotKey; slot: number; pageIndex: number }
  | { kind: "studio_spread"; slotKey: StaticSlotKey; slot: number }
  | { kind: "summary_cover"; slot: 1 }
  | { kind: "unit_master_plan"; slot: 18 }
  | { kind: "floor_plan"; slot: 19 }
  | { kind: "payment_plan"; slot: number; planIndex: number; label: string }
  | { kind: "payment_plan_comparison"; slot: 21 };

export type BuildOfferPagePlanOptions = {
  /**
   * When true, always emits all 23 two-page spread slots (1-23), generating
   * studio spreads for any static slot without an included brochure spread
   * (or flagged `use_studio_layout`).
   */
  fullProposal?: boolean;
};

type PlanLike = { calculation: { installments: unknown[] } };

type BrochurePageLike = {
  include_in_offer?: boolean;
  page_number?: number;
  slot_key?: string | null;
  page_type?: string;
  use_studio_layout?: boolean;
};

function resolveSlotKey(page: BrochurePageLike): StaticSlotKey | null {
  if (page.slot_key && STATIC_SLOT_ORDER.includes(page.slot_key as StaticSlotKey)) {
    return page.slot_key as StaticSlotKey;
  }
  if (page.page_type && LEGACY_PAGE_TYPE_TO_SLOT[page.page_type]) {
    return LEGACY_PAGE_TYPE_TO_SLOT[page.page_type]!;
  }
  return null;
}

/**
 * Build the ordered page plan for an offer document: brochure pages (or studio
 * spreads when `fullProposal` is true) at their assigned static slots (1-17, 22, 23),
 * generated unit/floor-plan/payment pages at slots 18-21, plus a generated summary
 * cover when `fullProposal` is false and the brochure has no cover page.
 * Payment plans are ordered longest first (A) then shorter (B); any extra
 * selected plans follow on their own pages.
 */
export function buildOfferPagePlan(
  brochurePages: BrochurePageLike[],
  plans: PlanLike[],
  options: BuildOfferPagePlanOptions = {},
): OfferPagePlanEntry[] {
  const fullProposal = Boolean(options.fullProposal);
  const entries: OfferPagePlanEntry[] = [];
  const included = brochurePages
    .map((page, pageIndex) => ({ page, pageIndex }))
    .filter(({ page }) => page.include_in_offer !== false && page.use_studio_layout !== true);

  const assigned = included
    .map(({ page, pageIndex }) => ({ page, pageIndex, slotKey: resolveSlotKey(page) }))
    .filter((item): item is typeof item & { slotKey: StaticSlotKey } => item.slotKey !== null)
    .sort((a, b) => (a.page.page_number ?? 0) - (b.page.page_number ?? 0));

  const hasCover = assigned.some((item) => item.slotKey === "cover");

  const pagesBySlot = new Map<StaticSlotKey, number[]>();
  for (const { slotKey, pageIndex } of assigned) {
    const list = pagesBySlot.get(slotKey) ?? [];
    list.push(pageIndex);
    pagesBySlot.set(slotKey, list);
  }

  for (const slot of PROPOSAL_SLOTS) {
    if (slot.kind === "brochure") {
      const slotKey = slot.key as StaticSlotKey;
      const indexes = pagesBySlot.get(slotKey) ?? [];
      if (indexes.length > 0) {
        indexes.forEach((pageIndex) => {
          entries.push({
            kind: "brochure",
            slotKey,
            slot: slot.slot,
            pageIndex,
          });
        });
      } else if (fullProposal) {
        entries.push({
          kind: "studio_spread",
          slotKey,
          slot: slot.slot,
        });
      } else if (slotKey === "cover" && !hasCover) {
        entries.push({ kind: "summary_cover", slot: 1 });
      }
      continue;
    }
  }

  // Payment plans: longest schedule first ("A"), then shorter ("B"), then any extras.
  const orderedPlans = plans
    .map((plan, planIndex) => ({ plan, planIndex }))
    .sort(
      (a, b) =>
        b.plan.calculation.installments.length - a.plan.calculation.installments.length ||
        a.planIndex - b.planIndex,
    );
  const paymentLabels = ["A", "B"];
  const paymentEntries: OfferPagePlanEntry[] = orderedPlans.map(({ planIndex }, orderIndex) => ({
    kind: "payment_plan",
    slot: GENERATED_SLOTS.paymentPlanA + Math.min(orderIndex, 1),
    planIndex,
    label: paymentLabels[orderIndex] ?? `${orderIndex + 1}`,
  }));

  if (fullProposal && orderedPlans.length < 2) {
    paymentEntries.push({ kind: "payment_plan_comparison", slot: 21 });
  }

  // Insert generated pages at their slot positions among the brochure pages.
  const generated: OfferPagePlanEntry[] = [
    { kind: "unit_master_plan", slot: 18 },
    { kind: "floor_plan", slot: 19 },
    ...paymentEntries,
  ];

  const staticEntries = entries.filter(
    (entry) =>
      entry.kind === "brochure" ||
      entry.kind === "studio_spread" ||
      entry.kind === "summary_cover",
  );
  const all = [...staticEntries, ...generated].sort((a, b) => a.slot - b.slot);
  return all;
}
