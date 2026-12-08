import { describe, expect, it } from "vitest";

import { projectSetupChanges } from "@/lib/project-setup-diff";

const current = {
  name: "Badya",
  developer_name: "Palm Hills Developments",
  location: "Badya, 6th of October City, West Cairo, Egypt",
  currency: "EGP",
};

describe("what applying an extracted setup changes", () => {
  it("shows a project name the extraction got wrong, so it is seen before it lands", () => {
    const changes = projectSetupChanges(current, { name: "BADYÃ" });

    expect(changes).toEqual([{ label: "Project name", before: "Badya", after: "BADYÃ" }]);
  });

  it("shows a location that lost the development's own name", () => {
    const changes = projectSetupChanges(current, { location: "6th of October City, Egypt" });

    expect(changes.map((change) => change.label)).toEqual(["Location"]);
    expect(changes[0]?.before).toContain("Badya");
    expect(changes[0]?.after).not.toContain("Badya");
  });

  it("leaves out a field the extraction did not return at all", () => {
    expect(projectSetupChanges(current, {})).toEqual([]);
  });

  it("treats a value that only differs in case or spacing as no change", () => {
    expect(projectSetupChanges(current, { currency: "egp", name: "  Badya  " })).toEqual([]);
  });

  it("keeps the order a reader expects", () => {
    const changes = projectSetupChanges(current, {
      name: "Moon Heights",
      developer_name: "Palm Hills",
      location: "Badya, 6th of October City, West Cairo, Egypt",
      currency: "USD",
    });

    expect(changes.map((change) => change.label)).toEqual([
      "Project name",
      "Developer",
      "Currency",
    ]);
  });
});
