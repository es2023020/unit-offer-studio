/**
 * What a brochure says about the project, and which page it said it on.
 *
 * Every proposal carries the page index the parse gave it. A field the brochure
 * does not state is not proposed at all: no placeholder, no plausible guess. The
 * rules look for the brochure's own headings, so they either find a page that
 * says the thing or find nothing.
 *
 * Payment terms are the case that matters most: a brochure that prints no
 * percentages and no installment schedule must produce no payment plan, because a
 * payment plan a buyer reads has to be the developer's, not ours.
 */
import type { BrochureParse, ParsedImage } from "@/lib/brochure-parse";
import type { AssetKind } from "@/lib/project-assets";

export type ExtractableField = "tagline" | "description" | "amenities" | "payment_plan";

export type FieldProposal = {
  field: ExtractableField;
  value: string;
  pageIndex: number;
};

export type AssetProposal = {
  kind: AssetKind;
  pageIndex: number;
  index: number;
  width: number;
  height: number;
};

export type ExtractionResult = {
  fields: FieldProposal[];
  assets: AssetProposal[];
};

const TAGLINE_LINE = /^[A-ZĀÃ0-9 ,.&'’-]{4,60}$/;
const PAYMENT_HINT = /(\d+\s*%|installment|down ?payment|years?\b|quarterly|monthly)/i;

// Words a brochure prints under its own photographs. Two of them on one page is a
// page of plates, which is what a render is. One is not enough: a page can mention
// a clubhouse and still be a plan.
const RENDER_CAPTIONS = [
  "clubhouse",
  "living streets",
  "roof top restaurants",
  "rooftop restaurants",
  "parks",
  "gems school",
  "university",
  "retail",
  "fountain",
  "water feature",
];

const FLOOR_PLAN_HINT = /(floor plan|typical floor|unit plan|unit layout|floor layout)/i;

function bullets(text: string): string[] {
  return text
    .split(/\s*•\s*/)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length > 2);
}

function pageStartingWith(parse: BrochureParse, heading: string) {
  const wanted = heading.toUpperCase();
  return parse.pages.find((page) => page.text.toUpperCase().startsWith(wanted));
}

/** The largest image on a page, which is where the page's own illustration sits. */
function largestImage(parse: BrochureParse, pageIndex: number): ParsedImage | null {
  const onPage = parse.images.filter((image) => image.pageIndex === pageIndex);
  if (!onPage.length) return null;
  return onPage.reduce((best, image) =>
    image.width * image.height > best.width * best.height ? image : best,
  );
}

/** The sentence that states the terms, or null when none does. */
export function paymentTermsOf(text: string): string | null {
  const sentences = text
    .split(/(?<=[.;·])\s+|\n/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length >= 8 && sentence.length <= 300);
  const withTerms = sentences.filter(
    (sentence) =>
      /\d+\s*%/.test(sentence) && /(year|month|quarter|installment|down ?payment)/i.test(sentence),
  );
  if (!withTerms.length) return null;
  const shortest = withTerms.sort((a, b) => a.length - b.length)[0] ?? null;
  if (!shortest) return null;
  // A schedule row can run on from the terms sentence with no punctuation between
  // them ("12 years quarterly instalments 1 Down payment ..."). The row starts at a
  // number followed by its own label, and everything from there is the table.
  const tableStart = shortest.search(/\s\d+\s+(?:Down payment|Quarterly|Handover|Installment)/i);
  const terms = (tableStart > 0 ? shortest.slice(0, tableStart) : shortest).trim();
  return terms.length >= 8 ? terms : null;
}

