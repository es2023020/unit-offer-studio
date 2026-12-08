/**
 * Which payment plans the picker may offer for a unit on a date.
 *
 * A plan can be restricted to some units and to a window of dates. Both were
 * checked only when the offer was submitted, so the picker offered a plan, let it
 * be ticked, and refused the whole offer afterwards with nothing to act on. The
 * same rules decide here, at the moment of choosing.
 */
export type PlanAvailabilitySource = {
  name: string;
  applies_to_unit_ids?: string[] | null;
  validity_start?: string | null;
  validity_end?: string | null;
};

export type UnitRef = { id: string; code: string } | null;

export type PlanAvailability = { selectable: boolean; reason: string | null };

export function planAvailability(
  plan: PlanAvailabilitySource,
  unit: UnitRef,
  offerDate: string,
): PlanAvailability {
  const unitIds = plan.applies_to_unit_ids ?? [];
  if (unitIds.length) {
    if (!unit) return { selectable: false, reason: "choose a unit first" };
    if (!unitIds.includes(unit.id)) {
      return { selectable: false, reason: `does not apply to unit ${unit.code}` };
    }
  }
  const start = (plan.validity_start ?? "").slice(0, 10);
  const end = (plan.validity_end ?? "").slice(0, 10);
  const date = offerDate.slice(0, 10);
  if (start && date < start) return { selectable: false, reason: `not valid until ${start}` };
  if (end && date > end) return { selectable: false, reason: `ended on ${end}` };
  return { selectable: true, reason: null };
}
