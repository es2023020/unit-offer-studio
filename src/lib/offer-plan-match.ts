/**
 * Which payment plans a saved offer was built from.
 *
 * A snapshot used to record plan names only, so revising an offer re-selected
 * plans by name: rename a plan and the revised offer came back with nothing
 * chosen. New offers record the plan ids as well. Ids are matched first and the
 * name is only a fallback, so an old offer still opens the way it always did and
 * a plan that was deleted can still be found by the name it had.
 */
export type SnapshotPlanEntry = { plan: { id?: string | null; name: string } };

export type PlanRow = { id: string; project_id: string; name: string };

export function matchPlanIds(
  snapshot: { plans?: SnapshotPlanEntry[]; planIds?: string[] } | null | undefined,
  plans: PlanRow[],
  projectId: string,
): string[] {
  const entries = snapshot?.plans ?? [];
  if (!entries.length) return [];
  const available = plans.filter((plan) => plan.project_id === projectId);
  const byId = new Map(available.map((plan) => [plan.id, plan]));
  const chosen: string[] = [];

  const add = (id: string) => {
    if (!chosen.includes(id)) chosen.push(id);
  };

  // The snapshot's own list of chosen plan ids is the first answer. The entries
  // below carry a plan name and, in newer snapshots, an id too; older ones only
  // have the name, which is why the id list is what makes a renamed plan survive.
  for (const id of snapshot?.planIds ?? []) {
    if (byId.has(id)) add(id);
  }

  for (const entry of entries) {
    const recordedId = entry.plan.id ?? undefined;
    if (recordedId && byId.has(recordedId)) {
      add(recordedId);
      continue;
    }
    // No id on the snapshot, or the plan it names is gone: fall back to the name.
    const byName = available.find((plan) => plan.name === entry.plan.name);
    if (byName) add(byName.id);
  }

  return chosen;
}
