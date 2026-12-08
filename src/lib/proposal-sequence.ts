/**
 * The proposal sequence.
 *
 * Every client offer is assembled in this fixed order. The static marketing spreads
 * come from the project's imported brochure pages; the per-offer spreads (the unit on
 * the master plan, the floor plan with its spec table, and the payment-plan schedules)
 * are generated from the offer itself.
 *
 * The order is the operator's, not this file's. Two things changed it on 8 Dec 2026,
 * both at the operator's request: the hotel-and-retail spread was removed, and the
 * developer spread moved from the back of the document to the page after the cover,
 * where a buyer meets the developer before anything else. Nothing else was reordered.
 *
 * Slot numbers are derived from the order below, so removing or moving a spread
 * renumbers everything after it on its own. Every printed number - the section mark,
 * the foot, a cross-reference - reads its number from here.
 */

export type StaticSlotKey =
  | "cover"
  | "about_developer"
  | "tagline"
  | "overview"
  | "location"
  | "facilities"
  | "access"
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
  | "branded_apartments";

export type GeneratedSlotKey =
  | "unit_master_plan"
  | "floor_plan"
  | "payment_plan_a"
  | "payment_plan_b";

export type ProposalSlot = {
  slot: number;
  key: StaticSlotKey | GeneratedSlotKey;
  title: string;
  description: string;
  kind: "brochure" | "generated";
};

type SlotSeed = Omit<ProposalSlot, "slot">;

/** The sequence, in print order. Slot numbers are the positions of this list. */
const SEQUENCE: SlotSeed[] = [
  {
    key: "cover",
    title: "Cover",
    description: "Developer logo with hotline and website (left), project logo (right)",
    kind: "brochure",
  },
  {
    key: "about_developer",
    title: "About the developer",
    description:
      "Who is behind the project - the developer's own record, printed on the page after the cover",
    kind: "brochure",
  },
  {
    key: "tagline",
    title: "Tagline",
    description: "The project's tagline on a solid color background",
    kind: "brochure",
  },
  {
    key: "overview",
    title: "Overview",
    description: "Illustration (left), project overview text (right)",
    kind: "brochure",
  },
  {
    key: "location",
    title: "Location",
    description: "Map with travel times to key landmarks plus location text",
    kind: "brochure",
  },
  {
    key: "facilities",
    title: "Facilities and amenities",
    description: "Section opener with a render and a short intro",
    kind: "brochure",
  },
  {
    key: "access",
    title: "Access",
    description:
      "Unnumbered master plan next to neighboring development, entry points, roads, and disclaimers",
    kind: "brochure",
  },
  {
    key: "business_dining",
    title: "The walkable city",
    description:
      "The developer's own diagram of the 5-10-15 principle: daily, weekly and monthly needs within walking distance",
    kind: "brochure",
  },
  {
    key: "entertainment",
    title: "Entertainment",
    description: "Entertainment outlets and entertainment area",
    kind: "brochure",
  },
  {
    key: "clubhouse",
    title: "Residential clubhouse",
    description: "Clubhouse dedicated to the apartments zone, with a render",
    kind: "brochure",
  },
  {
    key: "pools_gym",
    title: "Pools and gym",
    description: "Swimming pools and gym",
    kind: "brochure",
  },
  {
    key: "lounges_coworking",
    title: "Lounges and coworking",
    description: "Lounges and coworking spaces",
    kind: "brochure",
  },
  {
    key: "restaurants_cafes",
    title: "Restaurants and cafes",
    description: "Dining inside the clubhouses",
    kind: "brochure",
  },
  {
    key: "apartments_render",
    title: "Residential apartments",
    description: "Full-width render of the apartment buildings",
    kind: "brochure",
  },
  {
    key: "building_render",
    title: "Building render",
    description: "Front view of the apartment building",
    kind: "brochure",
  },
  {
    key: "interior_intro",
    title: "Interior",
    description: "Interior intro with a render",
    kind: "brochure",
  },
  {
    key: "interior_features",
    title: "Interior features",
    description: "Clean lines, natural light, open layout, natural wooden elements",
    kind: "brochure",
  },
  {
    key: "unit_master_plan",
    title: "Unit on master plan",
    description:
      "Numbered master plan with unit callout (unit number, floor, area, bedrooms, finishing, delivery)",
    kind: "generated",
  },
  {
    key: "floor_plan",
    title: "Floor plan",
    description: "Room dimensions, terrace, dressing room, bathrooms, and the spec table",
    kind: "generated",
  },
  {
    key: "payment_plan_a",
    title: "Payment plan A",
    description: "Longer plan schedule",
    kind: "generated",
  },
  {
    key: "payment_plan_b",
    title: "Payment plan B",
    description: "Shorter plan schedule",
    kind: "generated",
  },
  {
    key: "branded_apartments",
    title: "Branded apartments",
    description: "Polished spread about the hotel-branded apartments",
    kind: "brochure",
  },
];

