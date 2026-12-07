import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { OfferRecord } from "@/lib/app-data";
import type { OfferSnapshotInput } from "@/lib/offer-engine";
import {
  StudioSpreadPreviewCard,
  previewDossierFields,
} from "@/routes/_authenticated/app/offers";

// The dossier a project seeded from the template still holds, verbatim from the saved
// BADY-2026-0009 offer: a hotline and a website the developer never gave.
const project = {
  name: "Badya",
  developer_name: "Palm Hills Developments",
  location: "6th of October City",
  currency: "EGP",
  developer_phone: "",
  developer_email: "",
  proposal_dossier: {
    hotline: "19840",
    website: "www.northline-developments.example",
    hotel_brand: "Vespera Grand Hotel & Residences",
    branded_apartments_title: "Vespera Grand Hotel & Residences Serviced Residences",
    branded_apartments_features: [
      "Direct hospitality operations by Vespera Grand Hotel & Residences",
      "À-la-carte housekeeping",
    ],
    developer_track_record: [
      { label: "Years of development track record", metric: "22+" },
      { label: "Completed master plans", metric: "14" },
      { label: "Units delivered", metric: "18,500+" },
      { label: "On-time delivery", metric: "98%" },
    ],
    developer_history: "Palm Hills Developments has shaped landmark mixed-use communities.",
  },
} as unknown as Record<string, unknown>;

const offer = {
  id: "offer-1",
  client_name: "Client",
  offer_date: "2026-12-07",
  valid_until: "2026-12-22",
  status: "draft",
} as unknown as OfferRecord;

const snapshot = {
  project,
  unit: { code: "D2A8-02-0213", area: 154.67, bedrooms: 3, floor: "02", listPrice: 16371217 },
  building: { code: "D2A8" },
  plans: [],
  includedBrochurePages: [],
} as unknown as OfferSnapshotInput;

function renderSpread(slotKey: "cover" | "about_developer") {
  const fields = previewDossierFields(project);
  return render(
    <StudioSpreadPreviewCard
      slotKey={slotKey}
      slotNumber={1}
      slotTitle="Cover"
      brandColor="#1E3A5F"
      projectName="Badya"
      developerName="Palm Hills Developments"
      projectLocation="6th of October City"
      currency="EGP"
      logoSrc={undefined}
      projectLogoSrc={undefined}
      unnumberedMasterSrc={undefined}
      hotelBrand={fields.hotelBrand}
      dossier={fields.dossier}
      hotline={fields.hotline}
      website={fields.website}
      offer={offer}
      snapshot={snapshot}
      resolveSlotSrc={() => undefined}
    />,
  );
}

describe("preview spread prints only what the developer supplied", () => {
  it("keeps the template's hotline and website off the cover", () => {
    const { container } = renderSpread("cover");
    const text = container.textContent ?? "";
    expect(text).not.toContain("19840");
    expect(text).not.toContain("northline-developments.example");
    expect(text).not.toContain("Vespera");
  });

  it("keeps the template's invented partner off the closing spread", () => {
    const { container } = renderSpread("about_developer");
    const text = container.textContent ?? "";
    expect(text).not.toContain("19840");
    expect(text).not.toContain("northline-developments.example");
    expect(text).not.toContain("Vespera");
    expect(text).not.toContain("22+");
  });
});
