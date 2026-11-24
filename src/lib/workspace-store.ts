import type { OfferSnapshotInput, PaymentScheduleRow } from "@/lib/offer-engine";
import { LEGACY_PAGE_TYPE_TO_SLOT, type StaticSlotKey } from "@/lib/proposal-sequence";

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

export type Project = {
  id: string;
  name: string;
  developer_name: string;
  location: string;
  currency: string;
  status: "setup" | "active" | "archived";
  master_plan_path: string | null;
  brochure_pdf_path: string | null;
  logo_path?: string | null;
  brand_color?: string | null;
  developer_email: string;
  developer_phone: string;
  disclaimer: string;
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
  finishing: string;
  delivery_period: string;
  status: "available" | "reserved" | "sold";
  list_price: number;
  garage_price: number;
  price_valid_until: string | null;
  maintenance_percent: number;
  maintenance_base: "list_price" | "list_plus_garage" | "plan_price";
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
  created_at: string;
  updated_at: string;
};

export type OfferStatus = "draft" | "sent" | "accepted" | "expired";

export type OfferRecord = {
  id: string;
  project_id: string;
  unit_id: string | null;
  created_by: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  agent_name: string;
  agent_contact: string;
  offer_date: string;
  valid_until: string;
  note: string;
  status?: OfferStatus;
  snapshot: OfferSnapshotInput;
  created_at: string;
};

