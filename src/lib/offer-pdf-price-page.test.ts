import { describe, expect, it, vi } from "vitest";

import { formatCurrency, type OfferRecord } from "@/lib/app-data";
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import { buildOfferPdfDocument, loadDataUrlImage } from "@/lib/offer-pdf";

/**
 * What the price page and the payment-plan page actually print.
 *
 * The two pages state numbers in words, and the numbers they state have to be the
 * ones printed under them: the plan head used to multiply the instalment count by
 * the first instalment's amount, and the costs the operator types were captured and
 * never printed. Both are read here from the text the document draws.
 */
const drawn = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/pdf-theme", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf-theme")>();
  const record = <T,>(fn: T): T =>
    ((...args: unknown[]) => {
      for (const arg of args.slice(0, 4)) {
        if (typeof arg === "string" && arg.trim()) drawn.push(arg);
      }
      return (fn as unknown as (...a: unknown[]) => unknown)(...args);
    }) as T;
  return {
    ...actual,
    tracked: record(actual.tracked),
    line: record(actual.line),
    paragraph: record(actual.paragraph),
    factCell: record(actual.factCell),
  };
});

const PLAN_PRICE = 16_371_217;

function scheduleRows(amounts: number[]): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [
    {
      number: 1,
      label: "Down payment (1.5% on signing)",
      date: "2026-12-15",
      percentage: 1.5,
      amount: 245_569,
      garageAmount: 0,
      totalAmount: 245_569,
      deliveryMilestone: false,
    },
    {
      number: 2,
      label: "Handover milestone - no payment due",
      date: "2030-12-31",
      percentage: 0,
      amount: 0,
      garageAmount: 0,
      totalAmount: 0,
      deliveryMilestone: true,
    },
  ];
  amounts.forEach((amount, index) => {
    rows.push({
      number: index + 3,
      label: `Quarterly instalment ${index + 1}/${amounts.length}`,
      date: "2027-03-15",
      percentage: 2.05,
      amount,
      garageAmount: 0,
      totalAmount: amount,
      deliveryMilestone: false,
    });
  });
  return rows;
}

// 47 instalments of 335,952 and a final one of 335,904: the last carries the rounding,
// which is what the head line used to ignore.
const ROUNDED = [...Array.from({ length: 47 }, () => 335_952), 335_904];
// A division that comes out exact, so every instalment really is the same number.
const EVEN = Array.from({ length: 48 }, () => 335_951);

function makeSnapshot(
  extraCosts: Array<{ label: string; amount: number; note?: string }>,
  instalmentAmounts: number[] = ROUNDED,
): OfferSnapshotInput {
  return {
    fullProposal: true,
    project: {
      name: "Badya",
      developer_name: "Palm Hills Developments",
      location: "West Cairo",
      currency: "EGP",
      brand_color: "#1A3C34",
      disclaimer: "Subject to contract.",
      proposal_dossier: {
        hotline: "19840",
        website: "www.badya.example",
        tagline: "A city of new worlds",
        hotel_brand: "Kempinski Residences",
        hotel_rooms: 180,
        entry_points_count: 3,
        access_roads: ["North Ring Road", "Central Axis"],
        branded_apartments_title: "Kempinski Branded Apartments",
        branded_apartments_text: "Managed five-star residences with private concierge.",
        location_text: "Badya sits on the Cairo-Alexandria desert road.",
        location_image_path: "assets/plate.png",
      },
    },
    unit: {
      id: "unit-1",
      code: "D2A8-02-0213",
      floor: "2",
      unitNumber: "13",
      area: 154.67,
      bedrooms: 3,
      finishing: "Fully finished",
      deliveryPeriod: "2030-12-31",
      status: "available",
      listPrice: PLAN_PRICE,
      garagePrice: 0,
      priceValidUntil: null,
      maintenancePercent: 8,
      maintenanceBase: "list_plus_garage",
      basePrice: 12_489_000,
      finishingPrice: 3_882_217,
      clubFee: 320_000,
    },
    building: { id: "b1", code: "D2A8", master_plan_x: 40, master_plan_y: 55 },
    buildingType: { name: "Type D", specifications: [] },
    // No brochure pages: one spread image in the dossier is enough to give the
    // document project content, and keeps the fixture to the pages under test.
    includedBrochurePages: [],
    plans: [
      {
        plan: {
          name: "1.5% down payment, 12 years quarterly instalments",
          discountPercent: 0,
          startDate: "2026-12-15",
          monthsBetweenInstallments: 3,
          scheduleRows: [],
          garageInstallments: 1,
          validityStart: null,
          validityEnd: null,
        },
        calculation: {
          planPrice: PLAN_PRICE,
          garagePrice: 0,
          maintenanceAmount: 1_309_698,
          installments: scheduleRows(instalmentAmounts),
        },
      },
    ],
    extraCosts,
  } as unknown as OfferSnapshotInput;
}

