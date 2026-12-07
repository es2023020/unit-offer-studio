/**
 * Availability-sheet import: layout detection, column mapping, and a plan that
 * says what will be added, what will change and what the sheet no longer
 * contains.
 *
 * Everything here is pure so the rules can be tested without a browser: the
 * screen shows the plan, the user applies it, and only then does anything get
 * written.
 */
import type { Building, BuildingType, Unit } from "@/lib/workspace-store";

export const IMPORT_FIELDS = [
  { key: "code", label: "Unit code", required: true },
  { key: "building", label: "Building", required: true },
  { key: "building_type", label: "Floor-plan type", required: false },
  { key: "floor", label: "Floor", required: false },
  { key: "unit_number", label: "Unit number", required: false },
  { key: "area", label: "Area", required: true },
  { key: "bedrooms", label: "Bedrooms", required: false },
  { key: "finishing", label: "Finishing", required: false },
  { key: "delivery_period", label: "Delivery period", required: false },
  { key: "status", label: "Availability", required: false },
  { key: "list_price", label: "List price", required: true },
  { key: "garage_price", label: "Garage price", required: false },
  { key: "price_valid_until", label: "Price valid until", required: false },
  { key: "maintenance_percent", label: "Maintenance %", required: false },
  { key: "maintenance_base", label: "Maintenance base", required: false },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
export type ImportMapping = Record<ImportField, string>;
export type PreparedUnit = Omit<Unit, "id" | "created_at" | "updated_at">;

export function emptyMapping(): ImportMapping {
  const mapping = {} as ImportMapping;
  for (const field of IMPORT_FIELDS) mapping[field.key] = "";
  return mapping;
}

export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s_\-./()#*]/g, "")
    .replace(/[^a-z0-9\u0600-\u06ff]/g, "");
}

const HEADER_ALIASES: Record<ImportField, string[]> = {
  code: ["code", "unitcode", "unit", "unitid", "unitno", "unitnumber", "apartment", "apt"],
  building: ["building", "buildingcode", "block", "buildingname", "tower"],
  building_type: ["buildingtype", "floorplantype", "unittype", "type", "layout", "typology"],
  floor: ["floor", "level", "storey"],
  unit_number: ["unitnumber", "number", "door", "unitno", "no"],
  area: ["area", "sqm", "m2", "size", "builduparea", "bua", "netarea"],
  bedrooms: ["bedrooms", "bedroom", "beds", "br", "rooms"],
  finishing: ["finishing", "finish", "finishtype"],
  delivery_period: ["deliveryperiod", "delivery", "handover", "handoverdate"],
  status: ["status", "availability", "state", "salestatus"],
  list_price: ["listprice", "price", "unitprice", "totalprice", "sellingprice"],
  garage_price: ["garageprice", "parkingprice", "parking", "garage"],
  price_valid_until: ["pricevaliduntil", "validuntil", "pricevalidity", "validto"],
  maintenance_percent: ["maintenancepercent", "maintenance", "hoa", "maintenancepct"],
  maintenance_base: ["maintenancebase", "maintbase", "maintenancebasis", "maintenanceon"],
};

/** How many known columns a row's cells match; used to find the header row. */
function headerScore(row: string[]): number {
  let score = 0;
  for (const cell of row) {
    const normalized = normalizeHeader(cell ?? "");
    if (!normalized) continue;
    for (const field of IMPORT_FIELDS) {
      if (HEADER_ALIASES[field.key].includes(normalized)) {
        score += 1;
        break;
      }
    }
  }
  return score;
}

/**
 * Availability sheets usually open with a title, a date and a blank line before
 * the real header. Take the first row in the top ten that looks most like a
 * header, and require at least two recognised columns so a title row that
 * happens to contain the word "units" is not mistaken for one.
 */
