/**
 * What "Revise" puts back in the builder.
 *
 * A revised offer used to come back without its extra costs (club, parking,
 * maintenance deposit) and with its plans re-matched by name, so the replacement
 * was cheaper than the offer it replaced and a renamed plan arrived unselected.
 * Both come from the snapshot here, in one place, so the two cannot drift.
 */
import { normaliseExtraCosts, type ExtraCost } from "@/lib/offer-extra-costs";
import { matchPlanIds, type PlanRow, type SnapshotPlanEntry } from "@/lib/offer-plan-match";

export type ReviseSource = {
  project_id: string;
  snapshot: {
    plans?: SnapshotPlanEntry[];
    planIds?: string[];
    extraCosts?: ExtraCost[];
  };
};

export function reviseSeed(
  source: ReviseSource,
  plans: PlanRow[],
): { planIds: string[]; extraCosts: ExtraCost[] } {
  return {
    planIds: matchPlanIds(source.snapshot, plans, source.project_id),
    extraCosts: normaliseExtraCosts(source.snapshot.extraCosts),
  };
}
