import { describe, expect, it } from "vitest";

import { stripTemplateCopy, unsourcedDossierKeys } from "@/lib/dossier-sources";

const project = {
  name: "Scenes",
  developer_name: "Palm Hills Developments",
  location: "6th of October City",
  developer_phone: "",
};

describe("copy a project was seeded with", () => {
  it("finds the hotel, the room count and the amenity specifics", () => {
    const dossier = {
      hotel_brand: "Vespera Grand Hotel & Residences",
      hotel_rooms: 220,
      pools_gym_highlights: [
        "25m temperature-controlled lap pool & sun loungers",
        "Panoramic strength, cardio & yoga studio",
        "Sauna, steam suites & recovery lounges",
      ],
      entry_points_count: 4,
    };
    expect(unsourcedDossierKeys(dossier, project).sort()).toEqual(
      ["entry_points_count", "hotel_brand", "hotel_rooms", "pools_gym_highlights"].sort(),
    );
  });

  it("stops printing it without deleting it from the record", () => {
    const dossier = { hotel_brand: "Vespera Grand Hotel & Residences", hotline: "19840" };
    const clean = stripTemplateCopy(dossier, project);
    expect(clean.hotel_brand).toBe("");
    expect(clean.hotline).toBe("");
    expect(dossier.hotel_brand).toBe("Vespera Grand Hotel & Residences");
  });

  it("lets real content print the moment it stops matching the template", () => {
    const dossier = { hotel_brand: "Fairmont", pools_gym_highlights: ["Rooftop pool"] };
    expect(unsourcedDossierKeys(dossier, project)).toEqual([]);
  });

  it("keeps a hotline the project record itself supplies", () => {
    const withPhone = { ...project, developer_phone: "+20 100 000 0000" };
    expect(unsourcedDossierKeys({ hotline: "+20 100 000 0000" }, withPhone)).toEqual([]);
  });
});

describe("a list an earlier strip already half-cleaned", () => {
  it("drops the remaining seeded items and leaves the operator's own", () => {
    const dossier = {
      branded_apartments_features: [
        "À-la-carte housekeeping, maintenance & airport chauffeur transfers",
        "Our own note about the concierge",
      ],
    };
    const clean = stripTemplateCopy(dossier, project);
    expect(clean.branded_apartments_features).toEqual(["Our own note about the concierge"]);
  });
});