export function extractProjectFields(
  parse: BrochureParse,
  options: { projectName?: string } = {},
): ExtractionResult {
  const fields: FieldProposal[] = [];
  const assets: AssetProposal[] = [];

  // The cover carries the developer's own tagline. The parse joins a page's text
  // runs with single spaces, so the line breaks the PDF had are gone by the time we
  // see it: the tagline is found as the longest all-caps phrase on the cover that is
  // not the project's own name, rather than as "the second line".
  const cover = parse.pages[0];
  if (cover) {
    const phrases = (cover.text.match(/[A-ZĀÃ][A-ZĀÃ0-9 ,.&'’-]{7,59}/g) ?? [])
      .map((phrase) => phrase.trim())
      .filter((phrase) => phrase.split(/\s+/).length >= 2 && !/\d{2,}/.test(phrase))
      .sort((a, b) => b.length - a.length);
    // The cover prints the project's name in the developer's own stylised letters
    // (BADYÃ for Badya), so the name is compared without its diacritics and only
    // for the purpose of removing it. The tagline itself is kept exactly as printed.
    const plain = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();
    const projectName = plain(options.projectName ?? "");
    const words = (phrases[0] ?? "").split(/\s+/);
    let start = 0;
    while (start < words.length && projectName && plain(words[start] ?? "") === projectName) {
      start += 1;
    }
    const tagline = words.slice(start).join(" ").trim();
    if (tagline.split(/\s+/).length >= 2) {
      fields.push({ field: "tagline", value: tagline, pageIndex: cover.pageIndex });
    }
  }

  const intro = pageStartingWith(parse, "INTRODUCTION");
  if (intro) {
    const items = bullets(intro.text);
    const copy = items.filter((item) => item.length > 30);
    if (copy.length) {
      fields.push({ field: "description", value: copy.join(" "), pageIndex: intro.pageIndex });
    }
  }

  const amenitiesPage = pageStartingWith(parse, "BADYÃ IS SELF-SUFFICIENT");
  if (amenitiesPage) {
    // The page's own heading is not an amenity, so it comes off before the list.
    const body = amenitiesPage.text.replace(/^BADYÃ IS SELF-SUFFICIENT\s*/i, "");
    const items = bullets(body).filter((item) => item.length > 6);
    if (items.length) {
      fields.push({
        field: "amenities",
        value: items.join("\n"),
        pageIndex: amenitiesPage.pageIndex,
      });
    }
    // The aerial master plan with its pins is the page's largest image.
    const master = largestImage(parse, amenitiesPage.pageIndex);
    if (master) {
      assets.push({
        kind: "master_plan",
        pageIndex: master.pageIndex,
        index: master.index,
        width: master.width,
        height: master.height,
      });
    }
  }

  // Payment terms only when a page states them, and only the sentence that states
  // them: the schedule table under it is the offer's arithmetic, not the
  // developer's terms, and pasting a whole page in as a payment plan is how a
  // project ends up with a schedule nobody wrote.
  const paymentPage = parse.pages.find(
    (page) =>
      /payment plan|installments?|down ?payment/i.test(page.text) && PAYMENT_HINT.test(page.text),
  );
  if (paymentPage) {
    const terms = paymentTermsOf(paymentPage.text);
    if (terms) {
      fields.push({ field: "payment_plan", value: terms, pageIndex: paymentPage.pageIndex });
    }
  }

  // A page of plates yields its images as renders, each with the page it sits on.
  for (const page of parse.pages) {
    const text = page.text.toLowerCase();
    const captions = RENDER_CAPTIONS.filter((caption) => text.includes(caption)).length;
    if (captions < 2) continue;
    for (const image of parse.images.filter((item) => item.pageIndex === page.pageIndex)) {
      assets.push({
        kind: "render",
        pageIndex: image.pageIndex,
        index: image.index,
        width: image.width,
        height: image.height,
      });
    }
  }

  // Floor plans are only lifted from a page that says it holds one.
  for (const page of parse.pages) {
    if (!FLOOR_PLAN_HINT.test(page.text)) continue;
    for (const image of parse.images.filter((item) => item.pageIndex === page.pageIndex)) {
      assets.push({
        kind: "floor_plan",
        pageIndex: image.pageIndex,
        index: image.index,
        width: image.width,
        height: image.height,
      });
    }
  }

  return { fields, assets };
}