export type WorkspaceSettings = {
  companyName: string;
  defaultOfferValidityDays: number;
  theme: "light" | "dark";
  aiModel?: string;
  aiLanguage?: string;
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
    brochure_pdf_path: null,
    logo_path: null,
    brand_color: "#1A3C34",
    developer_email: "sales@northline-residences.example",
    developer_phone: "+1 555 0148",
    disclaimer:
      "All prices, unit availability, specifications, and installment schedules shown in this proposal are subject to final reservation agreement and developer confirmation.",
    created_by: ADMIN_ID,
    created_at: now,
    updated_at: now,
  };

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
    created_at: now,
    updated_at: now,
  };

  const sampleType3BR: BuildingType = {
    id: SAMPLE_TYPE_3BR_ID,
    project_id: SAMPLE_PROJECT_ID,
    name: "3-Bedroom Corner Suite",
    floor_plan_path: SAMPLE_FLOOR_PLAN_URL,
    specifications: [{ floor: "Typical (Floors 2–6)", area: 118, bedrooms: 3 }],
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
    paymentPlans: [
      samplePlanStandard,
      {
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
      },
    ],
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

let memoryData: WorkspaceData | null = null;
let memoryUserId: string | null = null;
const memoryAssets = new Map<string, string>();
const listeners = new Set<() => void>();

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readData(): WorkspaceData {
  if (canUseStorage()) {
    try {
      const raw = window.localStorage.getItem(DATA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WorkspaceData;
        return {
          ...parsed,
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

function isAssetReferenced(data: WorkspaceData, path: string): boolean {
  if (
    data.projects.some(
      (p) => p.master_plan_path === path || p.brochure_pdf_path === path || p.logo_path === path,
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
      const projMaster = o.snapshot.project["master_plan_path"];
      const projLogo = o.snapshot.project["logo_path"];
      const typeFloor = o.snapshot.buildingType?.["floor_plan_path"];
      if (projMaster === path || projLogo === path || typeFloor === path) return true;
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
    if (!path || !path.startsWith("local://")) continue;
    if (!isAssetReferenced(data, path)) {
      memoryAssets.delete(path);
      syncLocalStorageAssets();
      void deleteIndexedDbAsset(path);
    }
  }
}

function emitChange(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeWorkspace(listener: () => void): () => void {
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
  const role: AppRole = invite ? invite.role : data.users.length === 0 ? "admin" : "admin";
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
    brochure_pdf_path: null,
    logo_path: null,
    brand_color: input.brand_color?.trim() || "#1A3C34",
    developer_email: input.developer_email.trim(),
    developer_phone: input.developer_phone.trim(),
    disclaimer: input.disclaimer.trim(),
    created_by: current.id,
    created_at: now,
    updated_at: now,
  };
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
  pruneUnreferencedAssets(data, [
    current.master_plan_path,
    current.logo_path,
    current.brochure_pdf_path,
  ]);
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
    targetProject?.master_plan_path,
    targetProject?.logo_path,
    targetProject?.brochure_pdf_path,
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
  }>,
): void {
  const data = readData();
  const now = new Date().toISOString();
  const removed = data.brochurePages.filter((p) => p.project_id === projectId);
  data.brochurePages = data.brochurePages.filter((p) => p.project_id !== projectId);
  for (const row of pages) {
    data.brochurePages.push({
      id: crypto.randomUUID(),
      project_id: projectId,
      page_number: row.page_number,
      image_path: row.image_path,
      page_type: row.page_type,
      slot_key: row.slot_key ?? LEGACY_PAGE_TYPE_TO_SLOT[row.page_type] ?? null,
      include_in_offer: row.include_in_offer,
      created_at: now,
    });
  }
  writeData(data);
  pruneUnreferencedAssets(
    data,
    removed.map((p) => p.image_path),
  );
}

export function addBrochurePage(
  projectId: string,
  imagePath: string,
  slotKey?: StaticSlotKey | null,
): BrochurePage {
  const data = readData();
  const projectPages = data.brochurePages.filter((p) => p.project_id === projectId);
  const nextNumber = projectPages.reduce((max, p) => Math.max(max, p.page_number), 0) + 1;
  const page: BrochurePage = {
    id: crypto.randomUUID(),
    project_id: projectId,
    page_number: nextNumber,
    image_path: imagePath,
    page_type: nextNumber === 1 ? "cover" : "overview",
    slot_key: slotKey ?? (nextNumber === 1 ? "cover" : "overview"),
    include_in_offer: true,
    created_at: new Date().toISOString(),
  };
  data.brochurePages.push(page);
  writeData(data);
  return page;
}

export function appendBrochurePages(
  projectId: string,
  pages: Array<{
    image_path: string;
    page_type?: BrochurePage["page_type"];
    slot_key?: StaticSlotKey | null;
    include_in_offer?: boolean;
  }>,
): BrochurePage[] {
  const data = readData();
  const now = new Date().toISOString();
  const existing = data.brochurePages.filter((p) => p.project_id === projectId);
  let nextNumber = existing.reduce((max, p) => Math.max(max, p.page_number), 0) + 1;
  const added: BrochurePage[] = [];
  for (const item of pages) {
    const page: BrochurePage = {
      id: crypto.randomUUID(),
      project_id: projectId,
      page_number: nextNumber,
      image_path: item.image_path,
      page_type: item.page_type ?? (nextNumber === 1 ? "cover" : "overview"),
      slot_key:
        item.slot_key ??
        LEGACY_PAGE_TYPE_TO_SLOT[item.page_type ?? ""] ??
        (nextNumber === 1 ? "cover" : "overview"),
      include_in_offer: item.include_in_offer ?? true,
      created_at: now,
    };
    data.brochurePages.push(page);
    added.push(page);
    nextNumber += 1;
  }
  writeData(data);
  return added;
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
  patch: Partial<Pick<BrochurePage, "page_type" | "slot_key" | "include_in_offer" | "page_number">>,
): void {
  const data = readData();
  const index = data.brochurePages.findIndex((p) => p.id === id);
  if (index < 0) return;
  data.brochurePages[index] = { ...data.brochurePages[index]!, ...patch };
  writeData(data);
}

export function deleteBrochurePage(id: string): void {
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
  pruneUnreferencedAssets(data, [target?.image_path]);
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

export function deleteUnit(id: string): void {
  const data = readData();
  const target = data.units.find((u) => u.id === id);
  data.units = data.units.filter((u) => u.id !== id);
  writeData(data);
  pruneUnreferencedAssets(data, [target?.floor_plan_path]);
}

export function bulkUpdateUnits(
  unitIds: string[],
  options: { status?: Unit["status"]; priceAdjustmentPercent?: number },
): number {
  const idSet = new Set(unitIds);
  if (!idSet.size) return 0;
  const data = readData();
  const now = new Date().toISOString();
  let updatedCount = 0;
  data.units = data.units.map((unit) => {
    if (!idSet.has(unit.id)) return unit;
    updatedCount += 1;
    let nextListPrice = unit.list_price;
    if (
      typeof options.priceAdjustmentPercent === "number" &&
      Number.isFinite(options.priceAdjustmentPercent) &&
      options.priceAdjustmentPercent !== 0
    ) {
      nextListPrice = Math.max(
        1,
        Math.round(unit.list_price * (1 + options.priceAdjustmentPercent / 100)),
      );
    }
    return {
      ...unit,
      status: options.status ?? unit.status,
      list_price: nextListPrice,
      updated_at: now,
    };
  });
  writeData(data);
  return updatedCount;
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

// --- Offers ---
export function listOffers(): OfferRecord[] {
  return [...readData().offers].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createOffer(input: Omit<OfferRecord, "id" | "created_at">): OfferRecord {
  const offer: OfferRecord = {
    ...input,
    status: input.status ?? "sent",
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  };
  const data = readData();
  data.offers.unshift(offer);
  writeData(data);
  return offer;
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
  writeData(data);
  return updated;
}

export function deleteOffer(id: string): void {
  const data = readData();
  const target = data.offers.find((o) => o.id === id);
  data.offers = data.offers.filter((o) => o.id !== id);
  writeData(data);
  if (target) {
    pruneUnreferencedAssets(data, [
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
  }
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
  const assets = readAssetMap();
  return assets.get(path) ?? null;
}

export async function resolveAssetUrlAsync(
  path: string | null | undefined,
): Promise<string | null> {
  const immediate = resolveAssetUrl(path);
  if (immediate) return immediate;
  if (!path) return null;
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
