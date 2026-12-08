import { describe, expect, it } from "vitest";

import {
  assignBrochureSlots,
  buildOfferPagePlan,
  LEGACY_PAGE_TYPE_TO_SLOT,
  looksLikeGeneratedPage,
  PROPOSAL_SLOTS,
  STATIC_SLOT_ORDER,
} from "@/lib/proposal-sequence";

describe("proposal slot table", () => {
  it("defines the full 22-spread sequence", () => {
    expect(PROPOSAL_SLOTS).toHaveLength(22);
    expect(PROPOSAL_SLOTS.map((slot) => slot.slot)).toEqual(
      Array.from({ length: 22 }, (_, i) => i + 1),
    );
  });

  it("opens on the cover, then the developer, and closes on the branded apartments", () => {
    expect(STATIC_SLOT_ORDER).toHaveLength(18);
    expect(STATIC_SLOT_ORDER[0]).toBe("cover");
    expect(STATIC_SLOT_ORDER[1]).toBe("about_developer");
    expect(STATIC_SLOT_ORDER[STATIC_SLOT_ORDER.length - 1]).toBe("branded_apartments");
  });

  it("no longer carries a hotel and retail spread", () => {
    expect(PROPOSAL_SLOTS.map((slot) => slot.key)).not.toContain("hotel_retail");
  });

  it("maps legacy page types onto slots", () => {
    expect(LEGACY_PAGE_TYPE_TO_SLOT["amenities"]).toBe("facilities");
    expect(LEGACY_PAGE_TYPE_TO_SLOT["renders"]).toBe("apartments_render");
  });
});

describe("looksLikeGeneratedPage", () => {
  it("detects payment schedule pages", () => {
    expect(
      looksLikeGeneratedPage("Payment Plan A Down Payment 10% Installments every 3 months"),
    ).toBe(true);
  });

  it("detects unit callout pages", () => {
    expect(looksLikeGeneratedPage("Unit Number A-104 Floor Plan 85 m2")).toBe(true);
  });

  it("leaves marketing pages alone", () => {
    expect(looksLikeGeneratedPage("Experience resort living by the lagoon")).toBe(false);
    expect(looksLikeGeneratedPage("")).toBe(false);
  });
});

describe("assignBrochureSlots", () => {
  it("maps an 18-page brochure positionally", () => {
    const slots = assignBrochureSlots(Array.from({ length: 18 }, () => ""));
    expect(slots).toEqual(STATIC_SLOT_ORDER);
  });

  it("excludes generated pages from a full 22-page proposal export", () => {
    const texts = Array.from({ length: 22 }, () => "");
    texts[17] = "Unit Number B-210 Master Plan callout";
    texts[18] = "Floor Plan Unit Number B-210";
    texts[19] = "Payment Plan A Down Payment and Installments";
    texts[20] = "Payment Plan B Down Payment and Installments";
    const slots = assignBrochureSlots(texts);
    expect(slots[17]).toBeNull();
    expect(slots[18]).toBeNull();
    expect(slots[19]).toBeNull();
    expect(slots[20]).toBeNull();
    // The remaining 19 pages map positionally onto the static slots.
    expect(slots[0]).toBe("cover");
    expect(slots[16]).toBe("interior_features");
    expect(slots[21]).toBe("branded_apartments");
  });

  it("classifies by keywords and keeps slots monotonic", () => {
    const slots = assignBrochureSlots([
      "Project overview welcome",
      "Location map, minutes to the airport",
      "The clubhouse",
      "Swimming pools and gym",
      "About the developer and our track record",
    ]);
    expect(slots[0]).toBe("overview");
    expect(slots[1]).toBe("location");
    expect(slots[2]).toBe("clubhouse");
    expect(slots[3]).toBe("pools_gym");
    // The developer spread prints early even though a brochure usually carries its
    // "about us" page at the back, so it is the one key allowed out of order.
    expect(slots[4]).toBe("about_developer");
    const order = slots
      .filter((key) => key !== "about_developer")
      .map((key) => STATIC_SLOT_ORDER.indexOf(key!));
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i]!).toBeGreaterThanOrEqual(order[i - 1]!);
    }
  });
});

