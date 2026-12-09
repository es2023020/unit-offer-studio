/**
 * The developer's own words, for spreads the operator has not written yet.
 *
 * A spread with nothing sourced drops out of the client copy. Where the developer's
 * brochure says the thing the spread is about, their paragraph belongs on the page
 * instead - verbatim, with the brochure page printed beside it. Nothing here is
 * paraphrased, trimmed into a claim, or assembled from a neighbouring spread.
 */
import type { StaticSlotKey } from "@/lib/proposal-sequence";

export type DeveloperParagraph = {
  /** The developer's sentence, exactly as printed. */
  text: string;
  /** The brochure page it came from, printed with it. */
  source: string;
  /** When set, only this bullet of a multi-bullet passage is printed. */
  block?: number;
};

/** The paragraph as it will be printed: the whole passage, or the one bullet asked for. */
function paragraphText(paragraph: DeveloperParagraph & { block?: number }): string {
  if (paragraph.block === undefined) return paragraph.text;
  const blocks = paragraph.text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  return blocks[paragraph.block] ?? paragraph.text;
}

const BADYA = "Badya brochure";

export const DEVELOPER_PARAGRAPHS = {
  businessPark: {
    text:
      "Badya’s Business Park is designed to run businesses without running the environment to the ground. Its innovative, cutting-edge, future-forward design caters to all businesses, whether start-ups or companies with the Fortune 500 accolade.",
    source: `${BADYA}, p21 - The Business Aspect`,
  },
  core: {
    text:
      "The Core is where to be and be seen in the heart of downtown Badya. Enjoy the hustle and bustle or entertaining vibes. There are shopping malls, office spaces, cinemas, theaters, mixed-use units, events grounds, a cultural hub, a spa, hotels, boutique shops and restaurants to satisfy just about every craving you could possibly have.",
    source: `${BADYA}, p16 - The Core`,
  },
  sportsClub: {
    text:
      "Palm Hills Sports Club in Badya, founded in 2006, is now the largest of its kind in West Cairo. Built on 100 acres in the heart of Badya is your health and wellbeing. So, whether you are a seasoned athlete or a weekend warrior aiming to shed some stones, we have the facilities and the professional trainers to put you on the right path. Another new world to delve into comes from the world-renowned 'Rob Ehrens' who will bring his expertise to run and manage the horse-riding facilities and provide impeccable care to the horses housed there.",
    source: `${BADYA}, p18 - The West’s Biggest Club`,
  },
  medical: {
    text:
      "Badya provides a 24-hours, always on-call, fully-functional medical clinic with experienced Doctors and Nurses to tend to your every need. Armed with the latest equipment and analysis in the field of medicine, you can rest assured, you are in the safest hands.",
    source: `${BADYA}, p19 - The Medical Center`,
  },
  parks: {
    text:
      "There are 3 distinctly different parks around Badya, Linear, Sports, and Community parks. The community parks will include a vast space of greenery, creating a place for the neighbors to meet to create one community, and will include your daily needs from a small mart, laundry pick-up to ATMs. Each apartment and villa cluster will be home to its own a community park. The Linear Parks promote less motorized transport and will be the highlighting center, of each residential block, interlocked with scenic bike lanes and footpaths to the many others throughout the vast, natural splendor, of Badya. The Sport Parks will feature in every district and offer a gym, swimming pool, multi-purpose courts and a clubhouse for residents to enjoy. After all, at the heart of Badya is your health and wellbeing. For a healthy community cannot thrive without its healthy folk. There is something for everyone form a professional to an amateur.",
    source: `${BADYA}, p23 - The Parks`,
  },
  introduction: {
    text:
      "• BADYA is the first city developed by Palm Hills in partnership with the government.\n\n• BADYA is located in the heart of the new 6th of October city, in a strategic location that links between old and new October city.",
    source: `${BADYA}, p4 - Introduction`,
  },
  accessRoutes: {
    text: "BADYA is accessible from 4 different routes.",
    source: `${BADYA}, p5 - BADYA Is Central`,
  },
  selfSufficiency: {
    text: [
      "Internationally accredited universities, schools and nurseries",
      "Luxury sports club and championship venues (Biggest sport club in the west)",
      "Green office spaces and cutting edge administration buildings",
      "Urban residential units and inspired landscaping, all interconnected",
      "Open air venues for retail, art, theatre, cinema and performance",
      "Galleries, cafes, roof top restaurants and nightlife",
      "Different types of parks",
      "Living Streets",
    ].join("\n\n"),
    source: `${BADYA}, p8 - Badya is self-sufficient`,
  },
  galleriesNightlife: {
    text: "Galleries, cafes, roof top restaurants and nightlife",
    source: `${BADYA}, p8 - Badya is self-sufficient`,
  },
  openAirVenues: {
    text: "Open air venues for retail, art, theatre, cinema and performance",
    source: `${BADYA}, p8 - Badya is self-sufficient`,
  },
  greenOffices: {
    text: "Green office spaces and cutting edge administration buildings",
    source: `${BADYA}, p8 - Badya is self-sufficient`,
  },
  sportParks: {
    text:
      "The Sport Parks will feature in every district and offer a gym, swimming pool, multi-purpose courts and a clubhouse for residents to enjoy.",
    source: `${BADYA}, p23 - The Parks`,
  },
  sportsClubCore: {
    text:
      "Palm Hills Sports Club in Badya, founded in 2006, is now the largest of its kind in West Cairo. Built on 100 acres in the heart of Badya is your health and wellbeing. So, whether you are a seasoned athlete or a weekend warrior aiming to shed some stones, we have the facilities and the professional trainers to put you on the right path.",
    source: `${BADYA}, p18 - The West’s Biggest Club`,
  },
  sportsClubHorses: {
    text:
      "Another new world to delve into comes from the world-renowned 'Rob Ehrens' who will bring his expertise to run and manage the horse-riding facilities and provide impeccable care to the horses housed there.",
    source: `${BADYA}, p18 - The West’s Biggest Club`,
  },
  cityOfNewWorlds: {
    text: "A CITY OF NEW WORLDS",
    source: `${BADYA}, p1 - Cover`,
  },
  connectivity: {
    text: [
      "BADYA is interconnected by a green spine and main pathway.",
      "The Boulevard will be accessible via each district and zones, following the 5-10-15 principle where you are always:",
      "5 mins away from your daily needs",
      "10 mins away from your weekly needs",
      "15 mins away from your monthly needs",
    ].join("\n\n"),
    source: `${BADYA}, p7 - Inside Connectivity`,
  },
} as const satisfies Record<string, DeveloperParagraph>;

