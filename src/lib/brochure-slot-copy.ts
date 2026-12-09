/**
 * Filling a spread from the brochure's own words.
 *
 * A spread with no brochure page of its own used to print whatever had been typed into it
 * by hand, and when nothing had been typed it printed a title, one line and an empty frame.
 * The brochure usually says the thing the spread is about - it is just on a page that went
 * to another spread, or on a page that matched no spread at all. This reads those pages and
 * gives the spread the developer's own sentences, verbatim, with the page they came from.
 *
 * Three rules, and they are the whole design:
 *   - The operator's words win. A field with anything in it is never touched.
 *   - Nothing is paraphrased, trimmed into a claim, or assembled from two pages. A sentence
 *     prints exactly as the brochure set it, or it does not print.
 *   - A spread the brochure says nothing about stays empty. It is a gap the coverage page
 *     names, not a page filled with the nearest thing to hand.
 */
import type { StaticSlotKey } from "@/lib/proposal-sequence";

export type BrochurePageForFill = {
  page_number: number;
  /** The page's own text, as kept on import. Null means it was never read. */
  text?: string | null;
  /** The spread this page already prints at, if it prints at one. */
  slot_key?: string | null;
  image_path?: string | null;
};

/** The dossier field each spread takes its paragraph from, and the words that belong to it. */
const SLOT_COPY: Partial<Record<StaticSlotKey, { field: string; words: RegExp }>> = {
  overview: { field: "overview_text", words: /master.?plan|development|project|city|acres/i },
  location: { field: "location_text", words: /location|minutes?|close to|near|adjacent|access/i },
  facilities: { field: "facilities_intro", words: /amenit|facilit|services/i },
  access: { field: "access_routes_note", words: /access|entrance|gate|route|road|highway/i },
  business_dining: {
    field: "business_park_text",
    words: /business|office|dining|restaurant|cafe|café/i,
  },
  entertainment: {
    field: "entertainment_area_text",
    words: /entertainment|cinema|theat|arena|event|leisure/i,
  },
  clubhouse: { field: "clubhouse_text", words: /clubhouse|club house/i },
  pools_gym: { field: "pools_gym_text", words: /pool|swim|gym|fitness|sport/i },
  lounges_coworking: {
    field: "lounges_coworking_text",
    words: /lounge|cowork|co-work|workspace|work space/i,
  },
  restaurants_cafes: {
    field: "restaurants_cafes_text",
    words: /restaurant|cafe|café|coffee|dining|bistro/i,
  },
  apartments_render: {
    field: "apartments_render_caption",
    words: /apartment|chalet|residence|townhouse|villa/i,
  },
  building_render: { field: "building_render_caption", words: /building|facade|elevation|tower/i },
  interior_intro: {
    field: "interior_intro_text",
    words: /interior|finish|flooring|light|design/i,
  },
  interior_features: {
    field: "interior_features_text",
    words: /kitchen|wardrobe|bathroom|air.?condition|smart|storage/i,
  },
  branded_apartments: {
    field: "branded_apartments_text",
    words: /branded|hotel|serviced|operator|managed/i,
  },
};

/** What one spread got, and where it came from. */
export type FilledSpread = { slot: StaticSlotKey; page: number };

export type BrochureFillResult = {
  dossier: Record<string, unknown>;
  /** Field name to the brochure page its value was read from. */
  sources: Record<string, number>;
  filled: FilledSpread[];
};

/** The sentences of a page, kept whole: a claim is never cut in half. */
function sentencesOf(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.split(" ").length >= 4);
}

function isEmpty(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined;
}

/**
 * Give every spread that has nothing of its own the brochure's own sentences about it.
 *
 * Pages that print at a spread of their own are read too - the brochure often covers two
 * subjects on one page - but their image is never borrowed, because that plate already
 * appears in the file.
 */
export function fillSpreadsFromBrochure(
  pages: BrochurePageForFill[],
  dossier: Record<string, unknown>,
  options: { slots: StaticSlotKey[]; maxSentences?: number } = { slots: [] },
): BrochureFillResult {
  const maxSentences = options.maxSentences ?? 5;
  const next: Record<string, unknown> = { ...dossier };
  const sources: Record<string, number> = {};
  const filled: FilledSpread[] = [];
  // A sentence prints once. Without this, one sentence about the community pool fills the
  // overview and the pools spread, and the reader meets it twice in the same file.
  const used = new Set<string>();

  for (const slot of options.slots) {
    const spec = SLOT_COPY[slot];
    if (!spec) continue;
    if (!isEmpty(next[spec.field])) continue;

    let best: { page: number; sentences: string[]; imagePath: string | null } | null = null;
    for (const page of pages) {
      const text = typeof page.text === "string" ? page.text : "";
      if (!text.trim()) continue;
      const matching = sentencesOf(text).filter(
        (sentence) => spec.words.test(sentence) && !used.has(sentence),
      );
      if (!matching.length) continue;
      // The page that says the most about this spread is the one it belongs to.
      if (!best || matching.length > best.sentences.length) {
        const printsElsewhere = Boolean(page.slot_key) && page.slot_key !== slot;
        best = {
          page: page.page_number,
          sentences: matching.slice(0, maxSentences),
          imagePath: printsElsewhere ? null : (page.image_path ?? null),
        };
      }
    }
    if (!best) continue;

    for (const sentence of best.sentences) used.add(sentence);
    next[spec.field] = best.sentences.join(" ");
    sources[spec.field] = best.page;
    // The picture the page prints is the picture the spread was missing. Only ever a
    // fallback: an image the operator chose is never replaced.
    const imageField = `${slot}_image_path`;
    if (best.imagePath && isEmpty(next[imageField])) {
      next[imageField] = best.imagePath;
      sources[imageField] = best.page;
    }
    filled.push({ slot, page: best.page });
  }

  return { dossier: next, sources, filled };
}

/**
 * The same fill, applied to an offer snapshot at export time.
 *
 * The spreads a brochure page already prints at are left alone: their words are on the
 * plate. Everything else that is empty takes the brochure's own sentences about it, so a
 * spread prints because the developer said something, not because a field happened to be
 * typed into.
 */
export function withBrochureFill<T>(snapshot: T, pages: BrochurePageForFill[]): T {
  const snap = snapshot as unknown as Record<string, unknown> | null;
  if (!snap || typeof snap !== "object" || !pages.length) return snapshot;
  const project = snap["project"] as Record<string, unknown> | undefined;
  if (!project) return snapshot;
  const dossier = (project["proposal_dossier"] ?? {}) as Record<string, unknown>;
  const included = Array.isArray(snap["includedBrochurePages"])
    ? (snap["includedBrochurePages"] as Array<Record<string, unknown>>)
    : [];
  const assigned = new Set(
    included
      .filter((page) => page["include_in_offer"] !== false)
      .map((page) => String(page["slot_key"] ?? "")),
  );
  const slots = (Object.keys(SLOT_COPY) as StaticSlotKey[]).filter((slot) => !assigned.has(slot));
  if (!slots.length) return snapshot;
  const { dossier: nextDossier, sources } = fillSpreadsFromBrochure(pages, dossier, { slots });
  if (!Object.keys(sources).length) return snapshot;
  return {
    ...snap,
    project: {
      ...project,
      proposal_dossier: nextDossier,
      field_sources: { ...((project["field_sources"] as Record<string, unknown>) ?? {}), ...sources },
    },
  } as T;
}