describe("buildOfferPagePlan", () => {
  const page = (slot_key: string | null, page_number: number) => ({
    slot_key,
    page_number,
    include_in_offer: true,
  });
  const plan = (installments: number) => ({
    calculation: { installments: Array.from({ length: installments }, (_, i) => i) },
  });

  it("assembles brochure pages and generated pages in slot order", () => {
    const brochure = [page("cover", 1), page("overview", 2), page("about_developer", 3)];
    const entries = buildOfferPagePlan(brochure, [plan(12), plan(4)]);
    expect(entries.map((e) => e.kind)).toEqual([
      "brochure",
      "brochure",
      "brochure",
      "unit_master_plan",
      "floor_plan",
      "payment_plan",
      "payment_plan",
    ]);
    expect(entries.map((e) => e.slot)).toEqual([1, 2, 4, 18, 19, 20, 21]);
  });

  it("orders payment plans longest first and labels them A then B", () => {
    const entries = buildOfferPagePlan([], [plan(3), plan(10)]);
    const payments = entries.filter((e) => e.kind === "payment_plan");
    expect(payments).toHaveLength(2);
    expect(payments[0]).toMatchObject({ planIndex: 1, label: "A", slot: 20 });
    expect(payments[1]).toMatchObject({ planIndex: 0, label: "B", slot: 21 });
  });

  it("inserts a generated summary cover when the brochure has none", () => {
    const entries = buildOfferPagePlan([page("overview", 1)], [plan(6), plan(2)]);
    expect(entries[0]).toMatchObject({ kind: "summary_cover", slot: 1 });
  });

  it("skips excluded and unassigned brochure pages", () => {
    const entries = buildOfferPagePlan(
      [{ ...page("cover", 1), include_in_offer: false }, page(null, 2), page("tagline", 3)],
      [plan(6), plan(2)],
    );
    const brochureEntries = entries.filter((e) => e.kind === "brochure");
    expect(brochureEntries).toHaveLength(1);
    expect(brochureEntries[0]).toMatchObject({ slotKey: "tagline", pageIndex: 2 });
    // No cover -> summary cover fallback appears.
    expect(entries.some((e) => e.kind === "summary_cover")).toBe(true);
  });

  it("keeps multiple pages assigned to the same slot adjacent", () => {
    const entries = buildOfferPagePlan(
      [page("apartments_render", 1), page("apartments_render", 2)],
      [plan(6), plan(2)],
    );
    const renders = entries.filter(
      (e) => e.kind === "brochure" && e.slotKey === "apartments_render",
    );
    expect(renders.map((e) => (e.kind === "brochure" ? e.pageIndex : -1))).toEqual([0, 1]);
  });

  it("falls back to the legacy page_type when slot_key is missing", () => {
    const entries = buildOfferPagePlan(
      [{ page_type: "location", page_number: 1, include_in_offer: true }],
      [plan(6), plan(2)],
    );
    const brochure = entries.find((e) => e.kind === "brochure");
    expect(brochure).toMatchObject({ kind: "brochure", slotKey: "location", slot: 5 });
  });

  it("emits all 22 spreads in exact order when fullProposal is true", () => {
    const entries = buildOfferPagePlan(
      [
        { slot_key: "cover", page_number: 1, include_in_offer: true },
        { slot_key: "branded_apartments", page_number: 22, include_in_offer: true, use_studio_layout: true },
      ],
      [plan(8), plan(2)],
      { fullProposal: true },
    );
    expect(entries).toHaveLength(22);
    expect(entries.map((e) => e.slot)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(entries[0]).toMatchObject({ kind: "brochure", slot: 1, slotKey: "cover" });
    expect(entries[1]).toMatchObject({
      kind: "studio_spread",
      slot: 2,
      slotKey: "about_developer",
    });
    expect(entries[17]).toMatchObject({ kind: "unit_master_plan", slot: 18 });
    expect(entries[18]).toMatchObject({ kind: "floor_plan", slot: 19 });
    expect(entries[19]).toMatchObject({ kind: "payment_plan", slot: 20, label: "A" });
    expect(entries[20]).toMatchObject({ kind: "payment_plan", slot: 21, label: "B" });
    // Page 22 uses the fixed studio spread rather than the broken brochure image
    expect(entries[21]).toMatchObject({ kind: "studio_spread", slot: 22, slotKey: "branded_apartments" });
  });
});
