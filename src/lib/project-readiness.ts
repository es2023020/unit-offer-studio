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

type FloorType = { floor_plan_path?: string | null };

export type ReadinessInput = {
  project: {
    unnumbered_master_plan_path?: string | null;
  } | null;
  types: FloorType[];
  accessPage: number;
  unitPlanPage: number;
  floorPlanPage: number;
};

export function projectReadiness(input: ReadinessInput): ReadinessStepModel[] {
  const project = input.project;
  const withFloorPlan = input.types.filter((type) => Boolean(type.floor_plan_path));

  return [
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
  ];
}
