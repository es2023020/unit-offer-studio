/**
 * Copying a project, so a second phase or a twin development does not start from
 * an empty screen.
 *
 * What a copy is: the project's own settings (developer, currency, location, the
 * proposal dossier with its standard costs and house rules), its buildings, and its
 * units with their areas, prices and terms. What it is not: the original's offers,
 * payment plans, brochure pages, uploaded images or master-plan pins. Offers and
 * plans point at unit ids that a copy does not have, and the images and pins belong
 * to files the original still owns, so copying the paths would let deleting a copy
 * take the original's pictures with it.
 *
 * Every copied unit starts Available with no hold and no offer: a new project's
 * inventory is not sold until someone sells it.
 */
import type { Building, Project, Unit } from "@/lib/workspace-store";

export type CopiedUnit = Omit<
  Unit,
  | "id"
  | "created_at"
  | "updated_at"
  | "project_id"
  | "building_id"
  | "building_type_id"
  | "floor_plan_path"
  | "status"
>;

export type CopiedBuilding = { code: string; units: CopiedUnit[] };

export type ProjectCopy = {
  project: {
    name: string;
    developer_name: string;
    location: string;
    currency: string;
    developer_email: string;
    developer_phone: string;
    disclaimer: string;
    brand_color: string | null;
  };
  /** The dossier minus the buyers: another project's client list is not this one's. */
  dossier: Record<string, unknown>;
  buildings: CopiedBuilding[];
  /** Units that named a building the project no longer has, and so cannot be copied. */
  unitsWithoutBuilding: number;
};

/**
 * The name a copy gets, without colliding with a project that already has it.
 *
 * "Badya" becomes "Badya (copy)", then "Badya (copy 2)", and so on. Names are
 * compared without case or surrounding space, because the database's uniqueness
 * rule is.
 */
export function copyProjectName(base: string, existingNames: string[]): string {
  const clean = base.trim() || "Project";
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const first = `${clean} (copy)`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let n = 2; n < 500; n += 1) {
    const candidate = `${clean} (copy ${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${clean} (copy ${Date.now()})`;
}

/** The unit fields a copy keeps, with the unit itself starting available. */
function copiedUnit(unit: Unit): CopiedUnit {
  return {
    code: unit.code,
    floor: unit.floor,
    unit_number: unit.unit_number,
    area: unit.area,
    bedrooms: unit.bedrooms,
    bathrooms: unit.bathrooms ?? null,
    terrace_area: unit.terrace_area ?? null,
    dressing_room: unit.dressing_room ?? "",
    room_dimensions: unit.room_dimensions ?? [],
    finishing: unit.finishing,
    delivery_period: unit.delivery_period,
    list_price: unit.list_price,
    garage_price: unit.garage_price,
    price_valid_until: unit.price_valid_until,
    maintenance_percent: unit.maintenance_percent,
    maintenance_base: unit.maintenance_base,
    maintenance_source: unit.maintenance_source ?? null,
    source_label: unit.source_label ?? null,
  } as CopiedUnit;
}

export function projectCopy(
  source: {
    project: Project;
    buildings: Building[];
    units: Unit[];
  },
  name?: string,
): ProjectCopy {
  const { project, buildings, units } = source;
  const mine = buildings.filter((building) => building.project_id === project.id);
  const byId = new Map(mine.map((building) => [building.id, building]));
  const copies = new Map<string, CopiedBuilding>(
    mine.map((building) => [building.id, { code: building.code, units: [] }]),
  );
  let unitsWithoutBuilding = 0;
  for (const unit of units) {
    if (unit.project_id !== project.id) continue;
    const copy = copies.get(unit.building_id);
    if (!copy) {
      unitsWithoutBuilding += 1;
      continue;
    }
    copy.units.push(copiedUnit(unit));
  }
  const dossier: Record<string, unknown> = {
    ...((project.proposal_dossier ?? {}) as Record<string, unknown>),
  };
  delete dossier["client_records"];
  return {
    project: {
      name: (name ?? "").trim() || `${project.name} (copy)`,
      developer_name: project.developer_name,
      location: project.location,
      currency: project.currency,
      developer_email: project.developer_email,
      developer_phone: project.developer_phone,
      disclaimer: project.disclaimer,
      brand_color: project.brand_color ?? null,
    },
    dossier,
    buildings: [...copies.values()].filter((building) => building.units.length > 0),
    unitsWithoutBuilding,
  };
}
