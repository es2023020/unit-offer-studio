import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { UnitPriceFields } from "@/components/unit-price-fields";
import { parseUnitPriceFields } from "@/lib/unit-price-fields";

/**
 * The unit form has to carry a split price without anyone writing the database by
 * hand, so these read the fields off the rendered form and put them through the same
 * parser the save uses.
 */
describe("the price fields on the unit form", () => {
  it("saves what is typed into the three fields", () => {
    const { container } = render(
      <form>
        <UnitPriceFields />
      </form>,
    );

    fireEvent.change(screen.getByLabelText("Base price"), { target: { value: "12489000" } });
    fireEvent.change(screen.getByLabelText("Finishing price"), { target: { value: "3882217" } });
    fireEvent.change(screen.getByLabelText("Club membership fee"), {
      target: { value: "320000" },
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    expect(parseUnitPriceFields(new FormData(form!))).toEqual({
      base_price: 12_489_000,
      finishing_price: 3_882_217,
      club_fee: 320_000,
    });
  });

  it("shows a unit's recorded figures when it is edited", () => {
    render(
      <form>
        <UnitPriceFields defaults={{ base_price: 12_489_000, finishing_price: 3_882_217, club_fee: 320_000 }} />
      </form>,
    );
    expect((screen.getByLabelText("Base price") as HTMLInputElement).value).toBe("12489000");
    expect((screen.getByLabelText("Finishing price") as HTMLInputElement).value).toBe("3882217");
    expect((screen.getByLabelText("Club membership fee") as HTMLInputElement).value).toBe("320000");
  });

  it("leaves the fields empty for a unit that has none, and says when the split prints", () => {
    render(
      <form>
        <UnitPriceFields defaults={{ base_price: null, finishing_price: null, club_fee: null }} />
      </form>,
    );
    expect((screen.getByLabelText("Base price") as HTMLInputElement).value).toBe("");
    expect(
      screen.getByText(/only when base price plus finishing price equals the list price/i),
    ).toBeTruthy();
  });
});
