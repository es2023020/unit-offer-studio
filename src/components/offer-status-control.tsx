import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  effectiveOfferStatus,
  offerAgentMaySend,
  offerIsHeldForApproval,
  offerStatusDotClassFor,
  offerStatusLabel,
} from "@/lib/offer-status";
import type { OfferRecord, OfferStatus } from "@/lib/workspace-store";

/**
 * The status of the offer that is open.
 *
 * It read the stored status straight off the row, so an offer whose validity date
 * had passed said "Expired" in the saved-offers list and "Draft" on its own badge.
 * The badge is the control a person acts on, so it asks the same helper the list
 * asks, and the stored status is never rewritten by looking at it.
 */
type Props = {
  offer: Pick<OfferRecord, "approval_status" | "status" | "valid_until">;
  isAdmin: boolean;
  onStatusChange: (status: OfferStatus) => void;
};

export function OfferStatusControl({ offer, isAdmin, onStatusChange }: Props) {
  if (offerIsHeldForApproval(offer)) {
    return (
      <span
        className="inline-flex h-8 items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 text-xs font-medium text-amber-900"
        title="Held for discount approval. This offer cannot be marked sent until a manager approves it."
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-amber-500" />
        Pending approval
      </span>
    );
  }

  if (!isAdmin) {
    // A sales agent hands the draft to the client; the server allows exactly that
    // move and nothing else. Once it is out, he sees where it stands and who to
    // ask, not a control the server would refuse.
    if (offerAgentMaySend(offer)) {
      return (
        <Button
          aria-label="Mark as sent"
          className="h-8 text-xs"
          onClick={() => onStatusChange("sent")}
          size="sm"
          type="button"
          variant="outline"
        >
          <span className={`size-2 rounded-full ${offerStatusDotClassFor(offer)}`} />
          <span data-testid="offer-status-label">{offerStatusLabel(offer)}</span>
          <span className="text-muted-foreground">- mark as sent</span>
        </Button>
      );
    }
    return (
      <span
        aria-label="Offer status"
        className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium capitalize text-muted-foreground"
        title="This offer has left draft. Only an administrator can change its status now."
      >
        <span className={`size-2 rounded-full ${offerStatusDotClassFor(offer)}`} />
        <span data-testid="offer-status-label">{offerStatusLabel(offer)}</span>
      </span>
    );
  }

  return (
    <Select
      onValueChange={(value) => onStatusChange(value as OfferStatus)}
      value={effectiveOfferStatus(offer)}
    >
      <SelectTrigger aria-label="Offer status" className="h-8 w-32 text-xs capitalize">
        <span className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${offerStatusDotClassFor(offer)}`} />
          <span data-testid="offer-status-label">{offerStatusLabel(offer)}</span>
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="draft">Draft</SelectItem>
        <SelectItem value="sent">Sent</SelectItem>
        <SelectItem value="accepted">Accepted</SelectItem>
        <SelectItem value="expired">Expired</SelectItem>
      </SelectContent>
    </Select>
  );
}
