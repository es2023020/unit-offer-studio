import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EXTRA_COST_PRESETS, normaliseExtraCosts, type ExtraCost } from "@/lib/offer-extra-costs";
import { formatCurrency } from "@/lib/app-data";

type Props = {
  value: ExtraCost[];
  onChange: (next: ExtraCost[]) => void;
  currency: string;
};

/**
 * Costs the developer charges outside the unit price: club membership, parking,
 * maintenance deposit. They never enter the schedule; the PDF prints them in a
 * block of their own with a line saying they are not part of the price.
 */
export function ExtraCostsEditor({ value, onChange, currency }: Props) {
  const rows = value.length ? value : [];
  const update = (index: number, patch: Partial<ExtraCost>) => {
    const next = rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChange(next);
  };
  const total = normaliseExtraCosts(rows).reduce((sum, row) => sum + row.amount, 0);
  const missingPresets = EXTRA_COST_PRESETS.filter(
    (preset) => !rows.some((row) => row.label === preset),
  );

  return (
    <div className="space-y-3 rounded-lg border border-border/60 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Label>Charged separately by the developer</Label>
          <p className="text-xs text-muted-foreground">
            Club membership, parking, maintenance deposit. Printed on the summary page and marked
            as not part of the unit price.
          </p>
        </div>
        <span className="whitespace-nowrap text-sm font-medium">
          {formatCurrency(total, currency)}
        </span>
      </div>

      {rows.map((row, index) => (
        <div key={`${row.label}-${index}`} className="grid grid-cols-[1fr_140px_auto] items-center gap-2">
          <Input
            aria-label={`Cost ${index + 1} label`}
            placeholder="Club membership"
            value={row.label}
            onChange={(event) => update(index, { label: event.target.value })}
          />
          <Input
            aria-label={`Cost ${index + 1} amount`}
            inputMode="decimal"
            placeholder="0"
            value={row.amount ? String(row.amount) : ""}
            onChange={(event) => {
              const amount = Number(event.target.value.replace(/[^0-9.]/g, ""));
              update(index, { amount: Number.isFinite(amount) ? amount : 0 });
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove cost ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}

      <div className="flex flex-wrap gap-2">
        {missingPresets.map((preset) => (
          <Button
            key={preset}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange([...rows, { label: preset, amount: 0, note: "" }])}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> {preset}
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange([...rows, { label: "", amount: 0, note: "" }])}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> Other cost
        </Button>
      </div>
    </div>
  );
}
