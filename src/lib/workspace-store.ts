import {
  evaluateDiscountApproval,
  type OfferSnapshotInput,
  type PaymentScheduleRow,
} from "@/lib/offer-engine";
import { withOnlyEnteredFacts } from "@/lib/offer-dossier-facts";
import type { CompanyBranding } from "@/lib/company-branding";
import type { ExtraCost } from "@/lib/offer-extra-costs";
import { LEGACY_PAGE_TYPE_TO_SLOT, type StaticSlotKey } from "@/lib/proposal-sequence";
import { deleteRow, hasServerSession, writesPending } from "@/lib/workspace-write";
import {
  deleteSupabaseStorageAsset,
  getSupabaseClient,
  isSupabaseConfigured,
  resolveSupabaseSignedUrl,
  signInWithSupabaseAuth,
  signOutSupabaseAuth,
  signUpWithSupabaseAuth,
  SUPABASE_PATH_PREFIX,
  uploadSupabaseStorageAsset,
} from "@/lib/supabase";
import {
  fetchWorkspaceFromSupabase,
} from "@/lib/supabase-sync";
import {
  getServerWorkspacePayload,
  isServingFromServer,
  setServerWorkspacePayload,
  workspaceSourceMode,
  workspaceSourceModeFor,
} from "@/lib/workspace-source";

export type AppRole = "admin" | "agent";

export type WorkspaceUser = {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  created_at: string;
};

export type ProjectInvite = {
  id: string;
  email: string;
  role: AppRole;
  invited_by: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
};

export type ProjectLandmark = {
  name: string;
  travelTime: string;
  category?: string;
};

export type DeveloperTrackRecordItem = {
  metric: string;
  label: string;
};

export type RoomDimension = {
  room: string;
  dimensions: string;
};

export type ProposalDossier = {
  /**
   * What this developer charges outside the unit price on every offer in this
   * project (club, parking, maintenance deposit). A new offer starts with these;
   * an offer keeps its own copy from then on.
   */
  standard_extra_costs?: ExtraCost[];
  /**
   * The developer's fees and the company's discount rate for this project. Stored in
   * the same jsonb row as the rest of the dossier; a rate left unset stays null.
   */
  financial_policy?: import("@/lib/offer-financial-policy").FinancialPolicyFields;
  // Page 1 (Cover)
  hotline: string;
  website: string;
  // Page 2 (Tagline)
  tagline: string;
  tagline_subtitle: string;
  // Page 3 (Overview)
  overview_title: string;
  overview_text: string;
  overview_highlights: string[];
  overview_image_path: string | null;
  // Page 4 (Location)
  location_text: string;
  location_map_path: string | null;
  landmarks: ProjectLandmark[];
  // Page 5 (Facilities & amenities opener)
  facilities_intro: string;
  facilities_image_path: string | null;
  // Page 6 (Access - paired with unnumbered master plan)
  neighboring_development: string;
  entry_points_count: number;
  access_roads: string[];
  access_disclaimer: string;
  // Page 7 (Hotel & retail - named hotel brand required)
  hotel_brand: string;
  hotel_rooms: number | null;
  hotel_services: string[];
  retail_outlets: string;
  hotel_image_path: string | null;
  // Page 8 (Business & dining)
  business_park_text: string;
  fb_outlets: string;
  business_dining_image_path: string | null;
  // Page 9 (Entertainment)
  entertainment_area_text: string;
  entertainment_outlets: string;
  entertainment_image_path: string | null;
  // Page 10 (Residential clubhouse)
  clubhouse_text: string;
  clubhouse_image_path: string | null;
  // Page 11 (Pools & gym)
  pools_gym_text: string;
  pools_gym_highlights: string[];
  pools_gym_image_path: string | null;
  // Page 12 (Lounges & coworking)
  lounges_coworking_text: string;
  lounges_coworking_image_path: string | null;
  // Page 13 (Restaurants & cafes)
  restaurants_cafes_text: string;
  restaurants_cafes_image_path: string | null;
  // Page 14 (Residential apartments full-width render)
  apartments_render_caption: string;
  apartments_render_image_path: string | null;
  // Page 15 (Building render front view)
  building_render_caption: string;
  building_render_image_path: string | null;
  // Page 16 (Interior intro)
  interior_intro_text: string;
  interior_intro_image_path: string | null;
  // Page 17 (Interior features)
  interior_features_text: string;
  interior_features: string[];
  interior_features_image_path: string | null;
  // Page 22 (Branded apartments - fixed spread)
  branded_apartments_title: string;
  branded_apartments_text: string;
  branded_apartments_features: string[];
  branded_apartments_image_path: string | null;
  // Page 23 (About the developer)
  developer_history: string;
  developer_track_record: DeveloperTrackRecordItem[];
  developer_image_path: string | null;
};

