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
  { key: "project", label: "Project", required: false },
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
  { key: "base_price", label: "Base price", required: false },
  { key: "finishing_price", label: "Finishing price", required: false },
  { key: "club_fee", label: "Club membership fee", required: false },
  { key: "maintenance_percent", label: "Maintenance %", required: false },
  { key: "maintenance_base", label: "Maintenance base", required: false },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
export type ImportMapping = Record<ImportField, string>;
export type PreparedUnit = Omit<Unit, "id" | "created_at" | "updated_at">;

/**
 * Fields that are money.
 *
 * A price-shaped header belongs to one of these rather than being refused: the
 * mapping pass skips price-like columns for every other field, because a column
 * called "Finishing Price" is not the finishing type.
 */
const PRICE_FIELDS = new Set<ImportField>([
  "list_price",
  "garage_price",
  "base_price",
  "finishing_price",
  "club_fee",
]);

/**
 * Required fields with nothing mapped, by their labels.
 *
 * Building is only required when the file has a building-shaped column at all:
 * a sheet with no block or parcel gets one building for the whole project, so
 * demanding a mapping there would block an import that is perfectly complete.
 */
export function unmappedRequiredFields(
  mapping: ImportMapping,
  headers: string[] = [],
): string[] {
  const buildingColumns = headers.filter((header) => {
    const normalized = normalizeHeader(header);
    return normalized.includes("block") || normalized.includes("parcel") || normalized.includes("building");
  });
  return IMPORT_FIELDS.filter((field) => {
    if (!field.required) return false;
    if (field.key === "building" && !buildingColumns.length) return false;
    return !mapping[field.key];
  }).map((field) => field.label);
}

export function emptyMapping(): ImportMapping {
  const mapping = {} as ImportMapping;
  for (const field of IMPORT_FIELDS) mapping[field.key] = "";
  return mapping;
}

