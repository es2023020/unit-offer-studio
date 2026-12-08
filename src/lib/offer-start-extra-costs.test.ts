// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { offerStartExtraCosts } from "@/lib/standard-extra-costs";

// The walk set Parking 250000 on the project page, saved it, reloaded, and the new
// offer still started at nothing while the panel said "a new offer starts with
// these". These are the project row and the offer row, both in the stored shape.
const projectRow = JSON.parse(
  JSON.stringify({
    id: "p-1",
    name: "Badya",
    proposal_dossier: {
      standard_extra_costs: [{ label: "Parking", amount: 250000, note: null }],
    },
  }),
);

describe("what a new offer starts with", () => {
  it("takes the project's standard costs from the stored project row", () => {
    expect(offerStartExtraCosts(projectRow)).toEqual([
      { label: "Parking", amount: 250000, note: "" },
    ]);
  });

  it("carries them into the offer row that gets saved", () => {
    const draft = {
      client_name: "Claire Bennett",
      snapshot: { extraCosts: offerStartExtraCosts(projectRow) },
    };
    const savedRow = JSON.parse(JSON.stringify(draft));
    expect(savedRow.snapshot.extraCosts).toEqual([{ label: "Parking", amount: 250000, note: "" }]);
  });

  it("starts empty for a project that has none", () => {
    expect(offerStartExtraCosts(JSON.parse(JSON.stringify({ id: "p-2", proposal_dossier: {} })))).toEqual([]);
    expect(offerStartExtraCosts(null)).toEqual([]);
  });

  it("is what the offer screen reads, not the browser project list", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).toContain("offerStartExtraCosts(project)");
    expect(source).not.toContain("listProjects().find((item) => item.id === value)");
  });
});