/**
 * Which brochure paragraphs back each spread, and which dossier field they fill when
 * the operator has not written that field. Order is print order.
 */
const SLOT_COPY: Partial<
  Record<StaticSlotKey, { field: string; paragraph: DeveloperParagraph; block?: number }[]>
> = {
  // The introduction's second line is where the city sits; the overview keeps it so the
  // opening pages do not print the same sentence twice.
  overview: [
    { field: "overview_text", paragraph: DEVELOPER_PARAGRAPHS.introduction, block: 1 },
  ],
  // The developer spread carries the company, sourced to its own disclosures. The brochure
  // says almost nothing about Palm Hills, and its "first city" line is their framing, so no
  // brochure paragraph is wired to that page.
  about_developer: [],
  access: [
    { field: "access_routes_note", paragraph: DEVELOPER_PARAGRAPHS.accessRoutes },
    { field: "access_routes_note", paragraph: DEVELOPER_PARAGRAPHS.connectivity },
  ],
  tagline: [{ field: "tagline", paragraph: DEVELOPER_PARAGRAPHS.cityOfNewWorlds }],
  // The sports club belongs on the pools and gym spread, where it prints; the facilities
  // spread carries the amenities paragraph.
  // The facilities position prints the developer's own "BADYA is self-sufficient" page as
  // a plate, and that page already carries the whole inventory. A paragraph here would
  // print the same eight items twice on one page, so the spread has no copy of its own.
  facilities: [],
  pools_gym: [
    { field: "pools_gym_text", paragraph: DEVELOPER_PARAGRAPHS.sportsClubCore },
    { field: "pools_gym_text", paragraph: DEVELOPER_PARAGRAPHS.sportParks },
    { field: "pools_gym_text", paragraph: DEVELOPER_PARAGRAPHS.sportsClubHorses },
  ],
  // The green offices line is one item of the p8 list that prints in full on the overview,
  // so repeating it here would only earn a cross-reference. The Business Park is the spread.
  lounges_coworking: [{ field: "lounges_coworking_text", paragraph: DEVELOPER_PARAGRAPHS.businessPark }],
  // The Core is the entertainment spread's own subject. Printing it under business and
  // dining as well made that page point at itself, so it is printed once, here.
  business_dining: [{ field: "business_park_text", paragraph: DEVELOPER_PARAGRAPHS.businessPark }],
  entertainment: [{ field: "entertainment_area_text", paragraph: DEVELOPER_PARAGRAPHS.core }],
  location: [
    { field: "location_text", paragraph: DEVELOPER_PARAGRAPHS.parks },
    { field: "location_text", paragraph: DEVELOPER_PARAGRAPHS.medical },
  ],
};

