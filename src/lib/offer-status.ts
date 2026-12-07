import type { OfferRecord, OfferStatus } from "./workspace-store";

/**
 * One place that decides how an offer's status is shown. A held offer is never
 * "sent": it waits on a discount decision, and every screen must say so.
 */
export function offerIsHeldForApproval(
  offer: Pick<OfferRecord, "approval_status">,
): boolean {
  return offer.approval_status === "pending_approval";
}

export function offerStatusLabel(offer: Pick<OfferRecord, "approval_status" | "status">): string {
  if (offerIsHeldForApproval(offer)) return "Pending approval";
  return offer.status ?? "sent";
}

export function offerStatusDotClass(status: OfferStatus): string {
  if (status === "accepted") return "bg-emerald-500";
  if (status === "sent") return "bg-sky-500";
  if (status === "draft") return "bg-amber-500";
  return "bg-rose-500";
}

export function offerStatusDotClassFor(
  offer: Pick<OfferRecord, "approval_status" | "status">,
): string {
  if (offerIsHeldForApproval(offer)) return "bg-amber-500";
  return offerStatusDotClass(offer.status ?? "sent");
}

/** Pipeline bucket key: held offers get their own bucket instead of inflating "sent". */
export function offerPipelineStatus(
  offer: Pick<OfferRecord, "approval_status" | "status">,
): OfferStatus | "pending_approval" {
  if (offerIsHeldForApproval(offer)) return "pending_approval";
  return offer.status ?? "sent";
}