export type Project = {
  id: string;
  name: string;
  developer_name: string;
  location: string;
  currency: string;
  status: "setup" | "active" | "archived";
  /** Numbered master plan used on Page 18 (Unit on master plan) with building pins. */
  master_plan_path: string | null;
  /** Unnumbered master plan used on Page 6 (Access) without building numbers. */
  unnumbered_master_plan_path?: string | null;
  brochure_pdf_path: string | null;
  /** Developer logo (left half of Cover). */
  logo_path?: string | null;
  /** Project logo (right half of Cover). */
  project_logo_path?: string | null;
  brand_color?: string | null;
  developer_email: string;
  developer_phone: string;
  disclaimer: string;
  /**
   * The admin has said this project's offers are ready to leave the building:
   * the disclaimer and the master-plan pin are required from then on.
   */
  ready_to_send?: boolean;
  proposal_dossier?: ProposalDossier;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type BrochurePage = {
  id: string;
  project_id: string;
  page_number: number;
  image_path: string;
  /** @deprecated Coarse tag kept for backward compatibility; slot_key is authoritative. */
  page_type: "cover" | "overview" | "location" | "amenities" | "renders" | "closing";
  /** Position in the 23-page proposal sequence this page fills (static slots only). */
  slot_key?: StaticSlotKey | null;
  include_in_offer: boolean;
  /** When true, overrides the uploaded brochure image with the structured Studio two-page spread (e.g. fixed Page 22). */
  use_studio_layout?: boolean;
  /**
   * The page's own words, read from the brochure on import. Null or absent means the page
   * has not been read yet (a project imported before the column existed), not that the page
   * is blank.
   */
  text?: string | null;
  created_at: string;
};

function migrateBrochurePageSlot(page: BrochurePage): BrochurePage {
  if (page.slot_key !== undefined) return page;
  return { ...page, slot_key: LEGACY_PAGE_TYPE_TO_SLOT[page.page_type] ?? null };
}

function migrateBrochurePages(pages: BrochurePage[] | undefined): BrochurePage[] {
  if (!Array.isArray(pages)) return [];
  return pages.map(migrateBrochurePageSlot);
}

export type BuildingTypeSpec = {
  floor: string;
  area: number;
  bedrooms: number;
};

export type BuildingType = {
  id: string;
  project_id: string;
  name: string;
  floor_plan_path: string | null;
  specifications: BuildingTypeSpec[];
  terrace_area?: number | null;
  dressing_room?: string;
  bathrooms?: number | null;
  room_dimensions?: RoomDimension[];
  created_at: string;
  updated_at: string;
};

export type Building = {
  id: string;
  project_id: string;
  building_type_id: string | null;
  code: string;
  master_plan_x: number | null;
  master_plan_y: number | null;
  created_at: string;
  updated_at: string;
};

export type Unit = {
  id: string;
  project_id: string;
  building_id: string;
  building_type_id?: string | null;
  floor_plan_path?: string | null;
  code: string;
  floor: string;
  unit_number: string;
  area: number;
  bedrooms: number;
  bathrooms?: number | null;
  terrace_area?: number | null;
  dressing_room?: string;
  room_dimensions?: RoomDimension[];
  finishing: string;
  delivery_period: string;
  status: "available" | "reserved" | "sold";
  list_price: number;
  garage_price: number;
  price_valid_until: string | null;
  maintenance_percent: number;
  maintenance_base: "list_price" | "list_plus_garage" | "plan_price";
  /**
   * The sheet's own label for this unit, such as the "Building Name" column of a
   * developer export. Kept because it is what the sales team calls the unit,
   * even when the building it implies is not a real building.
   */
  source_label?: string | null;
  /** Who stated the maintenance percentage. Null means not recorded yet. */
  maintenance_source?: TermsSource | null;
  maintenance_document?: string | null;
  /**
   * A hold a person set by hand: the date it runs to, the note saying who it is
   * held for (and the offer it came from), and who set it. Never written by the
   * offer path.
   */
  reserved_until?: string | null;
  reservation_note?: string | null;
  reserved_by?: string | null;
  /** Club membership charged outside the unit price, as the price list states it. */
  club_fee?: number | null;
  club_fee_label?: string | null;
  /** The price split the developer states, when the price list splits it. */
  base_price?: number | null;
  finishing_price?: number | null;
  created_at: string;
  updated_at: string;
};

export type ProjectDocumentCategory =
  | "brochure"
  | "master_plan"
  | "floor_plan"
  | "spec_sheet"
  | "contract"
  | "price_list"
  | "other";

export type ProjectDocument = {
  id: string;
  project_id: string;
  name: string;
  category: ProjectDocumentCategory;
  mime_type: string;
  size_bytes: number;
  file_path: string;
  created_at: string;
};

export type TermsSource = "developer_document" | "sales_desk";

export type PlanRecord = {
  id: string;
  project_id: string;
  name: string;
  discount_percent: number;
  start_date: string;
  months_between_installments: number;
  schedule_rows: PaymentScheduleRow[];
  delivery_milestone: string;
  garage_installments: number;
  validity_start: string | null;
  validity_end: string | null;
  applies_to_unit_ids: string[];
  /** Who stated the payment terms. Null means not recorded yet. */
  terms_source?: TermsSource | null;
  /** The developer document the terms came from, when there is one. */
  terms_document?: string | null;
  /** A term the sales desk typed in their own words, printed on the offer as typed. */
  terms_note?: string | null;
  created_at: string;
  updated_at: string;
};

export type OfferStatus = "draft" | "sent" | "accepted" | "expired";
export type ApprovalStatus = "approved" | "pending_approval" | "rejected";

export type AuditLogEntry = {
  id: string;
  actor_id: string;
  actor_email: string;
  action: string;
  entity_type: "offer" | "unit" | "project" | "team" | "settings";
  entity_id: string;
  summary: string;
  created_at: string;
};

export type OfferRecord = {
  id: string;
  project_id: string;
  unit_id: string | null;
  created_by: string;
  offer_number?: string;
  revision?: number;
  parent_offer_id?: string | null;
  client_name: string;
  client_email: string;
  client_phone: string;
  agent_name: string;
  agent_contact: string;
  offer_date: string;
  valid_until: string;
  note: string;
  status?: OfferStatus;
  approval_status?: ApprovalStatus;
  approval_reason?: string;
  approved_by?: string | null;
  snapshot: OfferSnapshotInput;
  created_at: string;
};

export type WorkspaceSettings = {
  companyName: string;
  defaultOfferValidityDays: number;
  theme: "light" | "dark";
  aiModel?: string;
  aiLanguage?: string;
  /**
   * The company's own mark, colours and footer line. Absent means the company has
   * set none, and every document keeps the look it had before branding existed.
   */
  branding?: CompanyBranding;
};

export type WorkspaceData = {
  users: WorkspaceUser[];
  invites: ProjectInvite[];
  projects: Project[];
  brochurePages: BrochurePage[];
  buildingTypes: BuildingType[];
  buildings: Building[];
  projectDocuments?: ProjectDocument[];
  units: Unit[];
  paymentPlans: PlanRecord[];
  offers: OfferRecord[];
  auditLogs?: AuditLogEntry[];
  settings: WorkspaceSettings;
};

const DATA_STORAGE_KEY = "unit-offer-studio:data:v2";
const SESSION_STORAGE_KEY = "unit-offer-studio:session:v2";
const ASSETS_STORAGE_KEY = "unit-offer-studio:assets:v2";

const ADMIN_ID = "user-admin-001";
const AGENT_ID = "user-agent-002";
const SAMPLE_PROJECT_ID = "proj-northline-001";
const SAMPLE_TYPE_2BR_ID = "btype-2br-001";
const SAMPLE_TYPE_3BR_ID = "btype-3br-002";
const SAMPLE_BLDG_A_ID = "bldg-a-001";
const SAMPLE_BLDG_B_ID = "bldg-b-002";

export const SAMPLE_MASTER_PLAN_URL = "/images/master-site-plan.jpg";
export const SAMPLE_FLOOR_PLAN_URL = "/images/apartment-floor-plan.jpg";

function addMonthsIso(startDate: string, months: number): string {
  const source = new Date(`${startDate}T00:00:00.000Z`);
  const targetMonth = source.getUTCMonth() + months;
  const firstDay = new Date(Date.UTC(source.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(
    Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const day = Math.min(source.getUTCDate(), lastDay);
  return new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), day))
    .toISOString()
    .slice(0, 10);
}

export function templateDossierContent(project: {
  name: string;
  developer_name?: string;
  location?: string;
  developer_phone?: string;
  developer_email?: string;
  disclaimer?: string;
}): ProposalDossier {
  const projectName = project.name || "The Development";
  const devName = project.developer_name || projectName;
  const locationName = project.location || "Prime Urban District";
  const hotelBrand = "Vespera Grand Hotel & Residences";

  // The template below is a shape, not content: every string it carries is a
  // claim the admin has not made yet, so it is blanked and the document states the
  // gap. Only the project's own record supplies a value.
  return {
    hotline: project.developer_phone || "19840",
    website: "www.northline-developments.example",
    tagline: `Elevated Waterfront Living in ${locationName}`,
    tagline_subtitle: `${projectName} · Architecture, Hospitality & Calm Courtyards`,
    overview_title: `A Complete Mixed-Use Sanctuary in ${locationName}`,
    overview_text: `${projectName} brings together low-rise residential buildings, landscaped courtyard promenades, a signature hospitality hub, and curated retail in one walkable master plan designed by ${devName}.`,
    overview_highlights: [
      "78% landscaped open spaces, water features & shaded pedestrian walkways",
      "Direct underground resident parking & dedicated service cores",
      "Integrated mixed-use destination with hospitality, offices & dining",
    ],
    overview_image_path: null,
    location_text: `Positioned at the heart of ${locationName}, ${projectName} connects directly to primary arterial highways while preserving quiet interior residential zones.`,
    location_map_path: null,
    landmarks: [
      { name: "International Airport", travelTime: "18 min", category: "Airport" },
      { name: "Central Business District", travelTime: "12 min", category: "Business" },
      { name: "Harbor Grand Mall", travelTime: "7 min", category: "Retail" },
      { name: "Waterfront Cultural Promenade", travelTime: "5 min", category: "Attraction" },
    ],
    facilities_intro:
      "Every residential cluster opens onto shaded courtyards, wellness loops, hospitality privileges, and daily convenience venues just steps from your lobby.",
    facilities_image_path: null,
    neighboring_development:
      "Adjacent to the West Harbor Civic Park and Marina Boulevard linear gardens.",
    entry_points_count: 4,
    access_roads: [
      "Gate 1 & Gate 2 — Direct access to Harbor Boulevard (North Axis)",
      "Gate 3 — East Ring Expressway residential arrival lane",
      "Gate 4 — Dedicated Hospitality & Retail service entry (South Avenue)",
    ],
    access_disclaimer:
      project.disclaimer ||
      "Master plan layout, entry gates, and neighboring road alignments are illustrative and subject to final municipal approvals.",
    hotel_brand: hotelBrand,
    hotel_rooms: 220,
    hotel_services: [
      "24/7 Concierge, valet parking & private residence check-in",
      "In-residence dining, housekeeping & laundry services",
      "Preferential resident access to ballroom, spa & meeting suites",
    ],
    retail_outlets:
      "Curated ground-floor boutique retail promenade featuring flagship fashion, specialty pharmacy, gourmet grocer, and banking services.",
    hotel_image_path: null,
    business_park_text:
      "Grade-A boutique commercial buildings positioned along the outer perimeter with separate visitor parking and executive lobby access.",
    fb_outlets:
      "Signature waterfront restaurants, artisan bakeries, all-day bistros, and specialty coffee terraces.",
    business_dining_image_path: null,
    entertainment_area_text:
      "A vibrant family entertainment pavilion combining open-air amphitheater seating, boutique cinema screens, and supervised children's discovery zones.",
    entertainment_outlets:
      "4-screen boutique cinema, interactive kids' discovery club, and seasonal cultural plaza.",
    entertainment_image_path: null,
    clubhouse_text:
      "Exclusively reserved for apartment residents and their guests, the Residential Clubhouse anchors the private residential zone with resort-grade wellness and social lounges.",
    clubhouse_image_path: null,
    pools_gym_text:
      "Heated lap pool, sunken leisure deck, dedicated ladies' & family plunge zones, and a sunlit Technogym fitness & Pilates studio.",
    pools_gym_highlights: [
      "25m temperature-controlled lap pool & sun loungers",
      "Panoramic strength, cardio & yoga studio",
      "Sauna, steam suites & recovery lounges",
    ],
    pools_gym_image_path: null,
    lounges_coworking_text:
      "Quiet acoustic focus pods, bookable boardrooms, private reading library, and sunlit resident lounges overlooking the central courtyard.",
    lounges_coworking_image_path: null,
    restaurants_cafes_text:
      "Private clubhouse dining room, poolside juice bar, and artisan espresso terrace reserved for residents.",
    restaurants_cafes_image_path: null,
    apartments_render_caption:
      "Low-density stepped residential terraces crafted to maximize cross-ventilation and courtyard vistas.",
    apartments_render_image_path: null,
    building_render_caption:
      "Front architectural elevation featuring warm limestone cladding, bronze louvers, and deep shaded balconies.",
    building_render_image_path: null,
    interior_intro_text:
      "Thoughtfully proportioned residences where generous floor-to-ceiling glazing brings calm courtyard greenery inside.",
    interior_intro_image_path: null,
    interior_features_text:
      "Clean architectural lines, abundant natural light, open-plan living volumes, and warm natural wooden elements throughout every residence.",
    interior_features: [
      "Clean architectural lines with recessed linear lighting",
      "Expansive natural light via double-glazed floor-to-ceiling openings",
      "Open-plan living & dining layout flowing onto deep terraces",
      "Natural European oak wood flooring, fluted timber paneling & stone counters",
    ],
    interior_features_image_path: null,
    branded_apartments_title: `${hotelBrand} Serviced Residences`,
    branded_apartments_text: `Managed in partnership with ${hotelBrand}, the branded apartments combine private residential ownership with five-star hospitality management, seamless lock-and-leave convenience, and dedicated concierge privileges.`,
    branded_apartments_features: [
      `Direct hospitality operations by ${hotelBrand}`,
      "À-la-carte housekeeping, maintenance & airport chauffeur transfers",
      "Optional managed rental program with transparent owner statements",
      "Priority reservations across all hotel dining, spa & wellness venues",
    ],
    branded_apartments_image_path: null,
    developer_history: `${devName} has shaped landmark mixed-use communities for over two decades, pairing disciplined engineering delivery with enduring architectural craftsmanship.`,
    developer_track_record: [
      { metric: "22+", label: "Years of development track record" },
      { metric: "14", label: "Completed master-planned communities" },
      { metric: "18,500+", label: "Homes & commercial units delivered" },
      { metric: "98%", label: "On-schedule handover record" },
    ],
    developer_image_path: null,
  } as ProposalDossier;
}

export function createDefaultProposalDossier(project: {
  name: string;
  developer_name?: string;
  location?: string;
  developer_phone?: string;
  developer_email?: string;
  disclaimer?: string;
}): ProposalDossier {
  // A new project starts empty. The template below is a shape, not content: it is
  // kept only so the build can recognise the copy that older projects were seeded
  // with, and never printed.
  return withOnlyEnteredFacts(templateDossierContent(project), {
    hotline: project.developer_phone?.trim() || "",
  });
}

function mergeProposalDossier(
  project: Project,
  existing?: Partial<ProposalDossier>,
): ProposalDossier {
  const defaults = createDefaultProposalDossier(project);
  if (!existing) return defaults;
  return {
    ...defaults,
    ...existing,
    overview_highlights: existing.overview_highlights?.length
      ? existing.overview_highlights
      : defaults.overview_highlights,
    landmarks: existing.landmarks?.length ? existing.landmarks : defaults.landmarks,
    access_roads: existing.access_roads?.length ? existing.access_roads : defaults.access_roads,
    hotel_services: existing.hotel_services?.length
      ? existing.hotel_services
      : defaults.hotel_services,
    pools_gym_highlights: existing.pools_gym_highlights?.length
      ? existing.pools_gym_highlights
      : defaults.pools_gym_highlights,
    interior_features: existing.interior_features?.length
      ? existing.interior_features
      : defaults.interior_features,
    branded_apartments_features: existing.branded_apartments_features?.length
      ? existing.branded_apartments_features
      : defaults.branded_apartments_features,
    developer_track_record: existing.developer_track_record?.length
      ? existing.developer_track_record
      : defaults.developer_track_record,
  };
}

function createSeedData(): WorkspaceData {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const validUntilDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  const nextYear = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

  const sampleProject: Project = {
    id: SAMPLE_PROJECT_ID,
    name: "Northline Residences",
    developer_name: "Northline Urban Developments",
    location: "West Harbor District",
    currency: "USD",
    status: "active",
    master_plan_path: SAMPLE_MASTER_PLAN_URL,
    unnumbered_master_plan_path: SAMPLE_MASTER_PLAN_URL,
    brochure_pdf_path: null,
    logo_path: null,
    project_logo_path: null,
    brand_color: "#1A3C34",
    developer_email: "sales@northline-residences.example",
    developer_phone: "+1 555 0148",
    disclaimer:
      "All prices, unit availability, specifications, and installment schedules shown in this proposal are subject to final reservation agreement and developer confirmation.",
    created_by: ADMIN_ID,
    created_at: now,
    updated_at: now,
  };
  sampleProject.proposal_dossier = createDefaultProposalDossier(sampleProject);

  const sampleBuildingA: Building = {
    id: SAMPLE_BLDG_A_ID,
    project_id: SAMPLE_PROJECT_ID,
    building_type_id: SAMPLE_TYPE_2BR_ID,
    code: "A",
    master_plan_x: 35,
    master_plan_y: 44,
    created_at: now,
    updated_at: now,
  };

  const sampleBuildingB: Building = {
    id: SAMPLE_BLDG_B_ID,
    project_id: SAMPLE_PROJECT_ID,
    building_type_id: SAMPLE_TYPE_3BR_ID,
    code: "B",
    master_plan_x: 73,
    master_plan_y: 38,
    created_at: now,
    updated_at: now,
  };

  const sampleType2BR: BuildingType = {
    id: SAMPLE_TYPE_2BR_ID,
    project_id: SAMPLE_PROJECT_ID,
    name: "2-Bedroom Courtyard Residence",
    floor_plan_path: SAMPLE_FLOOR_PLAN_URL,
    specifications: [{ floor: "Typical (Floors 2–8)", area: 84, bedrooms: 2 }],
    terrace_area: 12,
    dressing_room: "Walk-in dressing suite (6.2 m²)",
    bathrooms: 2,
    room_dimensions: [
      { room: "Living & Dining", dimensions: "6.2 × 4.1 m" },
      { room: "Primary Bedroom", dimensions: "4.4 × 3.7 m" },
      { room: "Bedroom 2", dimensions: "3.8 × 3.3 m" },
      { room: "Kitchen", dimensions: "3.2 × 2.7 m" },
      { room: "Terrace", dimensions: "4.8 × 2.5 m" },
    ],
    created_at: now,
    updated_at: now,
  };

  const sampleType3BR: BuildingType = {
    id: SAMPLE_TYPE_3BR_ID,
    project_id: SAMPLE_PROJECT_ID,
    name: "3-Bedroom Corner Suite",
    floor_plan_path: SAMPLE_FLOOR_PLAN_URL,
    specifications: [{ floor: "Typical (Floors 2–6)", area: 118, bedrooms: 3 }],
    terrace_area: 18,
    dressing_room: "Master walk-in closet (8.4 m²)",
    bathrooms: 3,
    room_dimensions: [
      { room: "Living & Dining", dimensions: "7.4 × 4.6 m" },
      { room: "Primary Bedroom", dimensions: "4.8 × 4.0 m" },
      { room: "Bedroom 2", dimensions: "4.0 × 3.5 m" },
      { room: "Bedroom 3", dimensions: "3.8 × 3.4 m" },
      { room: "Kitchen", dimensions: "3.8 × 2.9 m" },
      { room: "Corner Terrace", dimensions: "6.0 × 3.0 m" },
    ],
    created_at: now,
    updated_at: now,
  };

  const sampleUnitA703: Unit = {
    id: "unit-a0703",
    project_id: SAMPLE_PROJECT_ID,
    building_id: SAMPLE_BLDG_A_ID,
    code: "A-07-03",
    floor: "7",
    unit_number: "03",
    area: 84,
    bedrooms: 2,
    bathrooms: 2,
    terrace_area: 12,
    dressing_room: "Walk-in dressing suite (6.2 m²)",
    finishing: "Turnkey",
    delivery_period: "Q4 2027",
    status: "available",
    list_price: 248000,
    garage_price: 18000,
    price_valid_until: nextYear,
    maintenance_percent: 5,
    maintenance_base: "list_plus_garage",
    created_at: now,
    updated_at: now,
  };

  const samplePlanStandard: PlanRecord = {
    id: "plan-standard-001",
    project_id: SAMPLE_PROJECT_ID,
    name: "Standard Construction Plan",
    discount_percent: 5,
    start_date: today,
    months_between_installments: 3,
    schedule_rows: [
      {
        label: "Down payment",
        percentage: 15,
        installments: 1,
        remainder: false,
        deliveryMilestone: false,
      },
      {
        label: "Quarterly installment",
        percentage: null,
        installments: 6,
        remainder: true,
        deliveryMilestone: false,
      },
      {
        label: "Handover milestone",
        percentage: 25,
        installments: 1,
        remainder: false,
        deliveryMilestone: true,
      },
    ],
    delivery_milestone: "Handover milestone",
    garage_installments: 2,
    validity_start: today,
    validity_end: nextYear,
    applies_to_unit_ids: [],
    created_at: now,
    updated_at: now,
  };

  const samplePlanCash: PlanRecord = {
    id: "plan-cash-002",
    project_id: SAMPLE_PROJECT_ID,
    name: "Accelerated Cash Advantage",
    discount_percent: 12,
    start_date: today,
    months_between_installments: 1,
    schedule_rows: [
      {
        label: "Contract signing",
        percentage: 70,
        installments: 1,
        remainder: false,
        deliveryMilestone: false,
      },
      {
        label: "Handover settlement",
        percentage: 30,
        installments: 1,
        remainder: false,
        deliveryMilestone: true,
      },
    ],
    delivery_milestone: "Handover settlement",
    garage_installments: 1,
    validity_start: today,
    validity_end: nextYear,
    applies_to_unit_ids: [],
    created_at: now,
    updated_at: now,
  };

  const sampleOffer: OfferRecord = {
    id: "offer-sample-001",
    project_id: SAMPLE_PROJECT_ID,
    unit_id: sampleUnitA703.id,
    created_by: ADMIN_ID,
    client_name: "Claire Bennett",
    client_email: "claire.bennett@example.com",
    client_phone: "+1 555 0194",
    agent_name: "Elena Rostova",
    agent_contact: "elena@northline-residences.example",
    offer_date: today,
    valid_until: validUntilDate,
    status: "sent",
    note: "South-facing courtyard view with underground parking bay included in schedule.",
    snapshot: {
      fullProposal: true,
      project: { ...sampleProject },
      unit: {
        id: sampleUnitA703.id,
        code: sampleUnitA703.code,
        floor: sampleUnitA703.floor,
        unitNumber: sampleUnitA703.unit_number,
        area: sampleUnitA703.area,
        bedrooms: sampleUnitA703.bedrooms,
        finishing: sampleUnitA703.finishing,
        deliveryPeriod: sampleUnitA703.delivery_period,
        status: sampleUnitA703.status,
        listPrice: sampleUnitA703.list_price,
        garagePrice: sampleUnitA703.garage_price,
        priceValidUntil: sampleUnitA703.price_valid_until,
        maintenancePercent: sampleUnitA703.maintenance_percent,
        maintenanceBase: sampleUnitA703.maintenance_base,
      },
      building: {
        id: sampleBuildingA.id,
        code: sampleBuildingA.code,
        master_plan_x: sampleBuildingA.master_plan_x,
        master_plan_y: sampleBuildingA.master_plan_y,
      },
      buildingType: { ...sampleType2BR },
      includedBrochurePages: [],
      plans: [
        {
          plan: {
            name: samplePlanStandard.name,
            discountPercent: samplePlanStandard.discount_percent,
            startDate: samplePlanStandard.start_date,
            monthsBetweenInstallments: samplePlanStandard.months_between_installments,
            scheduleRows: samplePlanStandard.schedule_rows,
            garageInstallments: samplePlanStandard.garage_installments,
            validityStart: samplePlanStandard.validity_start,
            validityEnd: samplePlanStandard.validity_end,
          },
          calculation: {
            planPrice: 235600,
            garagePrice: 18000,
            maintenanceAmount: 13300,
            installments: [
              {
                number: 1,
                label: "Down payment",
                date: today,
                percentage: 15,
                amount: 35340,
                garageAmount: 9000,
                totalAmount: 44340,
                deliveryMilestone: false,
              },
              {
                number: 2,
                label: "Quarterly installment 1/6",
                date: addMonthsIso(today, 3),
                percentage: 10,
                amount: 23560,
                garageAmount: 9000,
                totalAmount: 32560,
                deliveryMilestone: false,
              },
              {
                number: 3,
                label: "Quarterly installment 2/6",
                date: addMonthsIso(today, 6),
                percentage: 10,
                amount: 23560,
                garageAmount: 0,
                totalAmount: 23560,
                deliveryMilestone: false,
              },
              {
                number: 4,
                label: "Quarterly installment 3/6",
                date: addMonthsIso(today, 9),
                percentage: 10,
                amount: 23560,
                garageAmount: 0,
                totalAmount: 23560,
                deliveryMilestone: false,
              },
              {
                number: 5,
                label: "Quarterly installment 4/6",
                date: addMonthsIso(today, 12),
                percentage: 10,
                amount: 23560,
                garageAmount: 0,
                totalAmount: 23560,
                deliveryMilestone: false,
              },
              {
                number: 6,
                label: "Quarterly installment 5/6",
                date: addMonthsIso(today, 15),
                percentage: 10,
                amount: 23560,
                garageAmount: 0,
                totalAmount: 23560,
                deliveryMilestone: false,
              },
              {
                number: 7,
                label: "Quarterly installment 6/6",
                date: addMonthsIso(today, 18),
                percentage: 10,
                amount: 23560,
                garageAmount: 0,
                totalAmount: 23560,
                deliveryMilestone: false,
              },
              {
                number: 8,
                label: "Handover milestone",
                date: addMonthsIso(today, 21),
                percentage: 25,
                amount: 58900,
                garageAmount: 0,
                totalAmount: 58900,
                deliveryMilestone: true,
              },
            ],
          },
        },
        {
          plan: {
            name: samplePlanCash.name,
            discountPercent: samplePlanCash.discount_percent,
            startDate: samplePlanCash.start_date,
            monthsBetweenInstallments: samplePlanCash.months_between_installments,
            scheduleRows: samplePlanCash.schedule_rows,
            garageInstallments: samplePlanCash.garage_installments,
            validityStart: samplePlanCash.validity_start,
            validityEnd: samplePlanCash.validity_end,
          },
          calculation: {
            planPrice: 218240,
            garagePrice: 18000,
            maintenanceAmount: 13300,
            installments: [
              {
                number: 1,
                label: "Contract signing",
                date: today,
                percentage: 70,
                amount: 152768,
                garageAmount: 18000,
                totalAmount: 170768,
                deliveryMilestone: false,
              },
              {
                number: 2,
                label: "Handover settlement",
                date: addMonthsIso(today, 1),
                percentage: 30,
                amount: 65472,
                garageAmount: 0,
                totalAmount: 65472,
                deliveryMilestone: true,
              },
            ],
          },
        },
      ],
    },
    created_at: now,
  };

  return {
    users: [
      {
        id: ADMIN_ID,
        email: "admin@unitoffer.studio",
        name: "Workspace Admin",
        role: "admin",
        created_at: now,
      },
      {
        id: AGENT_ID,
        email: "elena@unitoffer.studio",
        name: "Elena Rostova",
        role: "agent",
        created_at: now,
      },
    ],
    invites: [
      {
        id: "invite-sample-001",
        email: "marcus.chen@unitoffer.studio",
        role: "agent",
        invited_by: ADMIN_ID,
        created_at: now,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        accepted_at: null,
      },
    ],
    projects: [sampleProject],
    brochurePages: [],
    buildingTypes: [sampleType2BR, sampleType3BR],
    buildings: [sampleBuildingA, sampleBuildingB],
    units: [
      sampleUnitA703,
      {
        id: "unit-a0801",
        project_id: SAMPLE_PROJECT_ID,
        building_id: SAMPLE_BLDG_A_ID,
        code: "A-08-01",
        floor: "8",
        unit_number: "01",
        area: 92,
        bedrooms: 2,
        finishing: "Turnkey",
        delivery_period: "Q4 2027",
        status: "available",
        list_price: 274000,
        garage_price: 18000,
        price_valid_until: nextYear,
        maintenance_percent: 5,
        maintenance_base: "list_plus_garage",
        created_at: now,
        updated_at: now,
      },
      {
        id: "unit-b0402",
        project_id: SAMPLE_PROJECT_ID,
        building_id: SAMPLE_BLDG_B_ID,
        code: "B-04-02",
        floor: "4",
        unit_number: "02",
        area: 118,
        bedrooms: 3,
        finishing: "Semi-finished",
        delivery_period: "Q2 2028",
        status: "reserved",
        list_price: 332000,
        garage_price: 20000,
        price_valid_until: nextYear,
        maintenance_percent: 5,
        maintenance_base: "list_plus_garage",
        created_at: now,
        updated_at: now,
      },
      {
        id: "unit-b0604",
        project_id: SAMPLE_PROJECT_ID,
        building_id: SAMPLE_BLDG_B_ID,
        code: "B-06-04",
        floor: "6",
        unit_number: "04",
        area: 118,
        bedrooms: 3,
        finishing: "Turnkey",
        delivery_period: "Q2 2028",
        status: "available",
        list_price: 356000,
        garage_price: 20000,
        price_valid_until: nextYear,
        maintenance_percent: 5,
        maintenance_base: "list_plus_garage",
        created_at: now,
        updated_at: now,
      },
    ],
    paymentPlans: [samplePlanStandard, samplePlanCash],
    projectDocuments: [],
    offers: [sampleOffer],
    settings: {
      companyName: "Unit Offer Studio",
      defaultOfferValidityDays: 14,
      theme: "light",
      aiModel: "openai/gpt-4o-mini",
      aiLanguage: "English",
    },
  };
}

function migrateProjects(projects: Project[] | undefined): Project[] {
  if (!Array.isArray(projects)) return [];
  return projects.map((project) => ({
    ...project,
    unnumbered_master_plan_path:
      project.unnumbered_master_plan_path !== undefined
        ? project.unnumbered_master_plan_path
        : project.master_plan_path,
    project_logo_path: project.project_logo_path ?? null,
    proposal_dossier: mergeProposalDossier(project, project.proposal_dossier),
  }));
}

let memoryData: WorkspaceData | null = null;
let memoryUserId: string | null = null;
const memoryAssets = new Map<string, string>();
const listeners = new Set<(kind: WorkspaceChangeKind) => void>();

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readData(): WorkspaceData {
  // Server rows win for the session once they are loaded. With the flag off,
  // which is the default, this is always null and the local path below runs
  // exactly as it did before.
  const server = getServerWorkspacePayload();
  if (server) {
    return {
      ...server,
      projects: migrateProjects(server.projects),
      brochurePages: migrateBrochurePages(server.brochurePages),
      projectDocuments: Array.isArray(server.projectDocuments) ? server.projectDocuments : [],
    };
  }
  if (canUseStorage()) {
    try {
      const raw = window.localStorage.getItem(DATA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WorkspaceData;
        return {
          ...parsed,
          projects: migrateProjects(parsed.projects),
          brochurePages: migrateBrochurePages(parsed.brochurePages),
          projectDocuments: Array.isArray(parsed.projectDocuments) ? parsed.projectDocuments : [],
        };
      }
    } catch {
      // fall back to fresh seed
    }
    const seed = createSeedData();
    writeData(seed);
    return seed;
  }
  if (!memoryData) {
    memoryData = createSeedData();
  }
  return {
    ...memoryData,
    projects: migrateProjects(memoryData.projects),
    brochurePages: migrateBrochurePages(memoryData.brochurePages),
    projectDocuments: Array.isArray(memoryData.projectDocuments) ? memoryData.projectDocuments : [],
  };
}

function writeData(data: WorkspaceData): void {
  memoryData = data;
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota errors
    }
  }
  emitChange();
}

