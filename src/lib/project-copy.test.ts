// @vitest-environment node
/**
 * Copying a project.
 *
 * The shape tested here is the one the app stores: a project row, building rows and
 * unit rows. What must not travel with a copy: the original's offers, plans, buyers,
 * uploaded files and pins, and any sign that a copied unit is sold or held.
 */
import { describe, expect, it } from "vitest";

import { copyProjectName, projectCopy } from "@/lib/project-copy";
import type { Building, Project, Unit } from "@/lib/workspace-store";

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "p1",
    name: "Badya",
    developer_name: "Palm Hills",
    location: "6th of October, Giza",
    currency: "EGP",
    status: "active",
    master_plan_path: "assets/master.png",
    unnumbered_master_plan_path: "assets/master-un.png",
    brochure_pdf_path: "assets/brochure.pdf",
    logo_path: "assets/logo.png",
    project_logo_path: "assets/project-logo.png",
    brand_color: "#1A3C34",
    developer_email: "sales@palmhills.example",
    developer_phone: "+20 100 000 0000",
    disclaimer: "Prices subject to change.",
    proposal_dossier: {
      hotline: "19840",
      standard_extra_costs: [{ label: "Clubhouse", amount: 250000 }],
      client_records: [{ id: "email:a@x.com", name: "Ahmed Samy", email: "a@x.com", phone: "" }],
    },
    created_by: "u1",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  } as Project;
}

function building(id: string, code: string): Building {
  return {
    id,
    project_id: "p1",
    building_type_id: "type-1",
    code,
    master_plan_x: 0.4,
    master_plan_y: 0.6,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function unit(overrides: Partial<Unit> = {}): Unit {
  return {
    id: "u1",
    project_id: "p1",
    building_id: "b1",
    building_type_id: "type-1",
    floor_plan_path: "assets/plan.png",
    code: "D2A8-02-0213",
    floor: "2",
    unit_number: "13",
    area: 154.67,
    bedrooms: 3,
    bathrooms: 2,
    terrace_area: 12,
    dressing_room: "yes",
    room_dimensions: [],
    finishing: "Semi-finished",
    delivery_period: "Dec 2030",
    status: "sold",
    list_price: 16371217,
    garage_price: 350000,
    price_valid_until: "2026-12-31",
    maintenance_percent: 8,
    maintenance_base: "list_price",
    source_label: "Building D2A8",
    ...overrides,
  } as Unit;
}

describe("a copied project", () => {
  const source = {
    project: project(),
    buildings: [building("b1", "D2A8"), building("b2", "D2A9")],
    units: [unit(), unit({ id: "u2", code: "D2A9-01-0101", building_id: "b2" })],
  };

  it("keeps the settings and the dossier, without the original's buyers", () => {
    const copy = projectCopy(source, "Badya (copy)");
    expect(copy.project.name).toBe("Badya (copy)");
    expect(copy.project.developer_name).toBe("Palm Hills");
    expect(copy.project.currency).toBe("EGP");
    expect(copy.dossier["hotline"]).toBe("19840");
    expect(copy.dossier["client_records"]).toBeUndefined();
  });

  it("keeps the buildings and every unit, in the right building", () => {
    const copy = projectCopy(source);
    expect(copy.buildings.map((item) => item.code)).toEqual(["D2A8", "D2A9"]);
    expect(copy.buildings[0]!.units).toHaveLength(1);
    expect(copy.buildings[1]!.units[0]!.code).toBe("D2A9-01-0101");
    expect(copy.unitsWithoutBuilding).toBe(0);
  });

  it("keeps the price and the terms, and no sign that a unit was sold or held", () => {
    const copy = projectCopy(source);
    const copied = copy.buildings[0]!.units[0]!;
    expect(copied.list_price).toBe(16371217);
    expect(copied.garage_price).toBe(350000);
    expect(copied.maintenance_percent).toBe(8);
    expect(copied.price_valid_until).toBe("2026-12-31");
    for (const gone of ["id", "status", "project_id", "building_id", "floor_plan_path"]) {
      expect(Object.keys(copied)).not.toContain(gone);
    }
  });

  it("leaves out a unit whose building the project no longer has, and says how many", () => {
    const copy = projectCopy({
      ...source,
      units: [...source.units, unit({ id: "u3", code: "GHOST-1", building_id: "gone" })],
    });
    const total = copy.buildings.reduce((sum, item) => sum + item.units.length, 0);
    expect(total).toBe(2);
    expect(copy.unitsWithoutBuilding).toBe(1);
  });

  it("does not copy a project's files, plans or offers", () => {
    const copy = projectCopy(source);
    const text = JSON.stringify(copy);
    for (const path of ["assets/master.png", "assets/brochure.pdf", "assets/plan.png"]) {
      expect(text).not.toContain(path);
    }
    expect(text).not.toContain("master_plan_x");
  });
});

describe("the name a copy gets", () => {
  it("adds (copy), then a number, without colliding", () => {
    expect(copyProjectName("Badya", ["Badya"])).toBe("Badya (copy)");
    expect(copyProjectName("Badya", ["Badya", "Badya (copy)"])).toBe("Badya (copy 2)");
    expect(copyProjectName("Badya", ["Badya", "Badya (copy)", "Badya (copy 2)"])).toBe(
      "Badya (copy 3)",
    );
  });

  it("compares names the way the database does, without case or padding", () => {
    expect(copyProjectName("Badya", ["  badya  ", "BADYA (COPY)"])).toBe("Badya (copy 2)");
  });

  it("never returns an empty name", () => {
    expect(copyProjectName("   ", [])).toBe("Project (copy)");
  });
});
