/**
 * Which spreads have something sourced to say.
 *
 * A client copy must not print a page of empty frames or a page whose copy came from
 * the sample. A page prints only when it has at least one image the developer
 * published, or copy that comes from their material - and the operator's own draft
 * still shows every page so they can see what is missing and fill it.
 */
import type { StaticSlotKey } from "@/lib/proposal-sequence";
import { slotHasDeveloperCopy } from "@/lib/developer-copy";

/** The dossier fields each spread draws from: any one of them is enough. */
const SLOT_FIELDS: Record<StaticSlotKey, string[]> = {
  cover: ["project_logo_path"],
  tagline: ["tagline", "tagline_subtitle"],
  overview: ["overview_title", "overview_text", "overview_image_path"],
  location: ["location_text", "location_map_path"],
  facilities: ["facilities_intro", "facilities_image_path"],
  access: ["neighboring_development", "access_roads", "access_routes_note", "entry_points_count"],
  business_dining: ["business_park_text", "fb_outlets", "business_dining_image_path"],
  entertainment: ["entertainment_area_text", "entertainment_outlets", "entertainment_image_path"],
  clubhouse: ["clubhouse_text", "clubhouse_image_path"],
  pools_gym: ["pools_gym_text", "pools_gym_highlights", "pools_gym_image_path"],
  lounges_coworking: ["lounges_coworking_text", "lounges_coworking_image_path"],
  restaurants_cafes: ["restaurants_cafes_text", "restaurants_cafes_image_path"],
  apartments_render: ["apartments_render_caption", "apartments_render_image_path"],
  building_render: ["building_render_caption", "building_render_image_path"],
  interior_intro: ["interior_intro_text", "interior_intro_image_path"],
  interior_features: ["interior_features_text", "interior_features", "interior_features_image_path"],
  branded_apartments: [
    "branded_apartments_title",
    "branded_apartments_text",
    "branded_apartments_features",
    "branded_apartments_image_path",
  ],
  about_developer: ["developer_history", "developer_track_record", "developer_image_path"],
};

function hasContent(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some((item) => hasContent(item));
  if (typeof value === "number") return value !== 0;
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((item) => hasContent(item));
  }
  return false;
}

/**
 * True when the spread has something sourced to print. Asset paths count, because a
 * published image is the developer's own material.
 */
export type SourcedContentExtra = {
  projectLogoPath?: string | null;
  masterPlanPath?: string | null;
  floorPlanPath?: string | null;
  /**
   * Whether this project may print the developer's own brochure paragraphs (see
   * `developerCopyApplies`). Default false: a spread is only backed by that copy when the
   * copy will actually reach the page.
   */
  developerCopy?: boolean;
};

/**
 * True when the spread has something sourced to print. Asset paths count, because a
 * published image is the developer's own material.
 */
export function slotHasSourcedContent(
  key: StaticSlotKey,
  dossier: Record<string, unknown>,
  extra: SourcedContentExtra = {},
): boolean {
  // The cover is structural, not content: it names the buyer, carries the reference and
  // states the validity. It never drops, whatever the dossier holds.
  if (key === "cover") return true;
  // The developer spread prints the company's own record - established, listed, its
  // partnership on this city - which the page supplies from the developer's disclosures.
  // It never depends on brochure copy, so it never drops for want of it.
  if (key === "about_developer") return true;
  // The developer's brochure backs these spreads, so their own paragraph is sourced copy -
  // but only on the developer whose brochure those paragraphs came from. Answering yes for
  // every project is how a spread with a title, one line and an empty image frame shipped
  // in a client copy: the copy it was counting on is refused under another developer's
  // name, so nothing was left to print.
  if (extra.developerCopy && slotHasDeveloperCopy(key)) return true;
  if (key === "overview" && extra.masterPlanPath) return true;
  if (key === "floor_plan" as never) return Boolean(extra.floorPlanPath);
  const fields = SLOT_FIELDS[key] ?? [];
  return fields.some((field) => hasContent(dossier[field]));
}

/**
 * A brochure page whose image did not load must not reach a client as an empty frame.
 * The operator's draft still shows it, so they can see which upload is missing.
 */
export function brochurePageSurvivesClientCopy(
  mode: "client" | "draft",
  hasImage: boolean,
): boolean {
  return mode === "draft" || hasImage;
}
