import type { OfferRecord, OfferStatus } from "./workspace-store";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * One place that decides how an offer's status is shown. A held offer is never
 * "sent": it waits on a discount decision, and every screen must say so.
 */
export function offerIsHeldForApproval(
  offer: Pick<OfferRecord, "approval_status">,
): boolean {
  return offer.approval_status === "pending_approval";
}

type StatusInput = Pick<OfferRecord, "approval_status" | "status"> & {
  valid_until?: string | null;
};

/**
 * The status as of today.
 *
 * An offer that has passed its validity date is expired, whether or not anything
 * got round to writing that down: nothing runs on a timer, so the date is what
 * makes it true. An accepted offer stays accepted - the client said yes.
 *
 * Every screen asks this, including the open offer's own badge. The stored row is
 * never rewritten: the label is derived, the status stays what it was.
 */
export function effectiveOfferStatus(offer: StatusInput, today = todayIso()): OfferStatus {
  const stored = (offer.status ?? "draft") as OfferStatus;
  if (stored === "accepted") return "accepted";
  const until = (offer.valid_until ?? "").slice(0, 10);
  if (until && until < today.slice(0, 10)) return "expired";
  return stored;
}

/**
 * Whether a sales agent may hand this offer to the client.
 *
 * A draft becomes sent: that is the salesperson's own step, and the server allows
 * exactly that one move. An offer already sent, accepted, expired or held for a
 * discount decision is not theirs to move.
 */
export function offerAgentMaySend(offer: StatusInput, today = todayIso()): boolean {
  if (offerIsHeldForApproval(offer)) return false;
  return effectiveOfferStatus(offer, today) === "draft";
}

export function offerStatusLabel(offer: StatusInput, today = todayIso()): string {
  if (offerIsHeldForApproval(offer)) return "Pending approval";
  return effectiveOfferStatus(offer, today);
}

export function offerStatusDotClass(status: OfferStatus): string {
  if (status === "accepted") return "bg-emerald-500";
  if (status === "sent") return "bg-sky-500";
  if (status === "draft") return "bg-amber-500";
  return "bg-rose-500";
}

export function offerStatusDotClassFor(offer: StatusInput, today = todayIso()): string {
  if (offerIsHeldForApproval(offer)) return "bg-amber-500";
  return offerStatusDotClass(effectiveOfferStatus(offer, today));
}

/** Pipeline bucket key: held offers get their own bucket instead of inflating "sent". */
export function offerPipelineStatus(
  offer: StatusInput,
  today = todayIso(),
): OfferStatus | "pending_approval" {
  if (offerIsHeldForApproval(offer)) return "pending_approval";
  return effectiveOfferStatus(offer, today);
}