export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    // "Area (m²)", "Price (EGP)", "Built Area (Pricing Structure)": the bracket
    // is a unit or a note, and leaving it in stops "Area (m²)" from matching area.
    .replace(/\([^)]*\)/g, "")
    .replace(/[\s_\-./()#*]/g, "")
    .replace(/[^a-z0-9\u0600-\u06ff]/g, "");
}

const HEADER_ALIASES: Record<ImportField, string[]> = {
  project: ["project", "development", "compound", "phase", "villages", "village"],
  code: ["code", "unitcode", "unit", "unitid", "unitno", "unitnumber", "unitname", "name", "apartment", "apt"],
  building: [
    "building",
    "buildingcode",
    "block",
    "blockname",
    "parcel",
    "parcelname",
    "parcelcommercialname",
    "commercialname",
    "buildingname",
    "tower",
  ],
  building_type: ["buildingtype", "floorplantype", "unittype", "unitconfiguration", "layout", "typology"],
  floor: ["floor", "level", "storey"],
  unit_number: ["unitnumber", "unitno", "door", "unitname"],
  area: [
    "area",
    "sqm",
    "m2",
    "size",
    "builduparea",
    "buildup",
    "builtuparea",
    "builtarea",
    "landarea",
    "buasqm",
    "bua",
    "netarea",
    "totalarea",
    "space",
    "meterspace",
    "unitarea",
    "flatarea",
    "saleablearea",
    "sellablearea",
    "grossarea",
    "aream",
    "sqft",
    "ft2",
  ],
  bedrooms: [
    "bedrooms",
    "bedroom",
    "beds",
    "br",
    "rooms",
    "numberofrooms",
    "noofrooms",
    "bedroomscount",
    "roomscount",
    "numberofbedrooms",
  ],
  finishing: ["finishing", "finish", "finishtype"],
  delivery_period: ["deliveryperiod", "delivery", "handover", "handoverdate"],
  status: ["status", "availability", "state", "salestatus", "statuscode"],
  list_price: [
    "listprice",
    "price",
    "unitprice",
    "totalprice",
    "sellingprice",
    "finalunitprice",
    "grandtotal",
    "unittotal",
    "nominalprice",
    "priceafterdiscount",
    "askingprice",
    "cashprice",
    "netprice",
    "priceegp",
    "totalunitprice",
    "value",
  ],
  garage_price: ["garageprice", "parkingprice", "parking", "garage"],
  base_price: ["baseprice", "baseunitprice", "basepriceegp", "constructionprice"],
  finishing_price: ["finishingprice", "finishprice", "finishingcost", "finishingpriceegp"],
  club_fee: ["clubfee", "clubmembership", "clubmembershipfee", "club"],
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
  // Exporters put their title block, filters and a blank line above the header;
  // a real sheet's header can sit a dozen rows down.
  const limit = Math.min(rows.length, 40);
  for (let index = 0; index < limit; index += 1) {
    const score = headerScore(rows[index] ?? []);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestScore >= 2 ? bestIndex : 0;
}

/**
 * Real sheets end with subtotals, counts and a confidentiality line. None of
 * them are units, and treating them as data is how a 1,400-unit sheet turns into
 * a thousand rejected rows.
 */
const FOOTER_PATTERN =
  /^(total|totals|subtotal|sub-total|grand total|count|number of units|confidential|note|notes|prepared by|for inquiries|all rights reserved)\b/i;

export function isFooterRow(row: string[]): boolean {
  const cells = row.map((cell) => (cell ?? "").trim()).filter(Boolean);
  if (!cells.length) return true;
  const first = cells[0] ?? "";
  if (FOOTER_PATTERN.test(first)) return true;
  const text = cells.join(" ");
  if (/\bconfidential\b/i.test(text)) return true;
  // A row of numbers with no words at all is a subtotal, not a unit.
  return cells.every((cell) => /^[\d.,\s%-]+$/.test(cell));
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

/**
 * Real sheets name columns in long form: "Grand Total (Pricing Structure)",
 * "BUA (SQM)", "Unit Total Price". An exact alias list misses all of them, so a
 * header also matches when it contains an alias as a whole word.
 */
function headerMatches(header: string, field: ImportField): boolean {
  const normalized = normalizeHeader(header);
  if (!normalized) return false;
  const aliases = HEADER_ALIASES[field];
  if (aliases.includes(normalized)) return true;
  return aliases.some((alias) => alias.length >= 4 && normalized.includes(alias));
}

export function suggestMapping(headers: string[]): ImportMapping {
  const mapping = emptyMapping();
  const taken = new Set<number>();
  const normalized = headers.map(normalizeHeader);

  // A block or parcel is a building; a per-unit "Building Name" is not, so it is
  // only used when nothing block-shaped exists.
  if (!mapping.building) {
    const blockIndex = headers.findIndex((header) => {
      const normalized = normalizeHeader(header);
      return normalized.includes("block") || normalized.includes("parcel");
    });
    if (blockIndex >= 0) {
      mapping.building = headers[blockIndex] ?? "";
      taken.add(blockIndex);
    }
  }

  // A price is never the answer for a non-price field: "Finishing price" is not
  // the finishing type, and mapping it there wrote blanks into every unit.
  const isPriceLike = (header: string) => /price|cost|amount|total|value/.test(header);

  // A percentage is a rate, not money and not a fee. SODIC's sheet carries
  // "Maintenance Fees per SQM" (5,769,700 per square metre), which matched the
  // maintenance aliases and was written as a percent: the units table holds a
  // percent to three decimals, so the whole import was refused by the database.
  const isMoneyPerArea = (header: string) =>
    /sqm|sq\.?m|per\s*(square|sq)|persqm|fee|cost|price|amount/.test(header);

  // Area: a sheet usually carries several area columns and the land plot is the
  // one that is empty for apartments. The gross or sellable area is what a unit
  // is sold on, so those are tried before the aliases run.
  if (!mapping.area) {
    const preferred = [
      "unitgrossarea",
      "grossarea",
      "sellableunitarea",
      "sellablearea",
      "saleablearea",
      "bua",
      "builduparea",
      "builtuparea",
      "builtarea",
      "unitarea",
      "netarea",
      "totalarea",
      "aream",
      "area",
      "sqm",
      "size",
      "space",
    ];
    for (const candidate of preferred) {
      const index = normalized.findIndex(
        (header, position) => !taken.has(position) && header === candidate,
      );
      if (index >= 0) {
        mapping.area = headers[index] ?? "";
        taken.add(index);
        break;
      }
    }
  }

  // Exact alias matches first, so "Unit Code" is never beaten by "Unit Type".
  for (const field of IMPORT_FIELDS) {
    // A field the block/parcel pass already answered stays answered: "Building
    // Name" must not take the building back from the real block column.
    if (mapping[field.key]) continue;
    const index = normalized.findIndex(
      (header, position) =>
        !taken.has(position) &&
        Boolean(header) &&
        HEADER_ALIASES[field.key].includes(header) &&
        (PRICE_FIELDS.has(field.key) || !isPriceLike(header)) &&
        (field.key !== "maintenance_percent" || !isMoneyPerArea(header)),
    );
    if (index >= 0) {
      mapping[field.key] = headers[index] ?? "";
      taken.add(index);
    }
  }

  // Then long-form spellings ("Built Area (Pricing Structure)", "BUA (SQM)").
  // Only aliases of six characters or more are used this way: short ones match
  // too much ("unit" inside "Unit Type", "door" inside "Garden / Outdoor").
  for (const field of IMPORT_FIELDS) {
    if (mapping[field.key]) continue;
    const aliases = HEADER_ALIASES[field.key].filter((alias) => alias.length >= 6);
    if (!aliases.length) continue;
    // The longest alias wins, so "Built Area (Pricing Structure)" beats
    // "Land Area (Pricing Structure)" for area instead of whichever came first.
    let best = { index: -1, length: 0 };
    normalized.forEach((header, position) => {
      if (taken.has(position) || !header) return;
      if (isPriceLike(header) && !PRICE_FIELDS.has(field.key)) return;
      if (field.key === "maintenance_percent" && isMoneyPerArea(header)) return;
      for (const alias of aliases) {
        if (!header.includes(alias)) continue;
        // A column that starts with the alias is the one meant: "Built Area
        // (Pricing Structure)" over "Extra BuiltUp Area (Pricing Structure)".
        const score = alias.length + (header.startsWith(alias) ? 100 : 0);
        if (score > best.length) best = { index: position, length: score };
      }
    });
    if (best.index >= 0) {
      mapping[field.key] = headers[best.index] ?? "";
      taken.add(best.index);
    }
  }

  // Only a column that is actually in this file can be mapped to a field. A name
  // that is not among the headers would show in the picker as a column the person
  // cannot find in their sheet, and would read as empty on every row.
  for (const field of IMPORT_FIELDS) {
    const value = mapping[field.key];
    if (value && !headers.includes(value)) mapping[field.key] = "";
  }

  // A workbook with one sheet per project has no Project column: the sheet name
  // is the project, so map that instead of flattening every sheet into one.
  if (!mapping.project) {
    const sheetIndex = normalized.findIndex((header) => header === normalizeHeader(SHEET_COLUMN));
    if (sheetIndex >= 0) mapping.project = headers[sheetIndex] ?? "";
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
  const trimmed = (value ?? "").trim();
  if (!trimmed) return Number.NaN;
  // Excel writes large prices in exponent form ("5.7697E7"). Stripping the
  // characters it does not recognise turns that into 5.76977, which is how a
  // 57,697,000 unit price imported as 5.77.
  const plain = trimmed.replace(/[,\s]/g, "");
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(plain)) {
    const value = Number(plain);
    return Number.isFinite(value) ? value : Number.NaN;
  }
  const cleaned = plain.replace(/[^0-9.\-]/g, "");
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

export type PendingBuilding = { key: string; project: string; code: string };

/**
 * Header cells and data cells do not always line up: workbooks with merged
 * header cells put a name in the first column of the merge while the values sit
 * in a later one. Each numeric column is therefore matched to the column that is
 * actually full of numbers near where its name says it should be. Only that
 * column moves, so a sheet whose price is five columns off still imports its
 * area, code and floor correctly.
 */
function refineNumericColumn(
  headers: string[],
  rows: string[][],
  startIndex: number,
  minimum: number,
): number {
  let best = startIndex;
  let bestScore = 0;
  let startScore = 0;
  for (const row of rows.slice(0, 300)) {
    const value = numberFrom(row[startIndex] ?? "");
    if (Number.isFinite(value) && value >= minimum) startScore += 1;
  }
  for (let offset = -6; offset <= 6; offset += 1) {
    const index = startIndex + offset;
    if (index < 0 || index >= headers.length) continue;
    let score = 0;
    for (const row of rows.slice(0, 300)) {
      const value = numberFrom(row[index] ?? "");
      if (Number.isFinite(value) && value >= minimum) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  // Only move when the candidate is clearly better than where the name points,
  // never on a tie: a blank column must stay blank rather than borrow a number
  // from the column beside it.
  if (best === startIndex) return startIndex;
  const clearlyBetter = bestScore > startScore && bestScore - startScore >= 3;
  return clearlyBetter ? best : startIndex;
}

export type ImportPlan = {
  headerRow: number;
  /** Projects the sheet names that do not exist yet. */
  projectsToCreate: string[];
  /** Buildings the sheet names that do not exist yet, with the project they belong to. */
  buildingsToCreate: PendingBuilding[];
  /** Floor-plan types the sheet names that do not exist yet. */
  buildingTypesToCreate: Array<{ key: string; project: string; name: string }>;
  /** Currency the sheet names, or EGP: this is an Egyptian market app. */
  currency: string;
  /** How the building was decided, in one line for the preview. */
  buildingStrategy: "column" | "project";
  buildingStrategyNote: string;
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
  { key: "base_price", label: "Base price" },
  { key: "finishing_price", label: "Finishing price" },
  { key: "club_fee", label: "Club membership fee" },
  { key: "price_valid_until", label: "Price valid until" },
  { key: "maintenance_percent", label: "Maintenance %" },
  { key: "maintenance_base", label: "Maintenance base" },
];

function sameValue(key: keyof Unit, before: unknown, after: unknown): boolean {
  if (
    key === "area" ||
    key === "list_price" ||
    key === "garage_price" ||
    key === "base_price" ||
    key === "finishing_price" ||
    key === "club_fee" ||
    key === "maintenance_percent"
  ) {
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
  /** Projects that already exist, so a sheet can name them. */
  projects?: Array<{ id: string; name: string }>;
  /** Columns the sheet does not carry are left alone on existing units. */
  headerRow?: number;
}): ImportPlan {
  const { rows, headers, mapping, projectId, buildings, buildingTypes, existingUnits } = input;
  const projects = input.projects ?? [];
  const currencyHeader = headers.find((header) => normalizeHeader(header) === "currency") ?? "";
  const currencyFromSheet = currencyHeader
    ? (rows.find((row) => (row[headers.indexOf(currencyHeader)] ?? "").trim())?.[
        headers.indexOf(currencyHeader)
      ] ?? "").trim()
    : "";
  const currency = (currencyFromSheet || "EGP").toUpperCase();

  const projectsToCreate: string[] = [];
  const buildingsToCreate: PendingBuilding[] = [];
  const buildingTypesToCreate: Array<{ key: string; project: string; name: string }> = [];
  const issues: string[] = [];
  let percentRejected = 0;
  const added: PreparedUnit[] = [];
  const changed: UnitChange[] = [];
  let unchanged = 0;

  const buildingByCode = new Map(buildings.map((b) => [b.code.trim().toLowerCase(), b.id]));
  const buildingById = new Map(buildings.map((b) => [b.id, b.code]));
  const typeByName = new Map(buildingTypes.map((t) => [t.name.trim().toLowerCase(), t.id]));
  const typeById = new Map(buildingTypes.map((t) => [t.id, t.name]));
  const existingByCode = new Map(
    existingUnits.map((u) => [`${u.project_id}:${u.code.trim().toLowerCase()}`, u]),
  );
  const seen = new Set<string>();

  const columnIndex = new Map<ImportField, number>();
  for (const field of IMPORT_FIELDS) {
    const base = headers.indexOf(mapping[field.key]);
    if (base >= 0) columnIndex.set(field.key, base);
  }
  for (const field of ["area", "list_price"] as const) {
    const base = columnIndex.get(field);
    if (base === undefined) continue;
    columnIndex.set(field, refineNumericColumn(headers, rows, base, 1));
  }
  const baseIndex = new Map<ImportField, number>();
  for (const field of IMPORT_FIELDS) {
    const base = headers.indexOf(mapping[field.key]);
    if (base >= 0) baseIndex.set(field.key, base);
  }
  // A column that is almost unique per row is a unit name, not a building.
  const buildingHeader = mapping.building;
  const buildingValues = buildingHeader
    ? new Set(
        rows
          .map((row) => {
            const index = headers.indexOf(buildingHeader);
            return index < 0 ? "" : (row[index] ?? "").trim().toLowerCase();
          })
          .filter(Boolean),
      )
    : new Set<string>();
  // A handful of distinct values is a set of buildings however few rows there
  // are; hundreds of them on a sheet of thousands is a unit name.
  const buildingIsPerUnit =
    buildingHeader.length > 0 &&
    buildingValues.size >= 20 &&
    (buildingValues.size > 200 || buildingValues.size > rows.length * 0.4);
  const buildingStrategy: "column" | "project" = buildingIsPerUnit ? "project" : "column";
  const buildingStrategyNote = buildingIsPerUnit
    ? `The sheet's building column holds a name per unit (${buildingValues.size} different values), so one building per project is created instead.`
    : buildingHeader
      ? `Buildings come from the sheet's "${buildingHeader}" column.`
      : "The sheet has no building column, so one building per project is created.";

  const read = (row: string[], field: ImportField): string => {
    const index = columnIndex.get(field);
    if (index === undefined) return "";
    const value = (row[index] ?? "").trim();
    if (value) return value;
    // Some sheets change layout partway down (a second project with its own
    // columns); fall back to where the header says the column is before giving up.
    const base = baseIndex.get(field);
    if (base !== undefined && base !== index) return (row[base] ?? "").trim();
    return value;
  };

  const baseLine = (input.headerRow ?? 0) + 2;

  // Merged cells: a project or building name is written once and the rows under
  // it are blank. Carrying the value down is what makes those rows belong to the
  // right project instead of inventing one called "Subtotal".
  // The sheet's own label for the unit: a per-unit "Building Name" column is not
  // a building (one per project is used instead), but it is what the sales team
  // calls the unit, so it is kept and shown next to the code. A unit's own name
  // column is not kept: it is usually the code again.
  const labelHeader =
    headers.find((header) => {
      const normalized = normalizeHeader(header);
      return normalized === "buildingname" || normalized === "buildinglabel";
    }) ?? "";
  const labelIndex =
    labelHeader && labelHeader !== mapping.building ? headers.indexOf(labelHeader) : -1;

  let lastProject = "";
  let lastBuilding = "";
  let lastLabel = "";
  const filledRows = rows.map((row) => {
    const copy = [...row];
    if (mapping.project) {
      const index = headers.indexOf(mapping.project);
      if (index >= 0) {
        const value = (copy[index] ?? "").trim();
        if (value) lastProject = value;
        else if (lastProject) copy[index] = lastProject;
      }
    }
    if (mapping.building) {
      const index = headers.indexOf(mapping.building);
      if (index >= 0) {
        const value = (copy[index] ?? "").trim();
        if (value) lastBuilding = value;
        else if (lastBuilding) copy[index] = lastBuilding;
      }
    }
    // The sheet's building label is written once for a block of units, so it is
    // carried down the same way.
    if (labelIndex >= 0) {
      const value = (copy[labelIndex] ?? "").trim();
      if (value) lastLabel = value;
      else if (lastLabel) copy[labelIndex] = lastLabel;
    }
    return copy;
  });

  filledRows.forEach((row, index) => {
    const line = index + baseLine;
    // Footer detection runs on the row as written: carrying a building name down
    // would otherwise make a subtotal row look like a unit.
    if (isFooterRow(rows[index] ?? row)) return;
    const code = read(row, "code");
    if (!code) {
      // A row with data but no code is worth reporting; a blank one is noise.
      if (row.some((cell) => cell !== "")) issues.push(`Row ${line}: no unit code, skipped.`);
      return;
    }
    const key = code.toLowerCase();

    const projectName = read(row, "project");
    const buildingCode = read(row, "building");
    const typeName = read(row, "building_type");

    // The row's project: the one the sheet names, or the project the page is on.
    let rowProjectId = projectId;
    let rowProjectName = projects.find((item) => item.id === projectId)?.name ?? "";
    if (mapping.project && projectName) {
      const match = projects.find(
        (item) => item.name.trim().toLowerCase() === projectName.toLowerCase(),
      );
      if (match) {
        rowProjectId = match.id;
        rowProjectName = match.name;
      } else {
        rowProjectId = `new-project:${projectName}`;
        rowProjectName = projectName;
        if (!projectsToCreate.some((name) => name.toLowerCase() === projectName.toLowerCase())) {
          projectsToCreate.push(projectName);
        }
      }
    }

    const seenKey = `${rowProjectId}:${key}`;
    if (seen.has(seenKey)) {
      issues.push(`Row ${line}: unit code “${code}” appears more than once in the sheet.`);
      return;
    }
    seen.add(seenKey);
    const areaText = read(row, "area");
    const priceText = read(row, "list_price");
    const area = numberFrom(areaText);
    const price = numberFrom(priceText);
    const existing = existingByCode.get(`${rowProjectId}:${key}`);

    // For a new unit the essentials must be there; for an existing one the
    // sheet may carry only the columns that changed.
    if (!existing) {
      const rowIssues: string[] = [];
      // A building that does not exist yet is created from the sheet, so it is
      // not a problem to report; the preview lists it as a new building.
      if (mapping.building && !buildingCode) rowIssues.push("building is missing");
      // Required means refused, not silently zero: a unit is never written with
      // no area or no price.
      // A sheet with no area column is imported without areas, and the preview
      // says so; a sheet that has the column but a bad cell is refused.
      if (mapping.area && (!Number.isFinite(area) || area <= 0)) {
        rowIssues.push("area is not a number");
      }
      if (!Number.isFinite(price) || price <= 0) {
        rowIssues.push(
          mapping.list_price
            ? "list price is not a number"
            : "the sheet has no list price column mapped",
        );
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
      if (matched) {
        buildingTypeId = matched;
      } else {
        // A type the sheet names is created rather than rejected: real sheets
        // carry dozens of names that only exist in the sheet.
        const typeKey = `new-type:${rowProjectId}:${typeName}`;
        buildingTypeId = typeKey;
        if (!buildingTypesToCreate.some((item) => item.key === typeKey)) {
          buildingTypesToCreate.push({ key: typeKey, project: rowProjectId, name: typeName });
        }
      }
    }

    const fields: Partial<PreparedUnit> = {};
    if (!mapping.building || !buildingCode || buildingStrategy === "project") {
      // No building column: the units still need a building, so one per project
      // is created and the preview says so.
      // One building per project, named after the project.
      const projectLabel =
        projects.find((item) => item.id === rowProjectId)?.name ??
        (rowProjectId.startsWith("new-project:")
          ? rowProjectId.slice("new-project:".length)
          : "Main");
      const key = `new-building:${rowProjectId}:${projectLabel}`;
      fields.building_id = key;
      if (!buildingsToCreate.some((item) => item.key === key)) {
        buildingsToCreate.push({ key, project: rowProjectId, code: projectLabel });
      }
    }
    if (mapping.building && buildingCode && buildingStrategy === "column") {
      const existingBuilding = buildings.find(
        (item) =>
          item.code.trim().toLowerCase() === buildingCode.toLowerCase() &&
          (rowProjectId.startsWith("new-project:") || item.project_id === rowProjectId),
      );
      if (existingBuilding) {
        fields.building_id = existingBuilding.id;
      } else {
        // Created during apply, then the units point at it.
        const key = `new-building:${rowProjectId}:${buildingCode}`;
        fields.building_id = key;
        if (!buildingsToCreate.some((item) => item.key === key)) {
          buildingsToCreate.push({ key, project: rowProjectId, code: buildingCode });
        }
      }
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
    // The split and the club membership: read only when the sheet carries the
    // column, so an import without them leaves the unit exactly as it was.
    for (const key of ["base_price", "finishing_price", "club_fee"] as const) {
      if (!mapping[key]) continue;
      const amount = numberFrom(read(row, key));
      if (Number.isFinite(amount)) fields[key] = Math.max(0, amount);
    }
    if (mapping.price_valid_until) fields.price_valid_until = dateFrom(read(row, "price_valid_until"));
    if (mapping.maintenance_percent) {
      const percent = numberFrom(read(row, "maintenance_percent"));
      // A percent over 100 is not a percent: the column holds a fee or a total,
      // and writing it would fail the units table's three-decimal percent column.
      if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
        fields.maintenance_percent = percent;
      } else if (Number.isFinite(percent) && percent > 100) {
        percentRejected += 1;
      }
    }
    if (maintenanceBase) fields.maintenance_base = maintenanceBase;
    if (labelIndex >= 0) {
      const label = (row[labelIndex] ?? "").trim();
      if (label && label.toLowerCase() !== code.toLowerCase()) fields.source_label = label;
    }

    if (!existing) {
      added.push({
        project_id: rowProjectId,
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
        // Only written when the sheet actually had one, so an import does not
        // depend on the column existing for every deployment.
        ...(fields.source_label ? { source_label: fields.source_label } : {}),
        ...(fields.base_price !== undefined ? { base_price: fields.base_price } : {}),
        ...(fields.finishing_price !== undefined ? { finishing_price: fields.finishing_price } : {}),
        ...(fields.club_fee !== undefined ? { club_fee: fields.club_fee } : {}),
      } as PreparedUnit);
      return;
    }

    const changes: ChangeField[] = [];
    const patch: Partial<Unit> = {};
    for (const field of COMPARE_FIELDS) {
      if (!(field.key in fields)) continue;
      const next = fields[field.key as keyof PreparedUnit];
      const before = existing[field.key];
      // A column the sheet leaves blank means "no opinion", not "erase this".
      if (next === "" || next === null || next === undefined) continue;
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

  const coveredProjects = new Set<string>();
  for (const unit of [...added.map((u) => u.project_id)]) coveredProjects.add(unit);
  for (const change of changed) {
    const found = existingUnits.find((unit) => unit.id === change.unitId);
    if (found) coveredProjects.add(found.project_id);
  }
  if (percentRejected) {
    issues.push(
      `The maintenance column holds a fee, not a percentage, on ${percentRejected} row${
        percentRejected === 1 ? "" : "s"
      }: maintenance left at 0. Map a percentage column if the sheet has one.`,
    );
  }
  const missing = existingUnits.filter(
    (unit) =>
      (coveredProjects.size === 0 || coveredProjects.has(unit.project_id)) &&
      !seen.has(`${unit.project_id}:${unit.code.trim().toLowerCase()}`),
  );

  return {
    headerRow: input.headerRow ?? 0,
    projectsToCreate,
    buildingsToCreate,
    buildingTypesToCreate,
    buildingStrategy,
    buildingStrategyNote,
    currency,
    added,
    changed,
    unchanged,
    missing,
    issues,
    totalRows: rows.length,
  };
}

export type SheetInput = { name: string; rows: string[][] };

export type CombinedSheet = {
  headers: string[];
  rows: string[][];
  sheetNames: string[];
  /** True when a synthetic Sheet column was added, so the sheet name is the project. */
  usedSheetColumn: boolean;
  /** Zero-based row the header was found on in the sheet with the most rows. */
  headerRow: number;
};

export const SHEET_COLUMN = "Sheet";

/**
 * Combine a workbook into one table the mapping screen can handle.
 *
 * Each sheet may have its own header row and its own columns, which is exactly
 * how developers send availability: one sheet per project, or a sheet per phase
 * with different columns. Every sheet's header row is detected on its own, the
 * columns are unioned, and a Sheet column carries the sheet name so a project
 * per sheet is mappable like any other column.
 */
export function combineSheets(sheets: SheetInput[]): CombinedSheet {
  const usable = sheets.filter((sheet) => sheet.rows.some((row) => row.some((cell) => cell)));
  if (!usable.length) {
    return { headers: [], rows: [], sheetNames: [], usedSheetColumn: false, headerRow: 0 };
  }
  const multi = usable.length > 1;
  const headerSet: string[] = [];
  let headerRowOfLargest = 0;
  let largestRowCount = -1;
  const perSheet = usable.map((sheet) => {
    const headerRow = detectHeaderRow(sheet.rows);
    if (sheet.rows.length > largestRowCount) {
      largestRowCount = sheet.rows.length;
      headerRowOfLargest = headerRow;
    }
    const headers = (sheet.rows[headerRow] ?? []).map((cell) => (cell ?? "").trim());
    const dataRows = normalizeRows(sheet.rows.slice(headerRow + 1), headers.length);
    for (const header of headers) {
      if (header && !headerSet.some((item) => item.toLowerCase() === header.toLowerCase())) {
        headerSet.push(header);
      }
    }
    return { name: sheet.name, headers, dataRows };
  });
  const headers = multi ? [SHEET_COLUMN, ...headerSet] : headerSet;
  const rows: string[][] = [];
  for (const sheet of perSheet) {
    for (const row of sheet.dataRows) {
      const cells = headers.map((header) => {
        if (multi && header === SHEET_COLUMN) return sheet.name;
        const index = sheet.headers.findIndex(
          (item) => item.toLowerCase() === header.toLowerCase(),
        );
        return index < 0 ? "" : (row[index] ?? "");
      });
      rows.push(cells);
    }
  }
  return {
    headers,
    rows,
    sheetNames: usable.map((sheet) => sheet.name),
    usedSheetColumn: multi,
    headerRow: headerRowOfLargest,
  };
}
