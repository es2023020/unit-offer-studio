import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { splitHint, UNIT_PRICE_FIELDS, type UnitPriceFields as PriceFields } from "@/lib/unit-price-fields";

/**
 * The three price fields a unit carries beyond its list price.
 *
 * Rendered from the same list the parser reads, so a field can never exist on the
 * form without being saved, or be saved without being on the form.
 */
export function UnitPriceFields({ defaults }: { defaults?: Partial<PriceFields> | null }) {
  return (
    <>
      {UNIT_PRICE_FIELDS.map((field) => {
        const id = `unit-${field.name.replace(/_/g, "-")}`;
        const value = defaults?.[field.name];
        return (
          <div className="space-y-2" key={field.name}>
            <Label htmlFor={id}>{field.label}</Label>
            <Input
              defaultValue={value === null || value === undefined ? "" : String(value)}
              id={id}
              min="0"
              name={field.name}
              placeholder="Optional"
              step="0.01"
              type="number"
            />
            <p className="text-xs text-muted-foreground">{field.hint}</p>
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground sm:col-span-3 xl:col-span-4">{splitHint()}</p>
    </>
  );
}