/** True when the brochure itself backs this spread. */
export function slotHasDeveloperCopy(key: StaticSlotKey): boolean {
  return Boolean(SLOT_COPY[key]?.length);
}

/**
 * Whether this project may print the paragraphs in this file at all.
 *
 * They are Palm Hills' own sentences about Badya, so they belong to Palm Hills' projects
 * and to nothing else. `applyDeveloperCopy` has always refused them under another
 * developer's name; anything that asks whether a spread has copy has to ask this first,
 * or it answers for a project the copy will never reach.
 */
export function developerCopyApplies(project?: Record<string, unknown> | null): boolean {
  if (!project) return false;
  return isPalmHills(project);
}

export type DeveloperCopyResult = {
  dossier: Record<string, unknown>;
  /** Sources printed under the page, one per paragraph actually used. */
  sources: string[];
};

/**
 * Fills the spread's own field from the brochure only when that field is empty, so
 * the operator's words always win. Paragraphs that share a field are joined by a
 * blank line, which the page draws as separate paragraphs.
 */
export function applyDeveloperCopy(
  dossier: Record<string, unknown>,
  key: StaticSlotKey,
  project?: Record<string, unknown>,
): DeveloperCopyResult {
  const plan = SLOT_COPY[key];
  if (!plan?.length) return { dossier, sources: [] };
  // These are Palm Hills' sentences about Badya. Under another developer they are not ours to print.
  if (project && !isPalmHills(project)) return { dossier, sources: [] };
  const next = { ...dossier };
  const sources: string[] = [];
  const byField = new Map<string, DeveloperParagraph[]>();
  for (const entry of plan) {
    const existing = typeof next[entry.field] === "string" ? String(next[entry.field]).trim() : "";
    if (existing.length > 0) continue;
    const list = byField.get(entry.field) ?? [];
    // One paragraph of a longer passage: the brochure's bullets are separate claims and
    // a spread may only want the one that belongs to it.
    list.push({ ...entry.paragraph, block: entry.block } as DeveloperParagraph & { block?: number });
    byField.set(entry.field, list);
  }
  for (const [field, paragraphs] of byField) {
    next[field] = paragraphs.map((p) => paragraphText(p)).join("\n\n");
    sources.push(...paragraphs.map((p) => p.source));
  }
  return { dossier: next, sources: [...new Set(sources)] };
}

/**
 * These are Palm Hills' own sentences about Badya, so they print for their projects
 * and never under another developer's name.
 *
 * They are still hardcoded, which is the same problem the deleted Moon Heights line
 * had: a sentence in this file cites a brochure page the app cannot check against the
 * file it holds. That line went because Badya's stored brochure has no page 28 text to
 * match it. The rest stay until the dossier can supply them from the stored file, and
 * their pages still need checking against it.
 */
function isPalmHills(project: Record<string, unknown>): boolean {
  return /palm\s*hills/i.test(String(project["developer_name"] ?? ""));
}