const offer = {
  id: "offer-abcdef123456",
  project_id: "p1",
  unit_id: "unit-1",
  created_by: "u1",
  client_name: "Ahmed Samy",
  client_email: "ahmed@example.com",
  client_phone: "+20 111 222 3333",
  agent_name: "Mariam",
  agent_contact: "+20 100 999 8888",
  offer_date: "2026-12-08",
  valid_until: "2026-12-22",
  note: "",
  status: "sent",
  snapshot: makeSnapshot([]),
  created_at: "2026-12-08T00:00:00Z",
} as unknown as OfferRecord;

const options = {
  imageLoader: (src: string | undefined) => loadDataUrlImage(src),
  mode: "draft" as const,
};

const PLATE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function render(snapshot: OfferSnapshotInput) {
  drawn.length = 0;
  const doc = await buildOfferPdfDocument(offer, snapshot, { "assets/plate.png": PLATE }, options);
  return doc;
}

describe("the numbers the price and payment pages state", () => {
  it("describes the instalments it prints instead of multiplying the first one", async () => {
    await render(makeSnapshot([]));
    // 47 × 335,952 and a final 335,904: the head says how many, not a product that
    // comes to 48 EGP more than the rows underneath.
    expect(drawn).toContain("48 instalments");
    expect(drawn.some((text) => /^\d+ × /.test(text))).toBe(false);
  });

  it("keeps the multiplier when every instalment really carries it", async () => {
    await render(makeSnapshot([], EVEN));
    expect(drawn.filter((text) => text.includes("×"))).toEqual([
      `48 × ${formatCurrency(335_951, "EGP")}`,
    ]);
    expect(drawn).not.toContain("48 instalments");
  });

  it("prints the costs the operator typed, once each, beside the price", async () => {
    await render(
      makeSnapshot([
        { label: "Parking", amount: 50_000, note: "" },
        { label: "Club membership", amount: 320_000, note: "" },
        { label: "Maintenance deposit", amount: 1_309_698, note: "" },
      ]),
    );
    expect(drawn).toContain("Parking");
    // The club fee and the maintenance reserve are printed from the unit record, so
    // the typed copies are left off rather than printed a second time.
    expect(drawn.filter((text) => text === "Club membership")).toHaveLength(1);
    expect(drawn.filter((text) => text === "Maintenance deposit")).toHaveLength(1);
  });

  it("prints the term the sales desk typed, word for word, and names the handover payment", async () => {
    const snapshot = makeSnapshot([]);
    const note = "3% on delivery, maintenance paid with the first instalment";
    const plans = snapshot.plans as Array<{ plan: Record<string, unknown> }>;
    plans[0]!.plan["termsNote"] = note;
    await render(snapshot);
    expect(drawn.join(" ")).toContain(note);
    // 50 payments: a down payment, then the handover, then 48 instalments. The note
    // wraps, so the sentence is read across the lines it was drawn on.
    expect(drawn.join(" ")).toContain("Payment 2 of 50 is the one due at handover.");
  });

  it("prints no note for a plan that carries none", async () => {
    await render(makeSnapshot([]));
    expect(drawn.some((text) => text.includes("word for word"))).toBe(false);
    expect(drawn.filter((text) => text.includes("is the one due at handover"))).toHaveLength(1);
  });

  it("prints nothing extra for an offer that has no typed costs", async () => {
    const withCosts = await render(makeSnapshot([{ label: "Parking", amount: 50_000 }]));
    const pagesWithCosts = withCosts.getNumberOfPages();
    const without = await render(makeSnapshot([]));
    // A few extra rows on the price page never cost a page.
    expect(without.getNumberOfPages()).toBe(pagesWithCosts);
  });
});
