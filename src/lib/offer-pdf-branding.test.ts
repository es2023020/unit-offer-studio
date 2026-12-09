import { describe, expect, it, vi } from "vitest";

import type { OfferRecord } from "@/lib/app-data";
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import { buildOfferPdfDocument, loadDataUrlImage } from "@/lib/offer-pdf";

/**
 * The company's own branding on the document.
 *
 * What is checked here is the text the document draws and the colours it is built
 * from, because those are the two things a company can change. The rule that matters
 * most is the negative one: a company that has set nothing must draw exactly the same
 * document it drew before branding existed, so that rule is checked by comparing the
 * two runs line for line.
 */
const drawn = vi.hoisted(() => [] as string[]);
const themeCalls = vi.hoisted(() => [] as Array<[string | null, string | null]>);

vi.mock("@/lib/pdf-theme", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/pdf-theme")>();
  const record = <T,>(fn: T): T =>
    ((...args: unknown[]) => {
      for (const arg of args) {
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
    createTheme: (brand?: string | null, accent?: string | null) => {
      themeCalls.push([brand ?? null, accent ?? null]);
      return actual.createTheme(brand, accent);
    },
  };
});

function makeSnapshot(brandColor = ""): OfferSnapshotInput {
  return {
    project: {
      name: "Badya",
      developer_name: "Palm Hills",
      currency: "EGP",
      location: "6th of October, Giza",
      brand_color: brandColor,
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

function makeOffer(): OfferRecord {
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
  } as unknown as OfferRecord;
}

const PLATE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function render(branding: Record<string, string> | undefined, brandColor = "") {
  drawn.length = 0;
  themeCalls.length = 0;
  const doc = await buildOfferPdfDocument(makeOffer(), makeSnapshot(brandColor), { "assets/plate.png": PLATE }, {
    imageLoader: (src: string | undefined) => loadDataUrlImage(src),
    mode: "draft" as const,
    ...(branding ? { branding } : {}),
  });
  return { doc, drawn: [...drawn], theme: themeCalls[themeCalls.length - 1] ?? null };
}

describe("a company that has set no branding", () => {
  it("draws the same document as no branding at all", async () => {
    const none = await render(undefined);
    const empty = await render({});
    expect(empty.drawn).toEqual(none.drawn);
    expect(empty.doc.getNumberOfPages()).toBe(none.doc.getNumberOfPages());
    expect(empty.theme).toEqual(none.theme);
  });

  it("prints no company name anywhere", async () => {
    const none = await render(undefined);
    expect(none.drawn.join("|")).not.toContain("Palm Estates");
  });
});

describe("a company with branding", () => {
  it("prints its name in the running foot and on the cover", async () => {
    const { drawn: lines } = await render({ companyName: "Palm Estates" });
    const hits = lines.filter((line) => line.includes("Palm Estates"));
    // Once on the cover band, once in each page's foot: more than one, not zero.
    expect(hits.length).toBeGreaterThan(1);
  });

  it("prints the address and contact line on the cover", async () => {
    const { drawn: lines } = await render({
      companyName: "Palm Estates",
      footerAddress: "12 Nile Street, Cairo",
      contactLine: "+20 100 000 0000",
    });
    const coverLine = lines.find((line) => line.includes("12 Nile Street"));
    expect(coverLine).toBeDefined();
    expect(coverLine).toContain("Palm Estates");
    expect(coverLine).toContain("+20 100 000 0000");
  });

  it("keeps the address off the running foot so it cannot run into the spread number", async () => {
    const { drawn: lines } = await render({
      companyName: "Palm Estates",
      footerAddress: "12 Nile Street, Cairo",
    });
    // The address is printed once, on the cover. Every other page's foot carries the
    // name only, so a long address cannot collide with the spread number on the right.
    expect(lines.filter((line) => line.includes("12 Nile Street")).length).toBe(1);
    const footLines = lines.filter(
      (line) => line.includes("Palm Estates") && line.includes("Valid until"),
    );
    expect(footLines.length).toBeGreaterThan(0);
    expect(footLines.every((line) => !line.includes("12 Nile Street"))).toBe(true);
  });

  it("draws in the company's colours, not the project's", async () => {
    const { theme } = await render(
      { companyName: "Palm Estates", primaryColor: "#112233", secondaryColor: "#445566" },
      "#1f4e79",
    );
    expect(theme).toEqual(["#112233", "#445566"]);
  });

  it("uses the project's colour when the company set only a name", async () => {
    const { theme } = await render({ companyName: "Palm Estates" }, "#1f4e79");
    expect(theme).toEqual(["#1f4e79", null]);
  });

  it("keeps the page count of the unbranded document", async () => {    const none = await render(undefined);
    const branded = await render({
      companyName: "Palm Estates",
      footerAddress: "12 Nile Street, Cairo",
      contactLine: "+20 100 000 0000",
      primaryColor: "#112233",
    });
    expect(branded.doc.getNumberOfPages()).toBe(none.doc.getNumberOfPages());
  });

  it("drops the company name from the foot when the line would reach the spread number", async () => {
    drawn.length = 0;
    themeCalls.length = 0;
    const offer = {
      ...makeOffer(),
      client_name: "Abdelrahman Mohamed El-Sayed Hussein Fahmy",
    } as unknown as OfferRecord;
    await buildOfferPdfDocument(offer, makeSnapshot(), { "assets/plate.png": PLATE }, {
      imageLoader: (src: string | undefined) => loadDataUrlImage(src),
      mode: "draft" as const,
      branding: { companyName: "Palm Estates Real Estate Development" },
    });
    const footLines = drawn.filter((line) => line.includes("Valid until"));
    expect(footLines.length).toBeGreaterThan(0);
    expect(footLines.every((line) => !line.includes("Palm Estates"))).toBe(true);
    // The cover still carries the name: the foot is the only place that gives way.
    expect(drawn).toContain("Palm Estates Real Estate Development");
  });
});
