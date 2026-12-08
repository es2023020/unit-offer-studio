/**
 * The price fields a unit carries beyond its list price.
 *
 * A developer's price list often splits the unit price into a base price and a
 * finishing price, and charges a club membership outside it. These were database
 * columns with no screen and no importer behind them, so a project could only carry
 * a split price if someone wrote the database by hand. They are entered here now,
 * and the print rule is unchanged: the split appears on the offer only when base
 * plus finishing equals the list price (see priceBreakdown), so entering them can
 * never make the document state two numbers that contradict the price it quotes.
 */

export const UNIT_PRICE_FIELDS = [
  {
    name: "base_price",
    label: "Base price",
    hint: "Optional. Prints as the first half of the split.",
  },
  {
    name: "finishing_price",
    label: "Finishing price",
    hint: "Optional. Prints beside the base price.",
  },
  {
    name: "club_fee",
    label: "Club membership fee",
    hint: "Optional. Charged outside the unit price.",
  },
] as const;

export type UnitPriceFieldName = (typeof UNIT_PRICE_FIELDS)[number]["name"];

export type UnitPriceFields = Record<UnitPriceFieldName, number | null>;

/** What the split needs to print, in one line beside the fields. */
export function splitHint(): string {
  return "The split prints on the offer only when base price plus finishing price equals the list price.";
}

/**
 * Read the three fields off the form.
 *
 * Blank means the price list states nothing here, which is not the same as zero and
 * must stay null: a stored zero would print a finishing price of nothing. Anything
 * else has to be a number of 0 or more, and says so rather than being dropped.
 */
export function parseUnitPriceFields(form: FormData): UnitPriceFields {
  const fields = {} as UnitPriceFields;
  for (const field of UNIT_PRICE_FIELDS) {
    const raw = String(form.get(field.name) ?? "")
      .trim()
      .replace(/[,\s]/g, "");
    if (!raw) {
      fields[field.name] = null;
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`${field.label} must be a number of 0 or more, or left blank.`);
    }
    fields[field.name] = value;
  }
  return fields;
}
