import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import type { OfferRecord } from "@/lib/app-data";
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import { buildOfferPdfDocument, imageSizeFromDataUrl, loadDataUrlImage } from "@/lib/offer-pdf";

// --- Minimal PNG encoder (truecolor, no interlace) for synthetic fixtures ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crcInput = new Uint8Array(typeBytes.length + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, typeBytes.length);
  view.setUint32(8 + data.length, crc32(crcInput));
  return out;
}

export function makePngDataUrl(
  width: number,
  height: number,
  rgb: [number, number, number],
): string {
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[row + 1 + x * 3] = rgb[0];
      raw[row + 2 + x * 3] = rgb[1];
      raw[row + 3 + x * 3] = rgb[2];
    }
  }
  const idat = new Uint8Array(deflateSync(raw));
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = new Uint8Array(signature.length + 12 + 13 + 12 + idat.length + 12);
  let offset = 0;
  const put = (chunk: Uint8Array) => {
    png.set(chunk, offset);
    offset += chunk.length;
  };
  put(signature);
  put(pngChunk("IHDR", ihdr));
  put(pngChunk("IDAT", idat));
  put(pngChunk("IEND", new Uint8Array(0)));
  let binary = "";
  for (const byte of png) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}

// --- Fixtures -------------------------------------------------------------

const LANDSCAPE: [number, number] = [120, 80];

function makeSnapshot(brochurePages: Array<Record<string, unknown>>): OfferSnapshotInput {
  return {
    project: {
      name: "Lagoon Residences",
      developer_name: "Northline Urban Developments",
      location: "New Cairo",
      currency: "EGP",
      master_plan_path: "assets/master.png",
      logo_path: "assets/logo.png",
      brand_color: "#1A3C34",
      disclaimer: "Subject to contract.",
      developer_email: "sales@example.com",
      developer_phone: "+20 100 000 0000",
    },
    unit: {
      id: "unit-1",
      code: "B-104",
      floor: "1",
      unitNumber: "4",
      area: 120,
      bedrooms: 2,
      finishing: "Semi-finished",
      deliveryPeriod: "Q4 2028",
      status: "available",
      listPrice: 4_500_000,
      garagePrice: 250_000,
      priceValidUntil: null,
      maintenancePercent: 10,
      maintenanceBase: "list_price",
    },
    building: { id: "b1", code: "B", master_plan_x: 40, master_plan_y: 55 },
    buildingType: {
      name: "Type B",
      floor_plan_path: "assets/floor.png",
      specifications: [
        { floor: "Ground", area: 118, bedrooms: 2 },
        { floor: "Typical", area: 120, bedrooms: 2 },
      ],
    },
    includedBrochurePages: brochurePages,
    plans: [
      {
        plan: {
          name: "Express Plan",
          discountPercent: 5,
          startDate: "2026-12-01",
          monthsBetweenInstallments: 3,
          scheduleRows: [],
          garageInstallments: 2,
          validityStart: null,
          validityEnd: null,
        },
        calculation: {
          planPrice: 4_275_000,
          garagePrice: 250_000,
          maintenanceAmount: 450_000,
          installments: [
            {
              number: 1,
              label: "Down Payment",
              date: "2026-12-01",
              percentage: 50,
              amount: 2_137_500,
              garageAmount: 125_000,
              totalAmount: 2_262_500,
              deliveryMilestone: false,
            },
            {
              number: 2,
              label: "Delivery",
              date: "2028-10-01",
              percentage: 50,
              amount: 2_137_500,
              garageAmount: 125_000,
              totalAmount: 2_262_500,
              deliveryMilestone: true,
            },
          ],
        },
      },
      {
        plan: {
          name: "Extended Plan",
          discountPercent: 0,
          startDate: "2026-12-01",
          monthsBetweenInstallments: 3,
          scheduleRows: [],
          garageInstallments: 4,
          validityStart: null,
          validityEnd: null,
        },
        calculation: {
          planPrice: 4_500_000,
          garagePrice: 250_000,
          maintenanceAmount: 450_000,
          installments: Array.from({ length: 12 }, (_, i) => ({
            number: i + 1,
            label: `Installment ${i + 1}`,
            date: "2027-01-01",
            percentage: 8.33,
            amount: 375_000,
            garageAmount: 20_833,
            totalAmount: 395_833,
            deliveryMilestone: false,
          })),
        },
      },
    ],
  };
}

const offer: OfferRecord = {
  id: "offer-abcdef123456",
  project_id: "p1",
  unit_id: "unit-1",
  created_by: "u1",
  client_name: "Ahmed Samy",
  client_email: "ahmed@example.com",
  client_phone: "+20 111 222 3333",
  agent_name: "Mariam",
  agent_contact: "+20 100 999 8888",
  offer_date: "2026-11-24",
  valid_until: "2026-12-01",
  note: "",
  status: "sent",
  snapshot: makeSnapshot([]),
  created_at: "2026-11-24T00:00:00Z",
};

function makeAssetUrls(): Record<string, string> {
  return {
    "assets/master.png": makePngDataUrl(160, 100, [40, 90, 70]),
    "assets/logo.png": makePngDataUrl(40, 40, [20, 50, 40]),
    "assets/floor.png": makePngDataUrl(140, 100, [200, 200, 200]),
    "assets/page1.png": makePngDataUrl(LANDSCAPE[0], LANDSCAPE[1], [30, 60, 90]),
    "assets/page2.png": makePngDataUrl(LANDSCAPE[0], LANDSCAPE[1], [90, 60, 30]),
    "assets/page3.png": makePngDataUrl(LANDSCAPE[0], LANDSCAPE[1], [60, 90, 30]),
  };
}

