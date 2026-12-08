import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OfferStatusControl } from "@/components/offer-status-control";
import { offerStatusLabel } from "@/lib/offer-status";
import type { OfferRecord } from "@/lib/workspace-store";

// The walk found this on a live build: one offer read "Expired" in the saved-offers
// list and "Draft" on the badge of the same offer when it was opened. Both come
// from the stored row; only the label is derived, and the row is never rewritten.
function storedRow(overrides: Partial<OfferRecord> = {}): OfferRecord {
  return JSON.parse(
    JSON.stringify({
      id: "offer-1",
      status: "draft",
      approval_status: null,
      offer_date: "2026-11-01",
      valid_until: "2026-12-01",
      ...overrides,
    }),
  ) as OfferRecord;
}

describe("the open offer's status badge", () => {
  it("reads Expired for an offer past its validity date, as the list does", () => {
    const row = storedRow();
    render(<OfferStatusControl isAdmin offer={row} onStatusChange={() => {}} />);

    // What the saved-offers list shows for the same stored row.
    expect(offerStatusLabel(row)).toBe("expired");
    expect(screen.getByTestId("offer-status-label")).toHaveTextContent(/^expired$/);
    // Looking at the offer does not change what is stored.
    expect(row.status).toBe("draft");
  });

  it("reads Expired to a sales agent too, not just to an administrator", () => {
    const row = storedRow();
    render(<OfferStatusControl isAdmin={false} offer={row} onStatusChange={() => {}} />);
    expect(screen.getByTestId("offer-status-label")).toHaveTextContent(/^expired$/);
  });

  it("keeps a draft inside its dates as a draft", () => {
    const row = storedRow({ valid_until: "2099-01-01" });
    render(<OfferStatusControl isAdmin offer={row} onStatusChange={() => {}} />);
    expect(screen.getByTestId("offer-status-label")).toHaveTextContent(/^draft$/);
  });

  it("keeps an accepted offer accepted after its date", () => {
    const row = storedRow({ status: "accepted" });
    render(<OfferStatusControl isAdmin offer={row} onStatusChange={() => {}} />);
    expect(screen.getByTestId("offer-status-label")).toHaveTextContent(/^accepted$/);
  });

  it("still says Pending approval for a held offer", () => {
    const row = storedRow({ approval_status: "pending_approval", valid_until: "2099-01-01" });
    const onStatusChange = vi.fn();
    render(<OfferStatusControl isAdmin offer={row} onStatusChange={onStatusChange} />);
    expect(screen.getByText(/pending approval/i)).toBeInTheDocument();
  });
});