function readCurrentUserId(): string | null {
  if (canUseStorage()) {
    try {
      return window.localStorage.getItem(SESSION_STORAGE_KEY);
    } catch {
      return memoryUserId;
    }
  }
  return memoryUserId;
}

function writeCurrentUserId(userId: string | null): void {
  memoryUserId = userId;
  if (canUseStorage()) {
    try {
      if (userId) window.localStorage.setItem(SESSION_STORAGE_KEY, userId);
      else window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  emitChange();
}

const ASSET_DB_NAME = "unit-offer-studio-assets";
const ASSET_STORE_NAME = "assets";

function openAssetDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(ASSET_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ASSET_STORE_NAME)) {
          db.createObjectStore(ASSET_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIndexedDbAsset(path: string, url: string): Promise<void> {
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).put(url, path);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function readIndexedDbAsset(path: string): Promise<string | null> {
  const db = await openAssetDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, "readonly");
      const req = tx.objectStore(ASSET_STORE_NAME).get(path);
      req.onsuccess = () => {
        const result = typeof req.result === "string" ? req.result : null;
        db.close();
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function clearIndexedDbAssets(): Promise<void> {
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteIndexedDbAsset(path: string): Promise<void> {
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).delete(path);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function readAllIndexedDbAssets(): Promise<Record<string, string>> {
  const db = await openAssetDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, "readonly");
      const store = tx.objectStore(ASSET_STORE_NAME);
      const out: Record<string, string> = {};
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === "string" && typeof cursor.value === "string") {
            out[cursor.key] = cursor.value;
          }
          cursor.continue();
        } else {
          db.close();
          resolve(out);
        }
      };
      cursorReq.onerror = () => {
        db.close();
        resolve({});
      };
    } catch {
      db.close();
      resolve({});
    }
  });
}

