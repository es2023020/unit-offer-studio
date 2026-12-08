import { describe, expect, it, vi } from "vitest";

import type { OfferRecord } from "@/lib/app-data";
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import {
  buildOfferPdfDocument,
  floorPlanCaption,
  generatedFooterFacts,
  loadDataUrlImage,
} from "@/lib/offer-pdf";

/**
 * The client's own details on the document.
 *
 * The form collected an email, a phone and a note for the client, and the document
 * printed none of them: the client received a proposal with no way to check it was
 * meant for them and no words from the desk that made it. What is checked here is
 * the text the document draws, and that a cover with no note is unchanged.
 */
const drawn = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/pdf-theme", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf-theme")>();
  const record = <T,>(fn: T): T =>
    ((...args: unknown[]) => {
      for (const arg of args) {
        if (typeof arg === "string" && arg.trim()) drawn.push(arg);
        else if (arg && typeof arg === "object" && "maxLines" in (arg as Record<string, unknown>)) {
          drawn.push(`maxLines:${String((arg as Record<string, unknown>)["maxLines"])}`);
        }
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

const NOTE = "Reserved for you until Friday. The corner layout on the fourth floor is also available.";

function makeSnapshot(): OfferSnapshotInput {
  return {
    project: {
      name: "Badya",
      developer_name: "Palm Hills",
      currency: "EGP",
      location: "6th of October, Giza",
      proposal_dossier: {
        hotline: "19840",
        website: "www.badya.example",
        tagline: "A city of new worlds",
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
      listPrice: 16_371_217,
      garagePrice: 0,
      priceValidUntil: null,
      maintenancePercent: 8,
      maintenanceBase: "list_plus_garage",
    },
    building: { id: "b1", code: "D2A8", master_plan_x: 40, master_plan_y: 55 },
    buildingType: { name: "Type D", specifications: [] },
    includedBrochurePages: [],
    // The advisor panel sits on the developer spread, which a full proposal draws.
    fullProposal: true,
    plans: [
      {
        plan: {
          name: "1.5% down payment",
          discountPercent: 0,
          startDate: "2026-12-15",
          monthsBetweenInstallments: 3,
          scheduleRows: [],
          garageInstallments: 1,
          validityStart: null,
          validityEnd: null,
        },
        calculation: {
          planPrice: 16_371_217,
          garagePrice: 0,
          maintenanceAmount: 1_309_698,
          installments: [
            {
              number: 1,
              label: "Down payment",
              date: "2026-12-15",
              percentage: 100,
              amount: 16_371_217,
              garageAmount: 0,
              totalAmount: 16_371_217,
              deliveryMilestone: false,
            },
          ],
        },
      },
    ],
  } as unknown as OfferSnapshotInput;
}

function makeOffer(overrides: Record<string, unknown> = {}): OfferRecord {
  return {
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
    snapshot: makeSnapshot(),
    created_at: "2026-12-08T00:00:00Z",
    ...overrides,
  } as unknown as OfferRecord;
}

const PLATE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function render(overrides: Record<string, unknown> = {}) {
  drawn.length = 0;
  return buildOfferPdfDocument(makeOffer(overrides), makeSnapshot(), { "assets/plate.png": PLATE }, {
    imageLoader: (src: string | undefined) => loadDataUrlImage(src),
    mode: "draft" as const,
  });
}

describe("the client's details on the proposal", () => {
  it("prints the client's email and phone on the spread that names them", async () => {
    await render();
    expect(drawn).toContain("Email");
    expect(drawn).toContain("ahmed@example.com");
    expect(drawn).toContain("Phone");
    expect(drawn).toContain("+20 111 222 3333");
  });

  it("prints no contact rows for an offer that has none", async () => {
    await render({ client_email: "", client_phone: "" });
    expect(drawn).not.toContain("Email");
    expect(drawn).not.toContain("Phone");
  });

  it("prints the cover note in the client's words", async () => {
    await render({ note: NOTE });
    expect(drawn.some((text) => text.includes("Reserved for you until Friday"))).toBe(true);
  });

  it("leaves the cover exactly as it was when there is no note", async () => {
    const withNote = await render({ note: NOTE });
    const withoutNote = await render({ note: "" });
    expect(withoutNote.getNumberOfPages()).toBe(withNote.getNumberOfPages());
    expect(drawn.some((text) => text.includes("Reserved for you"))).toBe(false);
  });

  it("keeps the note to two lines", async () => {
    await render({ note: `${NOTE} ${NOTE} ${NOTE}` });
    // The note is drawn once, and the box it is drawn in allows two lines and no more;
    // paragraph() cuts a third line with an ellipsis.
    expect(drawn.filter((text) => text.includes("Reserved for you"))).toHaveLength(1);
    expect(drawn).toContain("maxLines:2");
  });
});

describe("an offer built before the buyer is known", () => {
  const noClient = { client_name: "", client_email: "", client_phone: "" };

  it("names no client on the cover, and keeps the page count", async () => {
    const named = await render();
    const namedPages = named.getNumberOfPages();
    const anonymous = await render(noClient);
    expect(anonymous.getNumberOfPages()).toBe(namedPages);
    expect(drawn.some((text) => text.includes("Prepared for"))).toBe(false);
    expect(drawn).toContain("Reference");
    expect(drawn).toContain("Valid until");
  });

  it("drops the buyer's clause from the running foot, and keeps the reference", () => {
    const facts = generatedFooterFacts(makeOffer(noClient));
    expect(facts.some((fact) => fact.includes("Prepared exclusively for"))).toBe(false);
    expect(facts.some((fact) => fact.startsWith("Ref #"))).toBe(true);
    expect(facts.some((fact) => fact.startsWith("Valid until"))).toBe(true);
  });

  it("still names the client when there is one", async () => {
    await render();
    expect(drawn).toContain("Prepared for");
    expect(drawn).toContain("Ahmed Samy");
    expect(generatedFooterFacts(makeOffer())).toContain("Prepared exclusively for Ahmed Samy");
  });
});

describe("the site plan note when no numbered plan is published", () => {
  it("asks the buyer's question instead of talking about our pin", async () => {
    await render();
    expect(drawn).toContain("Site plan");
    expect(
      drawn.some((text) =>
        text.includes("The numbered site plan for this development is not published yet."),
      ),
    ).toBe(true);
    expect(drawn.some((text) => text.includes("not pinned"))).toBe(false);
    expect(drawn.some((text) => text.includes("No numbered site plan published"))).toBe(false);
  });
});

describe("the floor plan page when the unit type has no drawing", () => {
  it("keeps the page and offers the plans instead of apologising", async () => {
    // The page and its frame stay: only the words change, so nothing renumbers.
    const named = await render();
    const anonymous = await render({ client_name: "" });
    expect(anonymous.getNumberOfPages()).toBe(named.getNumberOfPages());
    expect(floorPlanCaption(false)).toBe(
      "Floor plans for this unit type are available on request.",
    );
    expect(floorPlanCaption(true)).toBeUndefined();
    expect(floorPlanCaption(false)).not.toContain("No floor plan drawing has been supplied");
  });
});
