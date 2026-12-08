/**
 * Editing a saved offer in place.
 *
 * An offer used to be write-once: the only way to change a price, a plan, a date
 * or the client's name was "revise", which built a second offer with a new number
 * and left the first one in the list. The server has always accepted a field patch;
 * nothing sent one.
 *
 * What an edit may change is the content: the client, the advisor, the dates, the
 * note, the unit and the frozen snapshot the document is printed from. What it may
 * not change is the offer's identity: its id, its number, who created it, when it
 * was made, and where it stands in the pipeline.
 */
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import type { OfferRecord } from "@/lib/workspace-store";

export type OfferEditInput = {
  project_id: string;
  unit_id: string | null;
  client_name: string;
  client_email: string;
  client_phone: string;
  agent_name: string;
  agent_contact: string;
  offer_date: string;
  valid_until: string;
  note: string;
  snapshot: OfferSnapshotInput;
};

/** Keys an edit can never write, whatever it is handed. */
export const OFFER_EDIT_LOCKED_KEYS = [
  "id",
  "offer_number",
  "created_at",
  "created_by",
  "status",
  "approval_status",
] as const;

export function offerEditFields(input: OfferEditInput): Record<string, unknown> {
  return {
    project_id: input.project_id,
    unit_id: input.unit_id,
    client_name: input.client_name.trim(),
    client_email: input.client_email.trim(),
    client_phone: input.client_phone.trim(),
    agent_name: input.agent_name.trim(),
    agent_contact: input.agent_contact.trim(),
    offer_date: input.offer_date,
    valid_until: input.valid_until,
    note: input.note.trim(),
    snapshot: input.snapshot,
  };
}

export type OfferEditDeps = {
  /** The server write. It has to succeed before the screen says the edit landed. */
  patch: (id: string, fields: Record<string, unknown>) => Promise<unknown>;
  /** The browser's copy of the same row. */
  apply: (id: string, fields: Record<string, unknown>) => OfferRecord;
  /** Read the workspace again, so the list shows the database's answer. */
  refresh: () => Promise<void>;
};

export async function saveOfferEdit(
  existing: OfferRecord,
  input: OfferEditInput,
  deps: OfferEditDeps,
): Promise<OfferRecord> {
  const fields = offerEditFields(input);
  await deps.patch(existing.id, fields);
  const updated = deps.apply(existing.id, fields);
  await deps.refresh();
  return updated;
}