function readAssetMap(): Map<string, string> {
  if (canUseStorage()) {
    try {
      const raw = window.localStorage.getItem(ASSETS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        for (const [k, v] of Object.entries(parsed)) {
          memoryAssets.set(k, v);
        }
      }
    } catch {
      // ignore
    }
  }
  return memoryAssets;
}

function syncLocalStorageAssets() {
  if (!canUseStorage()) return;
  try {
    const record: Record<string, string> = {};
    for (const [k, v] of memoryAssets.entries()) {
      record[k] = v;
    }
    window.localStorage.setItem(ASSETS_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // IndexedDB holds large binary/PDF assets when localStorage quota is exceeded
  }
}

async function writeAsset(path: string, url: string): Promise<void> {
  memoryAssets.set(path, url);
  await writeIndexedDbAsset(path, url);
  syncLocalStorageAssets();
}

function collectProjectRecordAssets(project: Record<string, unknown> | undefined): string[] {
  if (!project) return [];
  const paths: string[] = [];
  for (const key of [
    "master_plan_path",
    "unnumbered_master_plan_path",
    "brochure_pdf_path",
    "logo_path",
    "project_logo_path",
  ]) {
    const val = project[key];
    if (typeof val === "string" && val) paths.push(val);
  }
  const dossier = project["proposal_dossier"];
  if (dossier && typeof dossier === "object") {
    for (const val of Object.values(dossier as Record<string, unknown>)) {
      if (typeof val === "string" && val.startsWith("local://")) paths.push(val);
    }
  }
  return paths;
}

function isAssetReferenced(data: WorkspaceData, path: string): boolean {
  if (
    data.projects.some((p) =>
      collectProjectRecordAssets(p as unknown as Record<string, unknown>).includes(path),
    )
  ) {
    return true;
  }
  if (data.buildingTypes.some((t) => t.floor_plan_path === path)) return true;
  if (data.units.some((u) => u.floor_plan_path === path)) return true;
  if (data.brochurePages.some((p) => p.image_path === path)) return true;
  if ((data.projectDocuments ?? []).some((d) => d.file_path === path)) return true;
  if (
    data.offers.some((o) => {
      if (collectProjectRecordAssets(o.snapshot.project).includes(path)) return true;
      const typeFloor = o.snapshot.buildingType?.["floor_plan_path"];
      if (typeFloor === path) return true;
      return o.snapshot.includedBrochurePages.some((pg) => pg["image_path"] === path);
    })
  ) {
    return true;
  }
  return false;
}

function pruneUnreferencedAssets(
  data: WorkspaceData,
  candidatePaths: Array<string | null | undefined>,
) {
  for (const path of candidatePaths) {
    if (!path) continue;
    if (path.startsWith(SUPABASE_PATH_PREFIX)) {
      if (!isAssetReferenced(data, path)) {
        void deleteSupabaseStorageAsset(path);
      }
      continue;
    }
    if (!path.startsWith("local://")) continue;
    if (!isAssetReferenced(data, path)) {
      memoryAssets.delete(path);
      syncLocalStorageAssets();
      void deleteIndexedDbAsset(path);
    }
  }
}

/**
 * What caused a store change.
 *
 * "hydration" means the change came from the database itself. That distinction is
 * load bearing: the root subscriber invalidates the router on every change, and
 * the router's loader hydrates, so a hydration-driven change that invalidated the
 * router would hydrate again, forever. It was 33 batches in ten seconds on the
 * live build and the sign-in button never left "Please wait".
 */
export type WorkspaceChangeKind = "hydration" | "user";

function emitChange(kind: WorkspaceChangeKind = "user"): void {
  for (const listener of listeners) {
    try {
      listener(kind);
    } catch {
      // ignore listener errors
    }
  }
}

/**
 * Whether a change should make the router re-run its loaders. Hydration must
 * never ask for itself again; a person's edit must still refresh the page data.
 */
export function changeShouldRefreshRoute(kind: WorkspaceChangeKind): boolean {
  return kind !== "hydration";
}

export function subscribeWorkspace(
  listener: (kind: WorkspaceChangeKind) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCurrentUser(): WorkspaceUser | null {
  const userId = readCurrentUserId();
  if (!userId) return null;
  const data = readData();
  return data.users.find((u) => u.id === userId) ?? null;
}

export function signInWithEmail(email: string, password: string): WorkspaceUser {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 8) {
    throw new Error("Enter a valid email and a password of at least 8 characters.");
  }
  const data = readData();
  let user = data.users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!user) {
    // Check if invited
    const invite = data.invites.find(
      (inv) =>
        inv.email.toLowerCase() === cleanEmail &&
        inv.accepted_at === null &&
        inv.expires_at > new Date().toISOString(),
    );
    const assignedRole: AppRole = invite
      ? invite.role
      : data.users.length === 0
        ? "admin"
        : "agent";
    user = {
      id: crypto.randomUUID(),
      email: cleanEmail,
      name: cleanEmail.split("@")[0] ?? "Team Member",
      role: assignedRole,
      created_at: new Date().toISOString(),
    };
    data.users.push(user);
    if (invite) {
      invite.accepted_at = new Date().toISOString();
    }
    writeData(data);
  }
  writeCurrentUserId(user.id);
  return user;
}

export function signUpWithEmail(email: string, password: string, name?: string): WorkspaceUser {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 8) {
    throw new Error("Enter a valid email and a password of at least 8 characters.");
  }
  const data = readData();
  const existing = data.users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (existing) {
    throw new Error("An account with this email already exists. Sign in instead.");
  }

  const invite = data.invites.find(
    (inv) =>
      inv.email.toLowerCase() === cleanEmail &&
      inv.accepted_at === null &&
      inv.expires_at > new Date().toISOString(),
  );
  const role: AppRole = invite ? invite.role : data.users.length === 0 ? "admin" : "agent";
  const user: WorkspaceUser = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    name: name?.trim() || (cleanEmail.split("@")[0] ?? "User"),
    role,
    created_at: new Date().toISOString(),
  };
  data.users.push(user);
  if (invite) {
    invite.accepted_at = new Date().toISOString();
  }
  writeData(data);
  writeCurrentUserId(user.id);
  return user;
}

export function signInAsDemo(role: AppRole = "admin"): WorkspaceUser {
  const data = readData();
  let user = data.users.find((u) => u.role === role);
  if (!user) {
    user = {
      id: role === "admin" ? ADMIN_ID : AGENT_ID,
      email: role === "admin" ? "admin@unitoffer.studio" : "elena@unitoffer.studio",
      name: role === "admin" ? "Workspace Admin" : "Elena Rostova",
      role,
      created_at: new Date().toISOString(),
    };
    data.users.push(user);
    writeData(data);
  }
  writeCurrentUserId(user.id);
  return user;
}

export function signOutWorkspace(): void {
  writeCurrentUserId(null);
  resetHydrationState();
}

/**
 * Make the server rows the source of truth for this session. Nothing is written
 * to localStorage: the browser copy stays as it was, so turning the flag off
 * again puts the workspace back exactly where it was.
 */
export function applyServerWorkspace(data: WorkspaceData): void {
  setServerWorkspacePayload(data);
  recordHydrationStep("applied", data);
  emitChange("hydration");
}

/**
 * What hydration actually did, in counts, so a wrong screen can be told apart
 * from a wrong fetch without guessing. Read it in the browser console with
 * `__uosWorkspaceDebug()`; it is also logged when ?debugStore=1 is in the URL.
 */
export type WorkspaceCounts = {
  projects: number;
  units: number;
  buildings: number;
  buildingTypes: number;
  brochurePages: number;
  offers: number;
};

export type HydrationTrace = {
  at: string;
  mode?: string;
  signedIn?: boolean;
  fetched?: WorkspaceCounts;
  applied?: WorkspaceCounts;
  read?: WorkspaceCounts;
  failed?: string;
};

let hydrationTrace: HydrationTrace[] = [];

export function countsOf(data: Partial<WorkspaceData> | null | undefined): WorkspaceCounts {
  return {
    projects: data?.projects?.length ?? 0,
    units: data?.units?.length ?? 0,
    buildings: data?.buildings?.length ?? 0,
    buildingTypes: data?.buildingTypes?.length ?? 0,
    brochurePages: data?.brochurePages?.length ?? 0,
    offers: data?.offers?.length ?? 0,
  };
}

function debugEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (new URLSearchParams(window.location.search).get("debugStore") === "1") return true;
    return window.localStorage.getItem("uos:debug") === "1";
  } catch {
    return false;
  }
}

