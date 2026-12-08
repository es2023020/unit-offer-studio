/**
 * An offer says what it is, as of today.
 *
 * Nothing runs on a timer, so an offer that has passed its validity date used to
 * keep reading "sent" for ever, and a new offer was born "sent" before anyone had
 * sent it.
 */
import { describe, expect, it } from "vitest";
import { effectiveOfferStatus, offerStatusLabel } from "@/lib/offer-status";

const today = "2026-12-08";

describe("an offer's status as of today", () => {
  it("is expired once its validity date has passed", () => {
    expect(
      effectiveOfferStatus({ status: "sent", approval_status: "approved", valid_until: "2026-12-01" }, today),
    ).toBe("expired");
    expect(
      offerStatusLabel({ status: "sent", approval_status: "approved", valid_until: "2026-12-01" }, today),
    ).toBe("expired");
  });

  it("stays sent while the date holds", () => {
    expect(
      effectiveOfferStatus({ status: "sent", approval_status: "approved", valid_until: "2026-12-20" }, today),
    ).toBe("sent");
  });

  it("keeps an accepted offer accepted after its date", () => {
    expect(
      effectiveOfferStatus({ status: "accepted", approval_status: "approved", valid_until: "2026-11-01" }, today),
    ).toBe("accepted");
  });

  it("leaves a draft a draft, and does not guess when there is no date", () => {
    expect(
      effectiveOfferStatus({ status: "draft", approval_status: "approved", valid_until: "2027-01-01" }, today),
    ).toBe("draft");
    expect(effectiveOfferStatus({ status: "draft", approval_status: "approved" }, today)).toBe("draft");
  });

  it("still says a held offer is waiting on a decision", () => {
    expect(
      offerStatusLabel(
        { status: "draft", approval_status: "pending_approval", valid_until: "2027-01-01" },
        today,
      ),
    ).toBe("Pending approval");
  });
});
