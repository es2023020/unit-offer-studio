import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { OfferRecord } from "@/lib/app-data";
import { usePreviewSnapshot } from "@/routes/_authenticated/app/offers";

// A preview that re-renders for its own reasons - a busy flag, a notice, a keystroke.
// Before the snapshot was memoised on the offer record, every one of these renders handed
// the asset effect a new dependency, which set state and rendered again: React stopped the
// page with "Maximum update depth exceeded" and the export never returned.
const offer = {
  id: "offer-1",
  project_id: "p",
  unit_id: "u",
  created_by: "c",
  client_name: "Client",
  client_email: "",
  client_phone: "",
  agent_name: "",
  agent_contact: "",
  offer_date: "2026-12-07",
  valid_until: "2026-12-22",
  status: "draft",
  note: "",
  created_at: "2026-12-07T00:00:00Z",
  updated_at: "2026-12-07T00:00:00Z",
  snapshot: {
    unit: { code: "A-01", area: 100, listPrice: 1000000, bedrooms: 2 },
    plans: [],
    project: { name: "Test", currency: "EGP" },
    building: { code: "A" },
  },
} as unknown as OfferRecord;

const ids = new WeakMap<object, number>();
let nextId = 0;
function idOf(value: object | null): string {
  if (!value) return "none";
  if (!ids.has(value)) ids.set(value, nextId++);
  return String(ids.get(value));
}

function Preview({ offer }: { offer: OfferRecord }) {
  const snapshot = usePreviewSnapshot(offer);
  const [renders, setRenders] = useState(0);
  return (
    <div>
      <span data-testid="identity">{idOf(snapshot)}</span>
      <span data-testid="renders">{renders}</span>
      <button type="button" onClick={() => setRenders((n) => n + 1)}>
        rerender
      </button>
    </div>
  );
}

describe("preview snapshot", () => {
  it("keeps one snapshot object across re-renders of the same offer", () => {
    render(<Preview offer={offer} />);
    const first = screen.getByTestId("identity").textContent;
    const button = screen.getByRole("button", { name: "rerender" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.getByTestId("renders").textContent).toBe("3");
    expect(screen.getByTestId("identity").textContent).toBe(first);
  });
});
