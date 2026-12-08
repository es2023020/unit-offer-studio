import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FinancialPolicyFields, FinancialRate } from "@/lib/offer-financial-policy";

/**
 * The developer's fees and the company's discount rate, on the project page.
 *
 * They belong to the project, not to a buyer or an offer: VAT and registration to the
 * developer, the clubhouse fee to the development, the annual discount rate to
 * whoever is selling. A box left empty is stored as unset, so the offer screen leaves
 * that line out of its totals instead of printing a confident zero.
 */
export const FINANCIAL_POLICY_HEADING = "Fees & discount rate";

type Props = {
  currency: string;
  value: FinancialPolicyFields;
  onChange: (next: FinancialPolicyFields) => void;
};

/** Text in the box, a number or null in the row: blank means nobody has set it. */
export function parseFinancialRate(value: string): FinancialRate {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function asText(value: FinancialRate): string {
  return value === null ? "" : String(value);
}

export function FinancialPolicyPanel({ currency, value, onChange }: Props) {
  const set = (key: keyof FinancialPolicyFields) => (raw: string) =>
    onChange({ ...value, [key]: parseFinancialRate(raw) });

  return (
    <div className="rounded-xl border border-border/80 bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">{FINANCIAL_POLICY_HEADING}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          What this developer charges on top of the unit price, and the rate the company
          discounts future installments by. Leave a box empty and the offer leaves that line
          out of its totals rather than showing a zero.
        </p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="financial-vat">VAT %</Label>
          <Input
            id="financial-vat"
            inputMode="decimal"
            onChange={(event) => set("vat_percent")(event.target.value)}
            placeholder="Not set"
            value={asText(value.vat_percent)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="financial-registration">Registration %</Label>
          <Input
            id="financial-registration"
            inputMode="decimal"
            onChange={(event) => set("registration_fee_percent")(event.target.value)}
            placeholder="Not set"
            value={asText(value.registration_fee_percent)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="financial-clubhouse">Clubhouse fee ({currency})</Label>
          <Input
            id="financial-clubhouse"
            inputMode="decimal"
            onChange={(event) => set("clubhouse_fee")(event.target.value)}
            placeholder="Not set"
            value={asText(value.clubhouse_fee)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="financial-rate">Annual discount rate %</Label>
          <Input
            id="financial-rate"
            inputMode="decimal"
            onChange={(event) => set("annual_discount_rate_percent")(event.target.value)}
            placeholder="Not set"
            value={asText(value.annual_discount_rate_percent)}
          />
        </div>
      </div>
    </div>
  );
}