export const PROPOSAL_SLOTS: ProposalSlot[] = SEQUENCE.map((seed, index) => ({
  ...seed,
  slot: index + 1,
}));

function slotNumberOf(key: StaticSlotKey | GeneratedSlotKey): number {
  const found = PROPOSAL_SLOTS.find((slot) => slot.key === key);
  if (!found) throw new Error(`The proposal sequence has no ${key} spread.`);
  return found.slot;
}

/** The per-offer spreads, numbered by their place in the sequence above. */
export const GENERATED_SLOTS = {
  unitMasterPlan: slotNumberOf("unit_master_plan"),
  floorPlan: slotNumberOf("floor_plan"),
  paymentPlanA: slotNumberOf("payment_plan_a"),
  paymentPlanB: slotNumberOf("payment_plan_b"),
} as const;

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

type SlotSignal = { pattern: RegExp; weight: number };

/**
 * Weighted text signals for each static slot.
 *
 * Weights carry the meaning here. Generic words such as "residential",
 * "apartments" or "residences" appear on almost every spread of a residential
 * brochure, so they are worth one point. A section heading such as
 * "Clubhouse", "Amenities" or "Facilities" is worth three or four, because it
 * only appears on the spread that owns that section.
 */
const SLOT_SIGNALS: Record<StaticSlotKey, SlotSignal[]> = {
  cover: [
    { pattern: /\bcover\b/i, weight: 2 },
    { pattern: /\bprivate client (proposal|dossier)\b/i, weight: 3 },
    { pattern: /\bproject dossier\b/i, weight: 3 },
  ],
  tagline: [{ pattern: /\btagline\b/i, weight: 4 }],
  overview: [
    { pattern: /\boverview\b/i, weight: 4 },
    { pattern: /\bwelcome to\b/i, weight: 2 },
    { pattern: /\babout the (project|development)\b/i, weight: 3 },
    { pattern: /\bintroduc/i, weight: 1 },
  ],
  location: [
    { pattern: /\blocation\b/i, weight: 4 },
    { pattern: /\btravel time/i, weight: 3 },
    { pattern: /\bminutes? (from|to|away)\b/i, weight: 1 },
    { pattern: /\bairport\b/i, weight: 1 },
  ],
  facilities: [
    { pattern: /\bfacilit/i, weight: 4 },
    { pattern: /\bamenit/i, weight: 4 },
  ],
  access: [
    { pattern: /\baccess\b/i, weight: 3 },
    { pattern: /\bentry points?\b/i, weight: 3 },
    { pattern: /\bmain (road|gate)/i, weight: 1 },
    { pattern: /\bdisclaimer\b/i, weight: 1 },
  ],
  business_dining: [
    { pattern: /\bbusiness (park|district|hub|center)\b/i, weight: 3 },
    { pattern: /\bdining\b/i, weight: 2 },
    { pattern: /\bfood (and|&) beverage\b/i, weight: 3 },
    { pattern: /\bf&b\b/i, weight: 2 },
  ],
  entertainment: [
    { pattern: /\bentertainment\b/i, weight: 4 },
    { pattern: /\bcinema\b/i, weight: 2 },
    { pattern: /\bkids'? (area|zone)\b/i, weight: 2 },
  ],
  clubhouse: [{ pattern: /\bclub\s?house\b/i, weight: 5 }],
  pools_gym: [
    { pattern: /\bpools?\b/i, weight: 3 },
    { pattern: /\bgym\b/i, weight: 3 },
    { pattern: /\bfitness\b/i, weight: 2 },
    { pattern: /\bspa\b/i, weight: 1 },
  ],
  lounges_coworking: [
    { pattern: /\blounges?\b/i, weight: 3 },
    { pattern: /\bco-?working\b/i, weight: 4 },
    { pattern: /\bworkspace\b/i, weight: 2 },
  ],
  restaurants_cafes: [
    { pattern: /\brestaurants?\b/i, weight: 3 },
    { pattern: /\bcaf[eé]s?\b/i, weight: 3 },
  ],
  apartments_render: [
    { pattern: /\bapartments? (render|building)\b/i, weight: 3 },
    { pattern: /\bresidential (building|apartments?)\b/i, weight: 2 },
    { pattern: /\bapartments?\b/i, weight: 1 },
    { pattern: /\bresidences\b/i, weight: 1 },
  ],
  building_render: [
    { pattern: /\bfa[cç]ade\b/i, weight: 3 },
    { pattern: /\belevation\b/i, weight: 3 },
    { pattern: /\bfront view\b/i, weight: 2 },
    { pattern: /\bbuilding render\b/i, weight: 3 },
  ],
  interior_intro: [{ pattern: /\binterior\b/i, weight: 3 }],
  interior_features: [
    { pattern: /\binterior features?\b/i, weight: 5 },
    { pattern: /\bfinishes\b/i, weight: 2 },
    { pattern: /\bnatural light\b/i, weight: 2 },
    { pattern: /\bwooden\b/i, weight: 1 },
  ],
  branded_apartments: [
    { pattern: /\bbranded\b/i, weight: 4 },
    { pattern: /\bserviced apartments?\b/i, weight: 4 },
  ],
  about_developer: [
    { pattern: /\babout (us|the developer)\b/i, weight: 4 },
    { pattern: /\btrack record\b/i, weight: 4 },
    { pattern: /\bdeveloper profile\b/i, weight: 3 },
    { pattern: /\byears? of (experience|development)\b/i, weight: 2 },
  ],
};

/**
 * A page needs at least this much signal before a slot is claimed for it.
 * Below the threshold the page stays unassigned on purpose: the offer then
 * renders the structured Studio spread for that slot, which is a far better
 * outcome than silently filing the page under the wrong heading.
 */
const MIN_SLOT_SCORE = 2;

function scorePageAgainstSlot(text: string, key: StaticSlotKey): number {
  let score = 0;
  for (const signal of SLOT_SIGNALS[key]) {
    if (signal.pattern.test(text)) score += signal.weight;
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
 * - Otherwise each page claims the highest-scoring slot that no earlier page
 *   has taken. A slot is never assigned twice, so a brochure whose pages all
 *   mention "residential" can no longer collapse into a single slot, and a
 *   page that scores below the threshold stays unassigned instead of landing
 *   in the wrong place.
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

  const used = new Set<StaticSlotKey>();
  for (const pageIndex of assignableIndexes) {
    const text = pageTexts[pageIndex] ?? "";
    let bestSlot: StaticSlotKey | null = null;
    let bestScore = 0;
    for (const slotKey of STATIC_SLOT_ORDER) {
      if (used.has(slotKey)) continue;
      const score = scorePageAgainstSlot(text, slotKey);
      if (score > bestScore) {
        bestScore = score;
        bestSlot = slotKey;
      }
    }
    if (bestSlot && bestScore >= MIN_SLOT_SCORE) {
      result[pageIndex] = bestSlot;
      used.add(bestSlot);
    } else {
      result[pageIndex] = null;
    }
  }

  // The first page of a brochure is its cover even when it carries no word
  // that says so.
  if (result[0] === null && assignableIndexes.includes(0) && !used.has("cover")) {
    result[0] = "cover";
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
   * When true, always emits every spread in the sequence, generating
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
  const stored = page.slot_key;
  if (stored && STATIC_SLOT_ORDER.includes(stored as StaticSlotKey)) {
    return stored as StaticSlotKey;
  }
  // A page tagged with a slot the sequence no longer has - the hotel-and-retail spread,
  // for one - is not printed. Falling back to its old page_type would file it under
  // whichever spread that type maps to, which is how a walkable-city plate ended up
  // opening the overview.
  if (stored) return null;
  if (page.page_type && LEGACY_PAGE_TYPE_TO_SLOT[page.page_type]) {
    return LEGACY_PAGE_TYPE_TO_SLOT[page.page_type]!;
  }
  return null;
}

/**
 * Build the ordered page plan for an offer document: brochure pages (or studio
 * spreads when `fullProposal` is true) at their assigned static slots,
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
