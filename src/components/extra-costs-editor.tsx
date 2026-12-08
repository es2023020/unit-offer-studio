import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EXTRA_COST_PRESETS,
  extraCostOwner,
  normaliseExtraCosts,
  type ExtraCost,
  type ExtraCostOwners,
} from "@/lib/offer-extra-costs";
import { formatCurrency } from "@/lib/app-data";

type Props = {
  value: ExtraCost[];
  onChange: (next: ExtraCost[]) => void;
  currency: string;
  /**
   * The figures the offer already prints from the unit record. A row under one of
   * these names would be the same charge twice, so it is flagged here and left off
   * the document.
   */
  ownedLines?: Partial<ExtraCostOwners>;
};

/**
 * Costs the developer charges outside the unit price: club membership, parking,
 * maintenance deposit. They never enter the schedule; the PDF prints them in a
 * block of their own with a line saying they are not part of the price.
 */
export function ExtraCostsEditor({ value, onChange, currency, ownedLines }: Props) {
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

      {rows.map((row, index) => {
        const owner = extraCostOwner(row.label);
        const recorded = owner ? (ownedLines?.[owner] ?? 0) : 0;
        return (
          <div className="space-y-1.5" key={`${row.label}-${index}`}>
            <div className="grid grid-cols-[1fr_140px_auto] items-center gap-2">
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
            {recorded > 0 ? (
              <p className="text-xs text-amber-700">
                {`Already printed from the unit record (${formatCurrency(recorded, currency)}). `}
                This row will not appear on the offer
                {Math.abs(row.amount - recorded) >= 0.005
                  ? ", and its amount differs from the recorded figure."
                  : "."}
              </p>
            ) : null}
          </div>
        );
      })}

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
