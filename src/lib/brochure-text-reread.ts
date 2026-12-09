/**
 * Reading a brochure that was imported before its text was kept.
 *
 * A project imported before brochure_pages.text existed has its page images and its PDF,
 * and no words. Its spreads cannot be filled from the brochure until the text is read
 * again, and asking the operator to import the whole brochure a second time would replace
 * pages, images and copy he has already checked.
 *
 * So the file he already has is read a second time, in the browser, by the same extractor
 * the import uses. This module decides what that read changes: the page rows take their own
 * text, and the spreads with nothing of their own take the sentences about them. Nothing
 * else is written - no page, no image, no field he has filled.
 */
import { fillSpreadsFromBrochure, type BrochurePageForFill, type FilledSpread } from "@/lib/brochure-slot-copy";
import { PROPOSAL_SLOTS, type StaticSlotKey } from "@/lib/proposal-sequence";

export type PageRow = {
  id: string;
  page_number: number;
  slot_key?: string | null;
  image_path?: string | null;
  text?: string | null;
};

/** One row per page of the file, carrying that page's words. */
export function planPageTexts(
  rows: PageRow[],
  texts: string[],
): Array<{ id: string; text: string | null }> {
  const updates: Array<{ id: string; text: string | null }> = [];
  for (const row of rows) {
    const text = texts[row.page_number - 1];
    if (typeof text !== "string") continue;
    const clean = text.trim();
    // An empty page is a fact about the brochure, not a failure: the row keeps NULL and
    // the coverage page names the spread that needed it.
    updates.push({ id: row.id, text: clean || null });
  }
  return updates;
}

export type RereadFill = {
  dossierPatch: Record<string, unknown>;
  fieldSources: Record<string, number>;
  filled: FilledSpread[];
};

/**
 * What the re-read earns the project's copy.
 *
 * `assignedSlots` are the spreads a brochure page already prints at: their words are on the
 * plate, so they are not filled again.
 */
export function planRereadFill(
  rows: PageRow[],
  texts: string[],
  dossier: Record<string, unknown>,
  assignedSlots: StaticSlotKey[] = [],
): RereadFill {
  const pages: BrochurePageForFill[] = rows
    .map((row) => ({
      page_number: row.page_number,
      slot_key: row.slot_key ?? null,
      image_path: row.image_path ?? null,
      text: texts[row.page_number - 1] ?? row.text ?? null,
    }))
    .filter((page) => Boolean(page.text));
  // The sequence's own order: the first spread to claim a sentence is the one that
  // belongs to it, and no sentence prints twice.
  const slots = PROPOSAL_SLOTS.map((slot) => slot.key).filter(
    (key): key is StaticSlotKey =>
      SLOT_FILL_ORDER[key as string] === true && !assignedSlots.includes(key as StaticSlotKey),
  );
  const { dossier: next, sources, filled } = fillSpreadsFromBrochure(pages, dossier, { slots });
  const dossierPatch: Record<string, unknown> = {};
  for (const field of Object.keys(sources)) dossierPatch[field] = next[field];
  return { dossierPatch, fieldSources: sources, filled };
}

/** The spreads that can be filled at all, in print order. Kept here so the plan is stable. */
const SLOT_FILL_ORDER: Record<string, true> = {
  overview: true,
  location: true,
  facilities: true,
  access: true,
  business_dining: true,
  entertainment: true,
  clubhouse: true,
  pools_gym: true,
  lounges_coworking: true,
  restaurants_cafes: true,
  apartments_render: true,
  building_render: true,
  interior_intro: true,
  interior_features: true,
  branded_apartments: true,
};