function brochurePages(): Array<Record<string, unknown>> {
  return [
    { image_path: "assets/page1.png", slot_key: "cover", page_number: 1, include_in_offer: true },
    {
      image_path: "assets/page2.png",
      slot_key: "location",
      page_number: 2,
      include_in_offer: true,
    },
    {
      image_path: "assets/page3.png",
      slot_key: "about_developer",
      page_number: 3,
      include_in_offer: true,
    },
  ];
}

// --- Tests ------------------------------------------------------------------

describe("imageSizeFromDataUrl", () => {
  it("reads PNG dimensions", () => {
    const url = makePngDataUrl(123, 45, [1, 2, 3]);
    expect(imageSizeFromDataUrl(url)).toEqual({ width: 123, height: 45 });
  });

  it("returns null for non-image data", () => {
    expect(imageSizeFromDataUrl("data:text/plain;base64,aGVsbG8=")).toBeNull();
    expect(imageSizeFromDataUrl("https://example.com/x.png")).toBeNull();
  });
});

describe("loadDataUrlImage", () => {
  it("loads a PNG data URL without a DOM", async () => {
    const img = await loadDataUrlImage(makePngDataUrl(10, 20, [0, 0, 0]));
    expect(img).toMatchObject({ width: 10, height: 20, format: "PNG" });
  });
});

describe("buildOfferPdfDocument", () => {
  // These assert the full 23-spread sequence, which is the operator's draft. A client
  // copy drops the spreads with nothing sourced to print.
  const options = {
    imageLoader: (src: string | undefined) => loadDataUrlImage(src),
    mode: "draft" as const,
  };

  it("assembles brochure pages and generated pages in sequence order", async () => {
    const snapshot = makeSnapshot(brochurePages());
    const doc = await buildOfferPdfDocument(offer, snapshot, makeAssetUrls(), options);
    // cover, location, unit master plan, floor plan, plan A, plan B, about developer
    expect(doc.getNumberOfPages()).toBe(7);
  });

  it("prints every page at A4 landscape, whatever shape the brochure pages are", async () => {
    const snapshot = makeSnapshot(brochurePages());
    const doc = await buildOfferPdfDocument(offer, snapshot, makeAssetUrls(), options);
    doc.setPage(1);
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    // A4 landscape, fixed. A brochure page is a plate letterboxed inside it, never the
    // page itself, so the document size no longer follows the first brochure image.
    expect(width).toBeCloseTo(297, 0);
    expect(height).toBeCloseTo(210, 0);
  });

  it("falls back to a generated summary cover without brochure pages", async () => {
    const snapshot = makeSnapshot([]);
    const doc = await buildOfferPdfDocument(offer, snapshot, makeAssetUrls(), options);
    // summary cover + unit + floor + 2 payment plans
    expect(doc.getNumberOfPages()).toBe(5);
  });

  it("keeps a long payment schedule on its own page instead of paginating it", async () => {
    const snapshot = makeSnapshot(brochurePages());
    const longPlan = snapshot.plans[1]!;
    longPlan.calculation.installments = Array.from({ length: 80 }, (_, i) => ({
      number: i + 1,
      label: `Installment ${i + 1}`,
      date: "2027-01-01",
      percentage: 1.25,
      amount: 56_250,
      garageAmount: 3_125,
      totalAmount: 59_375,
      deliveryMilestone: i === 79,
    }));
    const doc = await buildOfferPdfDocument(offer, snapshot, makeAssetUrls(), options);
    // The schedule prints in columns on one page, so an eighty-instalment plan adds no
    // continuation page: the document keeps the same page count as the short plan.
    expect(doc.getNumberOfPages()).toBe(7);
  });

  it("generates all 23 two-page spreads with unnumbered Page 6, named hotel brand Page 7, room specs Page 19, and fixed Page 22", async () => {
    const base = makeSnapshot([
      {
        image_path: "assets/page3.png",
        slot_key: "branded_apartments",
        page_number: 22,
        include_in_offer: true,
        use_studio_layout: true,
      },
    ]);
    const snapshot: OfferSnapshotInput = {
      ...base,
      fullProposal: true,
      project: {
        ...base.project,
        unnumbered_master_plan_path: "assets/unnumbered-master.png",
        project_logo_path: "assets/logo.png",
        proposal_dossier: {
          hotline: "19840",
          website: "www.lagoon-residences.example",
          tagline: "Waterfront Residences in New Cairo",
          hotel_brand: "Kempinski Residences",
          hotel_rooms: 180,
          entry_points_count: 3,
          access_roads: ["North Ring Road", "Central Axis"],
          branded_apartments_title: "Kempinski Branded Apartments",
          branded_apartments_text: "Managed five-star residences with private concierge.",
        },
      },
      buildingType: {
        ...base.buildingType,
        terrace_area: 14,
        dressing_room: "Walk-in dressing suite",
        bathrooms: 2,
        room_dimensions: [
          { room: "Living & Dining", dimensions: "6.5 × 4.2 m" },
          { room: "Master Bedroom", dimensions: "4.6 × 3.8 m" },
        ],
      },
    };
    const assets = {
      ...makeAssetUrls(),
      "assets/unnumbered-master.png": makePngDataUrl(160, 100, [50, 100, 80]),
    };
    const doc = await buildOfferPdfDocument(offer, snapshot, assets, options);
    expect(doc.getNumberOfPages()).toBe(23);
    expect(doc.output("arraybuffer").byteLength).toBeGreaterThan(5000);
  });
});
