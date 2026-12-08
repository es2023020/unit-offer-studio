/**
 * What a project still needs before an offer made from it is worth sending.
 *
 * The panel tracked two things: the unnumbered plan and the floor plans. An offer
 * built from a project with no unit price, no payment plan, no brochure image or
 * no client still printed, and every one of those is a page that goes out wrong or
 * blank. Each step now names the thing to fix, and the count is the count of what
 * the database actually holds.
 */
export type ReadinessStepModel = {
  key: string;
  label: string;
  detail: string;
  done: boolean;
};

type FloorType = { floor_plan_path?: string | null };

export type ReadinessInput = {
  project: {
    unnumbered_master_plan_path?: string | null;
  } | null;
  types: FloorType[];
  /** The project's units, as the stored rows read. */
  units?: Array<{ list_price?: number | null }>;
  /** Payment plans that belong to this project. */
  plans?: Array<{ project_id?: string }>;
  /** The project's brochure pages. */
  brochurePages?: Array<{ image_path?: string | null }>;
  /** Clients saved on the project's dossier. */
  clients?: Array<{ name?: string }>;
  accessPage: number;
  unitPlanPage: number;
  floorPlanPage: number;
};

function priced(units: Array<{ list_price?: number | null }>): number {
  return units.filter((unit) => Number(unit.list_price ?? 0) > 0).length;
}

export function projectReadiness(input: ReadinessInput): ReadinessStepModel[] {
  const project = input.project;
  const withFloorPlan = input.types.filter((type) => Boolean(type.floor_plan_path));
  const units = input.units ?? [];
  const plans = input.plans ?? [];
  const pages = input.brochurePages ?? [];
  const namedClients = (input.clients ?? []).filter((client) => Boolean(client.name?.trim()));
  const pricedUnits = priced(units);
  const pagesWithImage = pages.filter((page) => Boolean(page.image_path)).length;

  return [
    {
      key: "unit_price",
      label: `Unit prices (Page ${input.unitPlanPage})`,
      detail: units.length
        ? `${pricedUnits}/${units.length} units priced`
        : "Add units with their prices",
      done: pricedUnits > 0,
    },
    {
      key: "payment_plan",
      label: "Payment plan",
      detail: plans.length
        ? `${plans.length} payment plan${plans.length === 1 ? "" : "s"}`
        : "Add a payment plan",
      done: plans.length > 0,
    },
    {
      key: "unnumbered_plan",
      label: `Unnumbered plan (Page ${input.accessPage})`,
      detail: project?.unnumbered_master_plan_path
        ? `Page ${input.accessPage} unnumbered plan ready`
        : "Upload unnumbered site plan",
      done: Boolean(project?.unnumbered_master_plan_path),
    },
    {
      key: "floor_plans",
      label: `Floor plans (Page ${input.floorPlanPage})`,
      detail: input.types.length
        ? `${withFloorPlan.length}/${input.types.length} floor plans`
        : "Add floor-plan type",
      done: withFloorPlan.length > 0,
    },
    {
      key: "brochure_images",
      label: "Brochure images",
      detail: pages.length
        ? `${pagesWithImage}/${pages.length} pages have an image`
        : "Upload brochure pages",
      done: pages.length > 0 && pagesWithImage === pages.length,
    },
    {
      key: "client",
      label: "Client",
      detail: namedClients.length ? `Client: ${namedClients[0]?.name ?? ""}` : "Add the client",
      done: namedClients.length > 0,
    },
  ];
}
