import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ExtraCostsEditor } from "@/components/extra-costs-editor";
import type { ExtraCost } from "@/lib/offer-extra-costs";

function Harness({ onChange }: { onChange: (next: ExtraCost[]) => void }) {
  const [value, setValue] = useState<ExtraCost[]>([]);
  return (
    <ExtraCostsEditor
      value={value}
      currency="EGP"
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe("costs charged outside the unit price", () => {
  it("adds a club membership and reports its amount", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Club membership/i }));
    fireEvent.change(screen.getByLabelText("Cost 1 amount"), { target: { value: "320000" } });

    expect(onChange).toHaveBeenLastCalledWith([
      { label: "Club membership", amount: 320_000, note: "" },
    ]);
    expect(screen.getByText(/not part of the unit price/i)).toBeTruthy();
  });

  it("removes a cost again", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Parking/i }));
    fireEvent.click(screen.getByLabelText("Remove cost 1"));

    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe("a cost the offer already prints", () => {
  it("says so instead of letting the page state it twice", () => {
    render(
      <ExtraCostsEditor
        currency="EGP"
        onChange={() => {}}
        ownedLines={{ club: 320_000, maintenance: 1_309_698 }}
        value={[{ label: "Club membership", amount: 320_000, note: "" }]}
      />,
    );
    expect(screen.getByText(/Already printed from the unit record/)).toBeTruthy();
    expect(screen.getByText(/will not appear on the offer/)).toBeTruthy();
  });

  it("says when the typed amount differs from the recorded one", () => {
    render(
      <ExtraCostsEditor
        currency="EGP"
        onChange={() => {}}
        ownedLines={{ club: 320_000 }}
        value={[{ label: "Club membership", amount: 350_000, note: "" }]}
      />,
    );
    expect(screen.getByText(/its amount differs from the recorded figure/)).toBeTruthy();
  });

  it("stays quiet for a cost the unit record does not carry", () => {
    render(
      <ExtraCostsEditor
        currency="EGP"
        onChange={() => {}}
        ownedLines={{ club: 320_000 }}
        value={[{ label: "Parking", amount: 50_000, note: "" }]}
      />,
    );
    expect(screen.queryByText(/Already printed from the unit record/)).toBeNull();
  });
});
