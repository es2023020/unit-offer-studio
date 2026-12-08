/**
 * What a project still needs before an offer made from it is worth sending.
 *
 * The panel tracked three things and said nothing about the legal disclaimer, which
 * prints on every offer, and its pin line only gave a count - "3/11 numbered pins"
 * leaves an admin to work out which eight. Each step now names the thing to fix.
 */
export type ReadinessStepModel = {
  key: string;
  label: string;
  detail: string;
  done: boolean;
};

type Building = { code?: string | null; master_plan_x?: number | null };
type FloorType = { floor_plan_path?: string | null };

export type ReadinessInput = {
  project: {
    disclaimer?: string | null;
    master_plan_path?: string | null;
    unnumbered_master_plan_path?: string | null;
  } | null;
  buildings: Building[];
  types: FloorType[];
  accessPage: number;
  unitPlanPage: number;
  floorPlanPage: number;
};

function names(codes: string[], limit = 3): string {
  if (codes.length <= limit) return codes.join(", ");
  return `${codes.slice(0, limit).join(", ")} and ${codes.length - limit} more`;
}

export function projectReadiness(input: ReadinessInput): ReadinessStepModel[] {
  const project = input.project;
  const pinned = input.buildings.filter((building) => building.master_plan_x !== null);
  const unpinned = input.buildings
    .filter((building) => building.master_plan_x === null)
    .map((building) => (building.code ?? "").trim())
    .filter(Boolean);
  const withFloorPlan = input.types.filter((type) => Boolean(type.floor_plan_path));
  const disclaimer = (project?.disclaimer ?? "").trim();

  return [
    {
      key: "disclaimer",
      label: "Legal disclaimer",
      detail: disclaimer ? "Set, and printed on every offer" : "Add the developer's legal text",
      done: Boolean(disclaimer),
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
      key: "numbered_pins",
      label: `Numbered pins (Page ${input.unitPlanPage})`,
      detail: project?.master_plan_path
        ? `${pinned.length}/${input.buildings.length} numbered pins${
            unpinned.length ? ` · no pin on ${names(unpinned)}` : ""
          }`
        : "Upload numbered plan",
      done: Boolean(project?.master_plan_path) && pinned.length > 0,
    },
    {
      key: "floor_plans",
      label: `Floor plans (Page ${input.floorPlanPage})`,
      detail: input.types.length
        ? `${withFloorPlan.length}/${input.types.length} floor plans`
        : "Add floor-plan type",
      done: withFloorPlan.length > 0,
    },
  ];
}