function recordHydrationStep(
  step: "fetched" | "applied",
  data: Partial<WorkspaceData> | null,
  extra: Partial<HydrationTrace> = {},
): void {
  const entry: HydrationTrace = { at: new Date().toISOString(), ...extra };
  entry[step] = countsOf(data);
  if (step === "applied") entry.read = countsOf(readData());
  hydrationTrace = [...hydrationTrace.slice(-9), entry];
  if (debugEnabled() && typeof console !== "undefined") {
    console.info(`[workspace] hydration ${step}`, entry[step], entry);
  }
}

export { isServingFromServer };

export function getHydrationTrace(): HydrationTrace[] {
  return hydrationTrace;
}

// A wrong screen has two possible causes and they look identical from outside:
// rows that never reached the store, or a view that read before they did. This
// hook answers which one, from the browser console, with counts.
if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>)["__uosWorkspaceDebug"] = () => ({
    servingFromServer: isServingFromServer(),
    hydrated: hydratedThisSession,
    trace: getHydrationTrace(),
    readNow: countsOf(readData()),
    localCopy: (() => {
      try {
        const raw = window.localStorage.getItem(DATA_STORAGE_KEY);
        return raw ? countsOf(JSON.parse(raw) as WorkspaceData) : null;
      } catch {
        return null;
      }
    })(),
  });
}

/**
 * Wait for the database before anything reads the workspace.
 *
 * Hydration used to be fired from an effect after the page had rendered, so a
 * reload rendered whatever the browser had cached and a freshly uploaded master
 * plan or brochure looked missing even though the database had it. The route
 * loader awaits this, so the page is built from the database.
 */
let hydrationInFlight: Promise<boolean> | null = null;
let hydratedThisSession = false;

/**
 * Hydration happens once per session, and concurrent callers share one attempt.
 *
 * Two things made this necessary: the loader and an effect both hydrated on every
 * mount, and every hydration emitted a change that invalidated the router, which
 * ran the loader again. Single-flight plus a settled marker means the expected
 * number of hydration batches for a sign-in is exactly one.
 */
export async function ensureWorkspaceHydrated(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (hydrationInFlight) {
    await hydrationInFlight;
    return;
  }
  if (hydratedThisSession) return;
  hydrationInFlight = hydrateFromSupabase()
    .then((ok) => {
      if (ok) {
        hydratedThisSession = true;
        // A fresh hydration counts as a refresh: the app shell mounts right after
        // and asks for fresh data, which would otherwise be a second batch on the
        // same sign-in.
        lastRefreshAt = Date.now();
      }
      return ok;
    })
    .catch(() => false)
    .finally(() => {
      hydrationInFlight = null;
    });
  await hydrationInFlight;
}

/**
 * Forget that this session was hydrated. Called on sign-in and sign-out so the
 * next session reads its own company's data, and by tests.
 */
let lastRefreshAt = 0;

/**
 * Ask the database again, on purpose.
 *
 * Hydration is once per session so the loader cannot loop, which would otherwise
 * leave the screen showing whatever the first hydration saw. This is the way back
 * to fresh data: called on window focus and on a route change, and throttled so a
 * user clicking around does not refetch on every navigation.
 */
export async function refreshWorkspace(minIntervalMs = 30_000): Promise<void> {
  if (!isSupabaseConfigured()) return;
  // A write in flight owns the state it is about to save. Replacing the store now
  // would discard it: the brochure upload put three pages in the store, a refresh
  // ran during its await, and the pages were gone before they were written.
  if (writesPending()) return;
  const now = Date.now();
  if (now - lastRefreshAt < minIntervalMs) return;
  lastRefreshAt = now;
  hydratedThisSession = false;
  await ensureWorkspaceHydrated();
}

export function resetHydrationState(): void {
  lastRefreshAt = 0;
  hydratedThisSession = false;
  hydrationInFlight = null;
}

export function isWorkspaceHydrated(): boolean {
  return hydratedThisSession;
}

export async function hydrateFromSupabase(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const client = getSupabaseClient();
  const session = client ? await client.auth.getSession() : null;
  const signedIn = Boolean(session?.data.session);
  // A signed-in session reads the server: the company's data lives there, and a
  // browser copy that disagrees with it is how a saved offer looked unsaved.
  const mode = workspaceSourceModeFor(signedIn);
  if (mode === "server" && !signedIn) {
    // Without a session every table reads as empty under row level security, and
    // an empty workspace is worse than the browser's copy.
    return false;
  }
  const remote = await fetchWorkspaceFromSupabase();
  if (!remote) {
    recordHydrationStep("fetched", null, { mode, signedIn, failed: "fetch returned nothing" });
    return false;
  }
  recordHydrationStep("fetched", remote, { mode, signedIn });
  const current = readData();
  if (mode === "server") {
    // Replace, never merge. Merging browser rows into server rows is what made
    // the old path show local data as if it had come from the database. Users
    // fall back to the browser's copy when the server returns none, because the
    // signed-in user has to be resolvable for the shell to render at all.
    applyServerWorkspace({
      users: remote.users?.length ? remote.users : current.users,
      invites: remote.invites ?? [],
      projects: remote.projects ?? [],
      brochurePages: remote.brochurePages ?? [],
      buildingTypes: remote.buildingTypes ?? [],
      buildings: remote.buildings ?? [],
      projectDocuments: remote.projectDocuments ?? [],
      units: remote.units ?? [],
      paymentPlans: remote.paymentPlans ?? [],
      offers: remote.offers ?? [],
      auditLogs: remote.auditLogs ?? [],
      // The company's settings are the company's: two people in one company read the
      // same AI model and the same default validity. Anything the server has not
      // stored yet keeps the value this browser already had.
      settings: { ...current.settings, ...(remote.settings ?? {}) },
    });
    return true;
  }
  const merged: WorkspaceData = {
    ...current,
    ...(remote.users ? { users: remote.users } : {}),
    invites: remote.invites ?? current.invites,
    projects: remote.projects ? migrateProjects(remote.projects) : current.projects,
    buildings: remote.buildings ?? current.buildings,
    buildingTypes: remote.buildingTypes ?? current.buildingTypes,
    units: remote.units ?? current.units,
    brochurePages: remote.brochurePages
      ? migrateBrochurePages(remote.brochurePages)
      : current.brochurePages,
    projectDocuments: remote.projectDocuments ?? current.projectDocuments ?? [],
    paymentPlans: remote.paymentPlans ?? current.paymentPlans,
    offers: remote.offers ?? current.offers,
    auditLogs: remote.auditLogs ?? current.auditLogs ?? [],
  };
  recordHydrationStep("applied", merged, { mode, signedIn });
  writeData(merged);
  return true;
}

export async function signInWorkspaceAsync(
  email: string,
  password: string,
): Promise<WorkspaceUser> {
  if (!isSupabaseConfigured()) {
    return signInWithEmail(email, password);
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 8) {
    throw new Error("Enter a valid email and a password of at least 8 characters.");
  }
  let authUser: Awaited<ReturnType<typeof signInWithSupabaseAuth>>;
  try {
    authUser = await signInWithSupabaseAuth(cleanEmail, password);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    if (/email not confirmed|email not verified/i.test(message)) {
      throw new EmailConfirmationRequiredError(cleanEmail);
    }
    throw cause;
  }
  const data = readData();
  const existingIdx = data.users.findIndex((u) => u.id === authUser.id);
  const user: WorkspaceUser = {
    id: authUser.id,
    email: authUser.email,
    name: authUser.name,
    role: authUser.role,
    created_at:
      existingIdx >= 0 ? data.users[existingIdx]!.created_at : new Date().toISOString(),
  };
  if (existingIdx >= 0) data.users[existingIdx] = user;
  else data.users.push(user);
  writeData(data);
  writeCurrentUserId(user.id);
  // A new session hydrates once through the single-flight path, not directly:
  // calling hydrateFromSupabase here as well is how a sign-in ended up hydrating
  // twice and looping the loader.
  resetHydrationState();
  await ensureWorkspaceHydrated();
  return user;
}

/**
 * Signing up is not signing in when the project requires email confirmation.
 * This is a state the screen has to explain, not a failure, so it is its own
 * type and the page can tell the user to open the link rather than retry.
 */
export class EmailConfirmationRequiredError extends Error {
  readonly email: string;
  constructor(email: string) {
    super(`We sent a confirmation link to ${email}. Open it, then sign in.`);
    this.name = "EmailConfirmationRequiredError";
    this.email = email;
  }
}

export async function signUpWorkspaceAsync(
  email: string,
  password: string,
  name?: string,
): Promise<WorkspaceUser> {
  if (!isSupabaseConfigured()) {
    return signUpWithEmail(email, password, name);
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 8) {
    throw new Error("Enter a valid email and a password of at least 8 characters.");
  }
  const authUser = await signUpWithSupabaseAuth(cleanEmail, password, name);
  if (authUser.needsEmailConfirmation) {
    // Nothing is written locally and nobody is signed in: the account exists but
    // cannot be used until the link is clicked.
    throw new EmailConfirmationRequiredError(cleanEmail);
  }
  const data = readData();
  const user: WorkspaceUser = {
    id: authUser.id,
    email: authUser.email,
    name: authUser.name,
    role: authUser.role,
    created_at: new Date().toISOString(),
  };
  data.users.push(user);
  writeData(data);
  writeCurrentUserId(user.id);
  await hydrateFromSupabase().catch(() => false);
  return user;
}

export async function signOutWorkspaceAsync(): Promise<void> {
  await signOutSupabaseAuth();
  signOutWorkspace();
}

// --- Settings & Theme ---
export function getWorkspaceSettings(): WorkspaceSettings {
  return readData().settings;
}

export function updateWorkspaceSettings(patch: Partial<WorkspaceSettings>): WorkspaceSettings {
  const data = readData();
  data.settings = { ...data.settings, ...patch };
  writeData(data);
  return data.settings;
}

// --- Team & Invitations ---
export function listTeamMembers(): WorkspaceUser[] {
  return [...readData().users].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function updateMemberRole(userId: string, role: AppRole): void {
  const data = readData();
  const target = data.users.find((u) => u.id === userId);
  if (!target) throw new Error("Team member not found.");
  if (target.role === "admin" && role === "agent") {
    const adminCount = data.users.filter((u) => u.role === "admin").length;
    if (adminCount <= 1) {
      throw new Error("Keep at least one workspace administrator.");
    }
  }
  target.role = role;
  writeData(data);
}

export function removeMember(userId: string): void {
  const current = getCurrentUser();
  if (current?.id === userId) {
    throw new Error("You cannot remove your own active account.");
  }
  const data = readData();
  const target = data.users.find((u) => u.id === userId);
  if (target?.role === "admin" && data.users.filter((u) => u.role === "admin").length <= 1) {
    throw new Error("Keep at least one workspace administrator.");
  }
  data.users = data.users.filter((u) => u.id !== userId);
  writeData(data);
}

export function listInvites(): ProjectInvite[] {
  return [...readData().invites].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createInvite(email: string, role: AppRole): ProjectInvite {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Enter a valid email address.");
  }
  const current = getCurrentUser();
  if (!current) throw new Error("Sign in to invite team members.");
  const data = readData();
  if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    throw new Error("This email already belongs to a workspace member.");
  }
  const existingPending = data.invites.find(
    (i) => i.email.toLowerCase() === cleanEmail && i.accepted_at === null,
  );
  if (existingPending) {
    throw new Error("A pending invitation already exists for this email.");
  }
  const invite: ProjectInvite = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    role,
    invited_by: current.id,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    accepted_at: null,
  };
  data.invites.unshift(invite);
  writeData(data);
  return invite;
}

export function deleteInvite(inviteId: string): void {
  const data = readData();
  data.invites = data.invites.filter((i) => i.id !== inviteId);
  writeData(data);
}

