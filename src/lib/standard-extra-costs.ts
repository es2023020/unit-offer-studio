/**
 * The extra costs a developer charges on every offer in a project.
 *
 * Club membership, parking and the maintenance deposit were re-typed on every
 * offer in a project. They are a property of the project, so they live in the
 * project's proposal dossier (jsonb, no schema change) and a new offer starts
 * with them. An offer still carries its own copy afterwards: revising it, or
 * changing the standard later, never rewrites an offer that was already made.
 */
import { normaliseExtraCosts, type ExtraCost } from "@/lib/offer-extra-costs";

export type StandardCostSource = { standard_extra_costs?: ExtraCost[] } | null | undefined;

export function standardExtraCosts(source: StandardCostSource): ExtraCost[] {
  return normaliseExtraCosts(source?.standard_extra_costs);
}