export function detectHeaderRow(rows: string[][]): number {
  let bestIndex = 0;
  let bestScore = 0;
  const limit = Math.min(rows.length, 10);
  for (let index = 0; index < limit; index += 1) {
    const score = headerScore(rows[index] ?? []);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestScore >= 2 ? bestIndex : 0;
}

/** Trim each row to the header width and drop rows that are entirely empty. */
export function normalizeRows(rows: string[][], width: number): string[][] {
  return rows
    .map((row) => {
      const cells = row.slice(0, width).map((cell) => (cell ?? "").trim());
      while (cells.length < width) cells.push("");
      return cells;
    })
    .filter((row) => row.some((cell) => cell !== ""));
}

export function suggestMapping(headers: string[]): ImportMapping {
  const mapping = emptyMapping();
  const normalized = headers.map(normalizeHeader);
  for (const field of IMPORT_FIELDS) {
    const index = normalized.findIndex((header) => HEADER_ALIASES[field.key].includes(header));
    if (index >= 0) mapping[field.key] = headers[index] ?? "";
  }
  return mapping;
}

const STATUS_ALIASES: Record<string, Unit["status"]> = {
  available: "available",
  avail: "available",
  open: "available",
  free: "available",
  reserved: "reserved",
  reserve: "reserved",
  hold: "reserved",
  held: "reserved",
  sold: "sold",
  closed: "sold",
  soldout: "sold",
};

const MAINTENANCE_ALIASES: Record<string, Unit["maintenance_base"]> = {
  list_plus_garage: "list_plus_garage",
  listplusgarage: "list_plus_garage",
  listgarage: "list_plus_garage",
  list_price: "list_price",
  listprice: "list_price",
  list: "list_price",
  plan_price: "plan_price",
  planprice: "plan_price",
  discounted: "plan_price",
  discountedunitprice: "plan_price",
};

function numberFrom(value: string): number {
  const cleaned = (value ?? "").replace(/[^0-9.\-]/g, "");
  if (!cleaned) return Number.NaN;
  return Number(cleaned);
}

function dateFrom(value: string): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  // Excel serial dates arrive as a plain number.
  if (/^\d{4,5}$/.test(trimmed)) {
    const serial = Number(trimmed);
    const epoch = Date.UTC(1899, 11, 30);
    return new Date(epoch + serial * 86_400_000).toISOString().slice(0, 10);
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return trimmed;
}

export type ChangeField = {
  key: keyof Unit;
  label: string;
  from: string;
  to: string;
};

export type UnitChange = {
  unitId: string;
  code: string;
  changes: ChangeField[];
  patch: Partial<Unit>;
};

export type ImportPlan = {
  headerRow: number;
  added: PreparedUnit[];
  changed: UnitChange[];
  unchanged: number;
  missing: Unit[];
  issues: string[];
  totalRows: number;
};

const COMPARE_FIELDS: Array<{ key: keyof Unit; label: string }> = [
  { key: "building_id", label: "Building" },
  { key: "building_type_id", label: "Floor-plan type" },
  { key: "floor", label: "Floor" },
  { key: "unit_number", label: "Unit number" },
  { key: "area", label: "Area" },
  { key: "bedrooms", label: "Bedrooms" },
  { key: "finishing", label: "Finishing" },
  { key: "delivery_period", label: "Delivery period" },
  { key: "status", label: "Availability" },
  { key: "list_price", label: "List price" },
  { key: "garage_price", label: "Garage price" },
  { key: "price_valid_until", label: "Price valid until" },
  { key: "maintenance_percent", label: "Maintenance %" },
  { key: "maintenance_base", label: "Maintenance base" },
];

function sameValue(key: keyof Unit, before: unknown, after: unknown): boolean {
  if (key === "area" || key === "list_price" || key === "garage_price" || key === "maintenance_percent") {
    return Math.abs(Number(before ?? 0) - Number(after ?? 0)) < 0.005;
  }
  return (before ?? "") === (after ?? "");
}

/**
 * Build the plan the user reviews: rows that match an existing unit become a
 * change (only the fields that differ), rows with a new code are additions, and
 * units the sheet no longer lists are reported as missing rather than deleted.
 */
export function buildImportPlan(input: {
  rows: string[][];
  headers: string[];
  mapping: ImportMapping;
  projectId: string;
  buildings: Building[];
  buildingTypes: BuildingType[];
  existingUnits: Unit[];
  /** Columns the sheet does not carry are left alone on existing units. */
  headerRow?: number;
}): ImportPlan {
  const { rows, headers, mapping, projectId, buildings, buildingTypes, existingUnits } = input;
  const issues: string[] = [];
  const added: PreparedUnit[] = [];
  const changed: UnitChange[] = [];
  let unchanged = 0;

  const buildingByCode = new Map(buildings.map((b) => [b.code.trim().toLowerCase(), b.id]));
  const buildingById = new Map(buildings.map((b) => [b.id, b.code]));
  const typeByName = new Map(buildingTypes.map((t) => [t.name.trim().toLowerCase(), t.id]));
  const typeById = new Map(buildingTypes.map((t) => [t.id, t.name]));
  const existingByCode = new Map(existingUnits.map((u) => [u.code.trim().toLowerCase(), u]));
  const seen = new Set<string>();

  const read = (row: string[], field: ImportField): string => {
    const header = mapping[field];
    if (!header) return "";
    const index = headers.indexOf(header);
    return index < 0 ? "" : (row[index] ?? "").trim();
  };

  const baseLine = (input.headerRow ?? 0) + 2;

  rows.forEach((row, index) => {
    const line = index + baseLine;
    const code = read(row, "code");
    if (!code) {
      // A row with data but no code is worth reporting; a blank one is noise.
      if (row.some((cell) => cell !== "")) issues.push(`Row ${line}: no unit code, skipped.`);
      return;
    }
    const key = code.toLowerCase();
    if (seen.has(key)) {
      issues.push(`Row ${line}: unit code “${code}” appears more than once in the sheet.`);
      return;
    }
    seen.add(key);

    const buildingCode = read(row, "building");
    const typeName = read(row, "building_type");
    const areaText = read(row, "area");
    const priceText = read(row, "list_price");
    const area = numberFrom(areaText);
    const price = numberFrom(priceText);
    const existing = existingByCode.get(key);

    // For a new unit the essentials must be there; for an existing one the
    // sheet may carry only the columns that changed.
    if (!existing) {
      const rowIssues: string[] = [];
      if (mapping.building && buildingCode && !buildingByCode.has(buildingCode.toLowerCase())) {
        rowIssues.push(`unknown building “${buildingCode}”`);
      }
      if (mapping.building && !buildingCode) rowIssues.push("building is missing");
      if (mapping.area && (!Number.isFinite(area) || area <= 0)) {
        rowIssues.push("area is missing or not a number");
      }
      if (mapping.list_price && (!Number.isFinite(price) || price <= 0)) {
        rowIssues.push("list price is missing or not a number");
      }
      if (rowIssues.length) {
        issues.push(`Row ${line} (${code}): ${rowIssues.join(", ")}.`);
        return;
      }
    }

    const statusText = read(row, "status").toLowerCase();
    const status = statusText ? STATUS_ALIASES[normalizeHeader(statusText)] : undefined;
    if (statusText && !status) {
      issues.push(`Row ${line} (${code}): unknown availability “${read(row, "status")}”.`);
      return;
    }
    const maintenanceText = read(row, "maintenance_base");
    const maintenanceBase = maintenanceText
      ? MAINTENANCE_ALIASES[normalizeHeader(maintenanceText)]
      : undefined;
    if (maintenanceText && !maintenanceBase) {
      issues.push(`Row ${line} (${code}): unknown maintenance base “${maintenanceText}”.`);
      return;
    }
    let buildingTypeId: string | null | undefined;
    if (mapping.building_type && typeName) {
      const matched = typeByName.get(typeName.toLowerCase());
      if (!matched) {
        issues.push(`Row ${line} (${code}): unknown floor-plan type “${typeName}”.`);
        return;
      }
      buildingTypeId = matched;
    }

    const fields: Partial<PreparedUnit> = {};
    if (mapping.building && buildingCode) {
      const buildingId = buildingByCode.get(buildingCode.toLowerCase());
      if (buildingId) fields.building_id = buildingId;
    }
    if (buildingTypeId !== undefined) fields.building_type_id = buildingTypeId;
    if (mapping.floor) fields.floor = read(row, "floor");
    if (mapping.unit_number) fields.unit_number = read(row, "unit_number");
    if (mapping.area && Number.isFinite(area)) fields.area = area;
    if (mapping.bedrooms) fields.bedrooms = Math.max(0, Math.trunc(numberFrom(read(row, "bedrooms")) || 0));
    if (mapping.finishing) fields.finishing = read(row, "finishing");
    if (mapping.delivery_period) fields.delivery_period = read(row, "delivery_period");
    if (status) fields.status = status;
    if (mapping.list_price && Number.isFinite(price)) fields.list_price = price;
    if (mapping.garage_price) {
      const garage = numberFrom(read(row, "garage_price"));
      if (Number.isFinite(garage)) fields.garage_price = Math.max(0, garage);
    }
    if (mapping.price_valid_until) fields.price_valid_until = dateFrom(read(row, "price_valid_until"));
    if (mapping.maintenance_percent) {
      const percent = numberFrom(read(row, "maintenance_percent"));
      if (Number.isFinite(percent)) fields.maintenance_percent = Math.max(0, percent);
    }
    if (maintenanceBase) fields.maintenance_base = maintenanceBase;

    if (!existing) {
      added.push({
        project_id: projectId,
        building_id: fields.building_id ?? "",
        building_type_id: fields.building_type_id ?? null,
        code,
        floor: fields.floor ?? "",
        unit_number: fields.unit_number ?? "",
        area: fields.area ?? 0,
        bedrooms: fields.bedrooms ?? 0,
        finishing: fields.finishing ?? "",
        delivery_period: fields.delivery_period ?? "",
        status: fields.status ?? "available",
        list_price: fields.list_price ?? 0,
        garage_price: fields.garage_price ?? 0,
        price_valid_until: fields.price_valid_until ?? null,
        maintenance_percent: fields.maintenance_percent ?? 0,
        maintenance_base: fields.maintenance_base ?? "list_plus_garage",
      } as PreparedUnit);
      return;
    }

    const changes: ChangeField[] = [];
    const patch: Partial<Unit> = {};
    for (const field of COMPARE_FIELDS) {
      if (!(field.key in fields)) continue;
      const next = fields[field.key as keyof PreparedUnit];
      const before = existing[field.key];
      if (sameValue(field.key, before, next)) continue;
      const label = (value: unknown): string => {
        if (value == null || value === "") return "—";
        if (field.key === "building_id") return buildingById.get(String(value)) ?? String(value);
        if (field.key === "building_type_id") return typeById.get(String(value)) ?? String(value);
        return String(value);
      };
      changes.push({ key: field.key, label: field.label, from: label(before), to: label(next) });
      (patch as Record<string, unknown>)[field.key as string] = next;
    }
    if (changes.length) {
      changed.push({ unitId: existing.id, code: existing.code, changes, patch });
    } else {
      unchanged += 1;
    }
  });

  const missing = existingUnits.filter((unit) => !seen.has(unit.code.trim().toLowerCase()));

  return {
    headerRow: input.headerRow ?? 0,
    added,
    changed,
    unchanged,
    missing,
    issues,
    totalRows: rows.length,
  };
}
