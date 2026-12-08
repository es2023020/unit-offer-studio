import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  STANDARD_COSTS_HEADING,
  StandardExtraCostsPanel,
} from "@/components/standard-extra-costs-panel";
import type { ExtraCost } from "@/lib/offer-extra-costs";

// The walk found these built but invisible: the only screen that showed a
// project's standard extra costs was inside the 23-page dossier editor, behind
// "Edit 23-page content", so an admin never saw that a project carried them.
describe("standard extra costs on the project page", () => {
  it("shows the costs the project already holds, and takes another one", () => {
    const onChange = vi.fn();
    // The shape the app stores: projects.proposal_dossier is jsonb, so the rows
    // arrive as plain JSON, not as the editor's own objects.
    const stored = JSON.parse(
      JSON.stringify([{ label: "Club membership", amount: 320000, note: null }]),
    ) as ExtraCost[];

    render(<StandardExtraCostsPanel currency="EGP" onChange={onChange} value={stored} />);

    expect(screen.getByText(STANDARD_COSTS_HEADING)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Club membership")).toBeInTheDocument();
    expect(screen.getByDisplayValue("320000")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /parking/i }));

    expect(onChange).toHaveBeenCalledWith([
      { label: "Club membership", amount: 320000, note: null },
      { label: "Parking", amount: 0, note: "" },
    ]);
  });

  it("carries its own Save, so it is not saved by the dossier editor", () => {
    render(<StandardExtraCostsPanel currency="EGP" onChange={() => {}} value={[]} />);
    const save = screen.getByRole("button", { name: /save standard costs/i });
    expect(save).toHaveAttribute("type", "submit");
  });

  it("is on the project page, not behind the dossier editor", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/projects.tsx"),
      "utf8",
    );
    const panelAt = source.indexOf("<StandardExtraCostsPanel");
    const editorAt = source.indexOf("{dossierOpen ? (");

    expect(panelAt).toBeGreaterThan(-1);
    expect(editorAt).toBeGreaterThan(-1);
    // The panel is rendered before the editor is opened, so it is not inside it.
    expect(panelAt).toBeLessThan(editorAt);
  });
});
