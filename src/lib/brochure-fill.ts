/**
 * Applying what the brochure said to the project, without overwriting anything.
 *
 * His rule: whatever he uploads or types wins, and the brochure fills only what
 * is empty. So a field with a value is left exactly as it is, and a field that is
 * blank is filled from the proposal and records the page it came from. A proposal
 * with no page is not applied at all, because a value he cannot check is worse
 * than a blank field.
 */
import type { FieldProposal, ExtractableField } from "@/lib/brochure-fields";

export type ProjectFillTarget = Partial<Record<ExtractableField, string | null | undefined>>;

export type ProjectFillPlan = {
  /** Fields to write, with their new values. */
  updates: Partial<Record<ExtractableField, string>>;
  /** Page each written field came from. */
  sources: Partial<Record<ExtractableField, number>>;
  /** Fields the brochure offered but the project already had, left untouched. */
  kept: ExtractableField[];
  /** Fields the brochure offered but which carried no page, so were not used. */
  refused: ExtractableField[];
};

function blank(value: string | null | undefined): boolean {
  return !value || !value.trim();
}

export function planProjectFill(
  proposals: FieldProposal[],
  current: ProjectFillTarget,
): ProjectFillPlan {
  const updates: Partial<Record<ExtractableField, string>> = {};
  const sources: Partial<Record<ExtractableField, number>> = {};
  const kept: ExtractableField[] = [];
  const refused: ExtractableField[] = [];

  for (const proposal of proposals) {
    const page = proposal.pageIndex;
    if (!Number.isInteger(page) || page < 1) {
      refused.push(proposal.field);
      continue;
    }
    if (!blank(current[proposal.field])) {
      kept.push(proposal.field);
      continue;
    }
    updates[proposal.field] = proposal.value;
    sources[proposal.field] = page;
  }

  return { updates, sources, kept, refused };
}