// --- Projects ---
export function listProjects(): Project[] {
  return [...readData().projects].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createProject(input: {
  name: string;
  developer_name: string;
  location: string;
  currency: string;
  developer_email: string;
  developer_phone: string;
  disclaimer: string;
  brand_color?: string | null;
}): Project {
  const current = getCurrentUser();
  if (!current) throw new Error("Sign in again to create a project.");
  const now = new Date().toISOString();
  const project: Project = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    developer_name: input.developer_name.trim(),
    location: input.location.trim(),
    currency: (input.currency.trim() || "USD").toUpperCase(),
    status: "setup",
    master_plan_path: null,
    unnumbered_master_plan_path: null,
    brochure_pdf_path: null,
    logo_path: null,
    project_logo_path: null,
    brand_color: input.brand_color?.trim() || "#1A3C34",
    developer_email: input.developer_email.trim(),
    developer_phone: input.developer_phone.trim(),
    disclaimer: input.disclaimer.trim(),
    created_by: current.id,
    created_at: now,
    updated_at: now,
  };
  project.proposal_dossier = createDefaultProposalDossier(project);
  const data = readData();
  data.projects.unshift(project);
  writeData(data);
  return project;
}

export function updateProject(
  id: string,
  patch: Partial<Omit<Project, "id" | "created_by" | "created_at">>,
): Project {
  const data = readData();
  const index = data.projects.findIndex((p) => p.id === id);
  if (index < 0) throw new Error("Project not found.");
  const current = data.projects[index]!;
  const updated: Project = {
    ...current,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  data.projects[index] = updated;
  writeData(data);
  // No whole-row upsert here: a stale copy of the project would write null over
  // fields nobody touched. The server write is the partial PATCH in
  // saveProjectPatch, which sends only the fields that changed.
  pruneUnreferencedAssets(
    data,
    collectProjectRecordAssets(current as unknown as Record<string, unknown>),
  );
  return updated;
}

export function deleteProject(id: string): void {
  const data = readData();
  const targetProject = data.projects.find((p) => p.id === id);
  const removedPages = data.brochurePages.filter((p) => p.project_id === id);
  const removedTypes = data.buildingTypes.filter((t) => t.project_id === id);
  const removedUnits = data.units.filter((u) => u.project_id === id);
  const removedDocs = (data.projectDocuments ?? []).filter((d) => d.project_id === id);
  data.projects = data.projects.filter((p) => p.id !== id);
  data.buildings = data.buildings.filter((b) => b.project_id !== id);
  data.buildingTypes = data.buildingTypes.filter((t) => t.project_id !== id);
  data.brochurePages = data.brochurePages.filter((p) => p.project_id !== id);
  data.projectDocuments = (data.projectDocuments ?? []).filter((d) => d.project_id !== id);
  data.units = data.units.filter((u) => u.project_id !== id);
  data.paymentPlans = data.paymentPlans.filter((p) => p.project_id !== id);
  data.offers = data.offers.filter((o) => o.project_id !== id);
  writeData(data);
  pruneUnreferencedAssets(data, [
    ...collectProjectRecordAssets(targetProject as unknown as Record<string, unknown>),
    ...removedPages.map((p) => p.image_path),
    ...removedTypes.map((t) => t.floor_plan_path),
    ...removedUnits.map((u) => u.floor_plan_path),
    ...removedDocs.map((d) => d.file_path),
  ]);
}

// --- Buildings & Building Types ---
export function listBuildings(): Building[] {
  return [...readData().buildings].sort((a, b) => a.code.localeCompare(b.code));
}

export function createBuilding(projectId: string, code: string): Building {
  const cleanCode = code.trim();
  if (!cleanCode) throw new Error("Enter a building code.");
  const data = readData();
  if (
    data.buildings.some(
      (b) => b.project_id === projectId && b.code.toLowerCase() === cleanCode.toLowerCase(),
    )
  ) {
    throw new Error(`Building “${cleanCode}” already exists in this project.`);
  }
  const now = new Date().toISOString();
  const building: Building = {
    id: crypto.randomUUID(),
    project_id: projectId,
    building_type_id: null,
    code: cleanCode,
    master_plan_x: null,
    master_plan_y: null,
    created_at: now,
    updated_at: now,
  };
  data.buildings.push(building);
  writeData(data);
  return building;
}

export function updateBuilding(
  id: string,
  patch: Partial<Omit<Building, "id" | "project_id" | "created_at">>,
): Building {
  const data = readData();
  const index = data.buildings.findIndex((b) => b.id === id);
  if (index < 0) throw new Error("Building not found.");
  const current = data.buildings[index]!;
  const updated: Building = {
    ...current,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  data.buildings[index] = updated;
  writeData(data);
  return updated;
}

export function deleteBuilding(id: string): void {
  const data = readData();
  if (data.units.some((u) => u.building_id === id)) {
    throw new Error("Reassign or remove units in this building before deleting it.");
  }
  data.buildings = data.buildings.filter((b) => b.id !== id);
  writeData(data);
}

export function listBuildingTypes(): BuildingType[] {
  return [...readData().buildingTypes].sort((a, b) => a.name.localeCompare(b.name));
}

export function createBuildingType(input: {
  project_id: string;
  name: string;
  specifications: BuildingTypeSpec[];
}): BuildingType {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error("Enter a floor-plan type name.");
  const data = readData();
  if (
    data.buildingTypes.some(
      (t) => t.project_id === input.project_id && t.name.toLowerCase() === cleanName.toLowerCase(),
    )
  ) {
    throw new Error(`Floor-plan type “${cleanName}” already exists.`);
  }
  const now = new Date().toISOString();
  const type: BuildingType = {
    id: crypto.randomUUID(),
    project_id: input.project_id,
    name: cleanName,
    floor_plan_path: null,
    specifications: input.specifications,
    created_at: now,
    updated_at: now,
  };
  data.buildingTypes.push(type);
  writeData(data);
  return type;
}

export function updateBuildingType(
  id: string,
  patch: Partial<Omit<BuildingType, "id" | "project_id" | "created_at">>,
): BuildingType {
  const data = readData();
  const index = data.buildingTypes.findIndex((t) => t.id === id);
  if (index < 0) throw new Error("Floor-plan type not found.");
  const current = data.buildingTypes[index]!;
  const updated: BuildingType = {
    ...current,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  data.buildingTypes[index] = updated;
  writeData(data);
  pruneUnreferencedAssets(data, [current.floor_plan_path]);
  return updated;
}

export function deleteBuildingType(id: string): void {
  const data = readData();
  const target = data.buildingTypes.find((t) => t.id === id);
  data.buildings = data.buildings.map((b) =>
    b.building_type_id === id ? { ...b, building_type_id: null } : b,
  );
  data.units = data.units.map((u) =>
    u.building_type_id === id ? { ...u, building_type_id: null } : u,
  );
  data.buildingTypes = data.buildingTypes.filter((t) => t.id !== id);
  writeData(data);
  pruneUnreferencedAssets(data, [target?.floor_plan_path]);
}

// --- Brochure Pages ---
export function listBrochurePages(): BrochurePage[] {
  return [...readData().brochurePages].sort((a, b) => a.page_number - b.page_number);
}

export function replaceBrochurePages(
  projectId: string,
  pages: Array<{
    page_number: number;
    image_path: string;
    page_type: BrochurePage["page_type"];
    slot_key?: StaticSlotKey | null;
    include_in_offer: boolean;
    use_studio_layout?: boolean;
  }>,
): BrochurePage[] {
  const data = readData();
  const now = new Date().toISOString();
  const removed = data.brochurePages.filter((p) => p.project_id === projectId);
  data.brochurePages = data.brochurePages.filter((p) => p.project_id !== projectId);
  const inserted: BrochurePage[] = [];
  for (const row of pages) {
    const resolvedSlot = row.slot_key ?? LEGACY_PAGE_TYPE_TO_SLOT[row.page_type] ?? null;
    const page: BrochurePage = {
      id: crypto.randomUUID(),
      project_id: projectId,
      page_number: row.page_number,
      image_path: row.image_path,
      page_type: row.page_type,
      slot_key: resolvedSlot,
      include_in_offer: row.include_in_offer,
      use_studio_layout:
        row.use_studio_layout !== undefined
          ? row.use_studio_layout
          : resolvedSlot === "branded_apartments",
      created_at: now,
    };
    data.brochurePages.push(page);
    inserted.push(page);
  }
  writeData(data);
  // Written through the awaited server path; the old fire-and-forget
  // insert raced it and produced a duplicate-key error at the user.
  pruneUnreferencedAssets(
    data,
    removed.map((p) => p.image_path),
  );
  // The rows this call just created, returned so the caller can write them to
  // the database. Reading them back out of the store instead is how a refresh
  // that lands mid-upload emptied the payload and the save reported success
  // while writing nothing.
  return inserted;
}

export function addBrochurePage(
  projectId: string,
  imagePath: string,
  slotKey?: StaticSlotKey | null,
): BrochurePage {
  const data = readData();
  const projectPages = data.brochurePages.filter((p) => p.project_id === projectId);
  const nextNumber = projectPages.reduce((max, p) => Math.max(max, p.page_number), 0) + 1;
  const resolvedSlot = slotKey ?? (nextNumber === 1 ? "cover" : "overview");
  const page: BrochurePage = {
    id: crypto.randomUUID(),
    project_id: projectId,
    page_number: nextNumber,
    image_path: imagePath,
    page_type: nextNumber === 1 ? "cover" : "overview",
    slot_key: resolvedSlot,
    include_in_offer: true,
    use_studio_layout: resolvedSlot === "branded_apartments",
    created_at: new Date().toISOString(),
  };
  data.brochurePages.push(page);
  writeData(data);
  // Written through the awaited server path; the old fire-and-forget
  // insert raced it and produced a duplicate-key error at the user.
  return page;
}

export function appendBrochurePages(
  projectId: string,
  pages: Array<{
    image_path: string;
    page_type?: BrochurePage["page_type"];
    slot_key?: StaticSlotKey | null;
    include_in_offer?: boolean;
    use_studio_layout?: boolean;
  }>,
): BrochurePage[] {
  const data = readData();
  const now = new Date().toISOString();
  const existing = data.brochurePages.filter((p) => p.project_id === projectId);
  let nextNumber = existing.reduce((max, p) => Math.max(max, p.page_number), 0) + 1;
  const added: BrochurePage[] = [];
  for (const item of pages) {
    const resolvedSlot =
      item.slot_key ??
      LEGACY_PAGE_TYPE_TO_SLOT[item.page_type ?? ""] ??
      (nextNumber === 1 ? "cover" : "overview");
    const page: BrochurePage = {
      id: crypto.randomUUID(),
      project_id: projectId,
      page_number: nextNumber,
      image_path: item.image_path,
      page_type: item.page_type ?? (nextNumber === 1 ? "cover" : "overview"),
      slot_key: resolvedSlot,
      include_in_offer: item.include_in_offer ?? true,
      use_studio_layout:
        item.use_studio_layout !== undefined
          ? item.use_studio_layout
          : resolvedSlot === "branded_apartments",
      created_at: now,
    };
    data.brochurePages.push(page);
    added.push(page);
    nextNumber += 1;
  }
  writeData(data);
  // Written through the awaited server path; the old fire-and-forget
  // insert raced it and produced a duplicate-key error at the user.
  // Every page for the project: the server route replaces the whole set, so a
  // caller that saved only the new rows would delete the existing ones.
  return [...existing, ...added];
}

// --- Project Documents (Upload Everything Vault) ---
export function listProjectDocuments(): ProjectDocument[] {
  return [...(readData().projectDocuments ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

export function createProjectDocument(
  input: Omit<ProjectDocument, "id" | "created_at">,
): ProjectDocument {
  const data = readData();
  const docs = Array.isArray(data.projectDocuments) ? data.projectDocuments : [];
  const doc: ProjectDocument = {
    ...input,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  };
  data.projectDocuments = [doc, ...docs];
  writeData(data);
  return doc;
}

export function deleteProjectDocument(id: string): void {
  const data = readData();
  const docs = data.projectDocuments ?? [];
  const target = docs.find((d) => d.id === id);
  data.projectDocuments = docs.filter((d) => d.id !== id);
  writeData(data);
  pruneUnreferencedAssets(data, [target?.file_path]);
}

export function updateBrochurePage(
  id: string,
  patch: Partial<
    Pick<
      BrochurePage,
      "page_type" | "slot_key" | "include_in_offer" | "page_number" | "use_studio_layout" | "text"
    >
  >,
): void {
  const data = readData();
  const index = data.brochurePages.findIndex((p) => p.id === id);
  if (index < 0) return;
  const updated = { ...data.brochurePages[index]!, ...patch };
  data.brochurePages[index] = updated;
  writeData(data);
  // Written through the awaited server path; the old fire-and-forget
  // insert raced it and produced a duplicate-key error at the user.
}

/**
 * Delete a brochure page and close the gap it leaves in the numbering.
 *
 * `deferPrune` keeps the page image for the undo window; the returned `prune`
 * removes it once the window closes, and only if nothing else points at it.
 */
export function deleteBrochurePage(
  id: string,
  options: { deferPrune?: boolean } = {},
): { row: BrochurePage | undefined; prune: () => void } {
  const data = readData();
  const target = data.brochurePages.find((p) => p.id === id);
  data.brochurePages = data.brochurePages.filter((p) => p.id !== id);
  if (target) {
    let number = 1;
    for (const page of data.brochurePages
      .filter((p) => p.project_id === target.project_id)
      .sort((a, b) => a.page_number - b.page_number)) {
      page.page_number = number;
      number += 1;
    }
  }
  writeData(data);
  const prune = () => pruneUnreferencedAssets(readData(), [target?.image_path]);
  if (!options.deferPrune) prune();
  return { row: target, prune };
}

/**
 * Put a project's brochure pages back exactly as they were before a delete.
 *
 * The whole set comes back, not one row: the delete renumbered the pages after it,
 * and a restored page with its old number would sit beside a page that now holds
 * that number.
 */
export function restoreBrochurePages(projectId: string, pages: BrochurePage[]): void {
  const data = readData();
  data.brochurePages = [
    ...data.brochurePages.filter((page) => page.project_id !== projectId),
    ...pages,
  ];
  writeData(data);
}

export function reorderBrochurePage(id: string, direction: "up" | "down"): void {
  const data = readData();
  const target = data.brochurePages.find((p) => p.id === id);
  if (!target) return;
  const projectPages = data.brochurePages
    .filter((p) => p.project_id === target.project_id)
    .sort((a, b) => a.page_number - b.page_number);
  const index = projectPages.findIndex((p) => p.id === id);
  const swapIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swapIndex < 0 || swapIndex >= projectPages.length) return;
  const current = projectPages[index]!;
  const adjacent = projectPages[swapIndex]!;
  const prevNumber = current.page_number;
  current.page_number = adjacent.page_number;
  adjacent.page_number = prevNumber;
  writeData(data);
  // Written through the awaited server path; the old fire-and-forget
  // insert raced it and produced a duplicate-key error at the user.
}

// --- Units ---
export function listUnits(): Unit[] {
  return [...readData().units].sort((a, b) => a.code.localeCompare(b.code));
}

export function createUnits(items: Array<Omit<Unit, "id" | "created_at" | "updated_at">>): Unit[] {
  const data = readData();
  const now = new Date().toISOString();
  const existingCodes = new Set(data.units.map((u) => `${u.project_id}:${u.code.toLowerCase()}`));
  const created: Unit[] = [];
  for (const item of items) {
    const key = `${item.project_id}:${item.code.trim().toLowerCase()}`;
    if (existingCodes.has(key)) {
      throw new Error(`Duplicate unit code “${item.code}” in this project.`);
    }
    existingCodes.add(key);
    const unit: Unit = {
      ...item,
      id: crypto.randomUUID(),
      code: item.code.trim(),
      created_at: now,
      updated_at: now,
    };
    created.push(unit);
  }
  data.units.push(...created);
  writeData(data);
  return created;
}

export function updateUnit(
  id: string,
  patch: Partial<Omit<Unit, "id" | "project_id" | "created_at">>,
): Unit {
  const data = readData();
  const index = data.units.findIndex((u) => u.id === id);
  if (index < 0) throw new Error("Unit not found.");
  const current = data.units[index]!;
  if (patch.code && patch.code.trim().toLowerCase() !== current.code.toLowerCase()) {
    const duplicate = data.units.some(
      (u) =>
        u.id !== id &&
        u.project_id === current.project_id &&
        u.code.toLowerCase() === patch.code!.trim().toLowerCase(),
    );
    if (duplicate) throw new Error(`Unit code “${patch.code}” already exists in this project.`);
  }
  const updated: Unit = {
    ...current,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  data.units[index] = updated;
  writeData(data);
  pruneUnreferencedAssets(data, [current.floor_plan_path]);
  return updated;
}

/**
 * Delete a unit row.
 *
 * `deferPrune` leaves the unit's floor-plan file alone so a 15-second undo can put
 * the row back with its picture intact; the returned `prune` runs at the window's
 * end. Without it the file is pruned here, as it always was.
 */
export function deleteUnit(
  id: string,
  options: { deferPrune?: boolean } = {},
): { row: Unit | undefined; prune: () => void } {
  const data = readData();
  const target = data.units.find((u) => u.id === id);
  data.units = data.units.filter((u) => u.id !== id);
  writeData(data);
  const prune = () => pruneUnreferencedAssets(readData(), [target?.floor_plan_path]);
  if (!options.deferPrune) prune();
  return { row: target, prune };
}

/**
 * Put a deleted unit back, with the id and fields it had.
 *
 * The code is the one thing that cannot come back twice: a unit added under the
 * same code in the meantime is a real row, and the undo must not overwrite it.
 */
export function restoreUnit(unit: Unit): void {
  const data = readData();
  if (data.units.some((u) => u.id === unit.id)) return;
  const clash = data.units.some(
    (u) => u.project_id === unit.project_id && u.code.toLowerCase() === unit.code.toLowerCase(),
  );
  if (clash) {
    throw new Error(`Unit ${unit.code} is back in this project under a new row; nothing was undone.`);
  }
  data.units.push(unit);
  writeData(data);
}

export type BulkUnitEdit = {
  status?: Unit["status"];
  /** Relative change, e.g. +5 for five percent. */
  priceAdjustmentPercent?: number;
  /** One list price for every selected unit. Wins over a percentage when both are given. */
  listPrice?: number;
};

/**
 * What a bulk edit would write, without writing it.
 *
 * The screen sends this to the database first and applies it locally only once the
 * server took it, so a refused write cannot leave a screen that says the prices
 * changed. Before this, the bulk bar changed the local copy and never wrote at all:
 * the notice said "Updated 12 units" and the next read put every price back.
 */
export function planBulkUnitEdit(
  unitIds: string[],
  options: BulkUnitEdit,
): Array<{ id: string; fields: Partial<Unit> }> {
  const idSet = new Set(unitIds);
  if (!idSet.size) return [];
  const now = new Date().toISOString();
  const plan: Array<{ id: string; fields: Partial<Unit> }> = [];
  const absolutePrice =
    typeof options.listPrice === "number" && Number.isFinite(options.listPrice) && options.listPrice > 0
      ? Math.round(options.listPrice)
      : null;
  for (const unit of readData().units) {
    if (!idSet.has(unit.id)) continue;
    let nextListPrice = unit.list_price;
    if (absolutePrice !== null) {
      nextListPrice = absolutePrice;
    } else if (
      typeof options.priceAdjustmentPercent === "number" &&
      Number.isFinite(options.priceAdjustmentPercent) &&
      options.priceAdjustmentPercent !== 0
    ) {
      nextListPrice = Math.max(
        1,
        Math.round(unit.list_price * (1 + options.priceAdjustmentPercent / 100)),
      );
    }
    const fields: Partial<Unit> = { list_price: nextListPrice, updated_at: now };
    if (options.status) fields.status = options.status;
    plan.push({ id: unit.id, fields });
  }
  return plan;
}

/** Apply a plan to the local rows, once the database has accepted it. */
export function applyBulkUnitEdit(plan: Array<{ id: string; fields: Partial<Unit> }>): number {
  if (!plan.length) return 0;
  const byId = new Map(plan.map((step) => [step.id, step.fields]));
  const data = readData();
  data.units = data.units.map((unit) => {
    const fields = byId.get(unit.id);
    return fields ? { ...unit, ...fields } : unit;
  });
  writeData(data);
  return plan.length;
}

export function bulkUpdateUnits(unitIds: string[], options: BulkUnitEdit): number {
  return applyBulkUnitEdit(planBulkUnitEdit(unitIds, options));
}

// --- Payment Plans ---
export function listPaymentPlans(): PlanRecord[] {
  return [...readData().paymentPlans].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createPaymentPlan(
  input: Omit<PlanRecord, "id" | "created_at" | "updated_at">,
): PlanRecord {
  const now = new Date().toISOString();
  const plan: PlanRecord = {
    ...input,
    // A plan typed in the app is the sales desk's own. Recording that here means no
    // screen treats it as a developer document it is not, and nothing in the app
    // treats its terms as something still to be found or completed.
    terms_source: input.terms_source ?? "sales_desk",
    id: crypto.randomUUID(),
    created_at: now,
    updated_at: now,
  };
  const data = readData();
  data.paymentPlans.unshift(plan);
  writeData(data);
  return plan;
}

export function updatePaymentPlan(
  id: string,
  patch: Partial<Omit<PlanRecord, "id" | "project_id" | "created_at">>,
): PlanRecord {
  const data = readData();
  const index = data.paymentPlans.findIndex((p) => p.id === id);
  if (index < 0) throw new Error("Payment plan not found.");
  // An edited plan is still his: a plan that arrived with no source recorded is
  // marked as the sales desk's own the first time he touches it.
  if (patch.terms_source === undefined && data.paymentPlans[index]!.terms_source === undefined) {
    patch = { ...patch, terms_source: "sales_desk" };
  }
  const updated: PlanRecord = {
    ...data.paymentPlans[index]!,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  data.paymentPlans[index] = updated;
  writeData(data);
  return updated;
}

export function duplicatePaymentPlan(id: string): PlanRecord {
  const data = readData();
  const source = data.paymentPlans.find((p) => p.id === id);
  if (!source) throw new Error("Payment plan not found.");
  const now = new Date().toISOString();
  const copy: PlanRecord = {
    ...(JSON.parse(JSON.stringify(source)) as PlanRecord),
    id: crypto.randomUUID(),
    name: `${source.name} (Copy)`,
    created_at: now,
    updated_at: now,
  };
  data.paymentPlans.unshift(copy);
  writeData(data);
  return copy;
}

export function deletePaymentPlan(id: string): void {
  const data = readData();
  data.paymentPlans = data.paymentPlans.filter((p) => p.id !== id);
  writeData(data);
}

// --- Audit Log ---
function recordAudit(
  data: WorkspaceData,
  entry: Omit<AuditLogEntry, "id" | "created_at" | "actor_id" | "actor_email">,
): void {
  const userId = readCurrentUserId();
  const actor = data.users.find((u) => u.id === userId);
  const logs = Array.isArray(data.auditLogs) ? data.auditLogs : [];
  const created: AuditLogEntry = {
    ...entry,
    id: crypto.randomUUID(),
    actor_id: actor?.id ?? "system",
    actor_email: actor?.email ?? "system",
    created_at: new Date().toISOString(),
  };
  logs.unshift(created);
  data.auditLogs = logs.slice(0, 250);
  // Kept locally for the flag-off path; the database row is written by the
  // server route that performs the action.
}

export function listAuditLogs(): AuditLogEntry[] {
  return [...(readData().auditLogs ?? [])];
}

// --- Offers ---
export function listOffers(): OfferRecord[] {
  return [...readData().offers].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Build the offer without saving it anywhere.
 *
 * The row used to be written to the store, and to the database fire-and-forget,
 * before the server had accepted anything. A refused insert then left an offer on
 * screen marked Sent with a PDF button and nothing in the table: the UI reporting
 * a save that did not happen. The caller now writes only what the server returns.
 */
export function buildOffer(input: Omit<OfferRecord, "id" | "created_at">): OfferRecord {
  const data = readData();
  const project = data.projects.find((p) => p.id === input.project_id);
  const prefix = (project?.name ?? "OFFER")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 4)
    .toUpperCase() || "OFR";
  const year = (input.offer_date || new Date().toISOString().slice(0, 10)).slice(0, 4);
  const seq = String(data.offers.filter((o) => o.project_id === input.project_id).length + 1).padStart(4, "0");
  const approvalCheck = evaluateDiscountApproval(
    input.snapshot.plans.map((p) => ({
      name: p.plan.name,
      discountPercent: p.plan.discountPercent,
    })),
    10,
  );
  const offer: OfferRecord = {
    ...input,
    offer_number: input.offer_number ?? `${prefix}-${year}-${seq}`,
    revision: input.revision ?? 1,
    status: input.status ?? "draft",
    approval_status:
      input.approval_status ?? (approvalCheck.requiresApproval ? "pending_approval" : "approved"),
    ...(approvalCheck.requiresApproval ? { approval_reason: approvalCheck.reason } : {}),
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  };
  return offer;
}

/** Keep an offer the server has confirmed. */
export function commitOffer(offer: OfferRecord): OfferRecord {
  const data = readData();
  data.offers.unshift(offer);
  recordAudit(data, {
    action: "offer.created",
    entity_type: "offer",
    entity_id: offer.id,
    summary: `Created ${offer.offer_number} for ${offer.client_name} (${offer.snapshot.unit.code})${offer.approval_status === "pending_approval" ? " — pending discount approval" : ""}`,
  });
  writeData(data);
  return offer;
}

export function createOffer(input: Omit<OfferRecord, "id" | "created_at">): OfferRecord {
  return commitOffer(buildOffer(input));
}

/**
 * Apply an edit to a saved offer, in place.
 *
 * The number, who created it, when it was made and where it stands belong to the
 * offer, not to the edit: an edit changes what the offer says, not which offer it
 * is. Anything locked is dropped here as well as on the server.
 */
export function updateOfferFields(
  id: string,
  fields: Partial<Omit<OfferRecord, "id" | "created_at" | "offer_number" | "created_by">>,
): OfferRecord {
  const data = readData();
  const index = data.offers.findIndex((o) => o.id === id);
  if (index < 0) throw new Error("Offer not found.");
  const {
    id: _id,
    created_at: _created,
    offer_number: _number,
    created_by: _creator,
    status: _status,
    approval_status: _approval,
    ...editable
  } = fields as Partial<OfferRecord>;
  const updated: OfferRecord = { ...data.offers[index]!, ...editable };
  data.offers[index] = updated;
  recordAudit(data, {
    action: "offer.edited",
    entity_type: "offer",
    entity_id: updated.id,
    summary: `Edited ${updated.offer_number ?? updated.id.slice(0, 8)} for ${updated.client_name}`,
  });
  writeData(data);
  return updated;
}

export function updateOfferStatus(id: string, status: OfferStatus): OfferRecord {
  const data = readData();
  const index = data.offers.findIndex((o) => o.id === id);
  if (index < 0) throw new Error("Offer not found.");
  const updated: OfferRecord = {
    ...data.offers[index]!,
    status,
  };
  data.offers[index] = updated;
  recordAudit(data, {
    action: "offer.status_changed",
    entity_type: "offer",
    entity_id: updated.id,
    summary: `Marked offer ${updated.offer_number ?? updated.id.slice(0, 8)} as ${status}`,
  });
  writeData(data);
  return updated;
}

export function reviewOfferApproval(
  id: string,
  decision: "approved" | "rejected",
  reason?: string,
): OfferRecord {
  const data = readData();
  const index = data.offers.findIndex((o) => o.id === id);
  if (index < 0) throw new Error("Offer not found.");
  const current = data.offers[index]!;
  const actorId = readCurrentUserId();
  const updated: OfferRecord = {
    ...current,
    approval_status: decision,
    approved_by: actorId,
    ...(reason?.trim() ? { approval_reason: reason.trim() } : {}),
  };
  data.offers[index] = updated;
  recordAudit(data, {
    action: decision === "approved" ? "offer.approved" : "offer.rejected",
    entity_type: "offer",
    entity_id: updated.id,
    summary: `${decision === "approved" ? "Approved" : "Rejected"} offer ${updated.offer_number ?? updated.id.slice(0, 8)} for ${updated.client_name}`,
  });
  writeData(data);
  return updated;
}

export async function deleteOffer(
  id: string,
  options: { deferPrune?: boolean } = {},
): Promise<{ row: OfferRecord | undefined; prune: () => void }> {
  // Deleting an offer is a write, not a repaint. This used to rewrite the local copy
  // only, so the row came back on the next refresh: the button looked like it worked
  // and the offer was still there, for the one thing a person deletes an offer for.
  // The database goes first, and the local copy follows only once it accepted the
  // delete, so a refused delete leaves the offer on screen instead of pretending.
  // It goes by id: the filter path is for clearing a project's rows, and a filter on
  // a single id was refused there, which is what made this button answer
  // "Nothing to delete." with the offer still on screen.
  if (await hasServerSession()) {
    await deleteRow("offers", id);
  }
  const data = readData();
  const target = data.offers.find((o) => o.id === id);
  data.offers = data.offers.filter((o) => o.id !== id);
  writeData(data);
  const prune = () => {
    if (!target) return;
    pruneUnreferencedAssets(readData(), [
      typeof target.snapshot.project["master_plan_path"] === "string"
        ? target.snapshot.project["master_plan_path"]
        : null,
      typeof target.snapshot.project["logo_path"] === "string"
        ? target.snapshot.project["logo_path"]
        : null,
      typeof target.snapshot.buildingType?.["floor_plan_path"] === "string"
        ? target.snapshot.buildingType["floor_plan_path"]
        : null,
      ...target.snapshot.includedBrochurePages.map((pg) =>
        typeof pg["image_path"] === "string" ? pg["image_path"] : null,
      ),
    ]);
  };
  if (!options.deferPrune) prune();
  return { row: target, prune };
}

/** Put a deleted offer back, with its own id, so the number on the page still fits. */
export function restoreOffer(offer: OfferRecord): void {
  const data = readData();
  if (data.offers.some((item) => item.id === offer.id)) return;
  data.offers.push(offer);
  writeData(data);
}

// --- Assets ---
async function fileToDataUrl(file: File | Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read uploaded file."));
      reader.readAsDataURL(file);
    });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 = typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
  return `data:${file.type || "application/octet-stream"};base64,${base64}`;
}

export async function storeProjectAsset(
  projectId: string,
  category: string,
  file: File,
): Promise<string> {
  if (isSupabaseConfigured()) {
    return uploadSupabaseStorageAsset(projectId, category, file);
  }
  const extension =
    file.name
      .split(".")
      .pop()
      ?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const path = `local://${projectId}/${category}/${crypto.randomUUID()}.${extension}`;
  const dataUrl = await fileToDataUrl(file);
  await writeAsset(path, dataUrl);
  return path;
}

export function resolveAssetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (
    path.startsWith("/") ||
    path.startsWith("http://") ||
    path.startsWith("https://") ||
    path.startsWith("data:")
  ) {
    return path;
  }
  if (path.startsWith(SUPABASE_PATH_PREFIX)) {
    return null;
  }
  const assets = readAssetMap();
  return assets.get(path) ?? null;
}

export async function resolveAssetUrlAsync(
  path: string | null | undefined,
): Promise<string | null> {
  if (!path) return null;
  if (path.startsWith(SUPABASE_PATH_PREFIX)) {
    return resolveSupabaseSignedUrl(path);
  }
  const immediate = resolveAssetUrl(path);
  if (immediate) return immediate;
  const stored = await readIndexedDbAsset(path);
  if (stored) {
    memoryAssets.set(path, stored);
  }
  return stored;
}

// --- Workspace Backup, Import & Reset ---
export type WorkspaceBackupBundle = WorkspaceData & {
  assets?: Record<string, string>;
};

export function exportWorkspaceSnapshot(): string {
  const assetsMap = readAssetMap();
  const assets: Record<string, string> = {};
  for (const [k, v] of assetsMap.entries()) {
    assets[k] = v;
  }
  const bundle: WorkspaceBackupBundle = {
    ...readData(),
    assets,
  };
  return JSON.stringify(bundle, null, 2);
}

export async function exportWorkspaceBackupAsync(): Promise<string> {
  const data = readData();
  const assets: Record<string, string> = {};
  const mapAssets = readAssetMap();
  for (const [k, v] of mapAssets.entries()) {
    assets[k] = v;
  }
  const idbAssets = await readAllIndexedDbAssets();
  for (const [k, v] of Object.entries(idbAssets)) {
    assets[k] = v;
  }
  const bundle: WorkspaceBackupBundle = {
    ...data,
    assets,
  };
  return JSON.stringify(bundle, null, 2);
}

export function importWorkspaceSnapshot(jsonText: string): WorkspaceData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid workspace backup format.");
  }
  const candidate = parsed as Partial<WorkspaceBackupBundle>;
  if (
    !Array.isArray(candidate.users) ||
    !Array.isArray(candidate.projects) ||
    !Array.isArray(candidate.units) ||
    !Array.isArray(candidate.paymentPlans) ||
    !Array.isArray(candidate.offers) ||
    !candidate.settings ||
    typeof candidate.settings !== "object"
  ) {
    throw new Error("This backup file is missing required workspace collections.");
  }
  const normalized: WorkspaceData = {
    users: candidate.users,
    invites: Array.isArray(candidate.invites) ? candidate.invites : [],
    projects: candidate.projects,
    brochurePages: Array.isArray(candidate.brochurePages) ? candidate.brochurePages : [],
    buildingTypes: Array.isArray(candidate.buildingTypes) ? candidate.buildingTypes : [],
    buildings: Array.isArray(candidate.buildings) ? candidate.buildings : [],
    projectDocuments: Array.isArray(candidate.projectDocuments) ? candidate.projectDocuments : [],
    units: candidate.units,
    paymentPlans: candidate.paymentPlans,
    offers: candidate.offers,
    settings: {
      companyName:
        typeof candidate.settings.companyName === "string" && candidate.settings.companyName.trim()
          ? candidate.settings.companyName
          : "Unit Offer Studio",
      defaultOfferValidityDays:
        typeof candidate.settings.defaultOfferValidityDays === "number" &&
        candidate.settings.defaultOfferValidityDays > 0
          ? candidate.settings.defaultOfferValidityDays
          : 14,
      theme: candidate.settings.theme === "dark" ? "dark" : "light",
      aiModel:
        typeof candidate.settings.aiModel === "string" && candidate.settings.aiModel.trim()
          ? candidate.settings.aiModel
          : "openai/gpt-4o-mini",
      aiLanguage:
        typeof candidate.settings.aiLanguage === "string" && candidate.settings.aiLanguage.trim()
          ? candidate.settings.aiLanguage
          : "English",
    },
  };

  if (candidate.assets && typeof candidate.assets === "object") {
    memoryAssets.clear();
    void clearIndexedDbAssets().then(async () => {
      for (const [path, dataUrl] of Object.entries(candidate.assets!)) {
        if (typeof dataUrl === "string" && path) {
          memoryAssets.set(path, dataUrl);
          await writeIndexedDbAsset(path, dataUrl);
        }
      }
      syncLocalStorageAssets();
    });
    for (const [path, dataUrl] of Object.entries(candidate.assets)) {
      if (typeof dataUrl === "string" && path) {
        memoryAssets.set(path, dataUrl);
      }
    }
    syncLocalStorageAssets();
  }

  writeData(normalized);
  const current = readCurrentUserId();
  if (current && !normalized.users.some((u) => u.id === current)) {
    const fallbackAdmin =
      normalized.users.find((u) => u.role === "admin") ?? normalized.users[0] ?? null;
    writeCurrentUserId(fallbackAdmin?.id ?? null);
  }
  return normalized;
}

export function resetWorkspaceDemo(): void {
  const seed = createSeedData();
  writeData(seed);
  if (canUseStorage()) {
    try {
      window.localStorage.removeItem(ASSETS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  memoryAssets.clear();
  void clearIndexedDbAssets();
  const current = readCurrentUserId();
  if (current && !seed.users.some((u) => u.id === current)) {
    writeCurrentUserId(ADMIN_ID);
  }
}
