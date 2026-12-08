import { Button } from "@/components/ui/button";
import { ExtraCostsEditor } from "@/components/extra-costs-editor";
import type { ExtraCost } from "@/lib/offer-extra-costs";

/**
 * The costs a developer charges on every offer in a project, on the project page.
 *
 * They were built, saved and used by new offers, but the only screen that showed
 * them was inside the 23-page dossier editor behind "Edit 23-page content", so an
 * admin had no way to see that a project carried them. They sit on the project
 * page now with their own Save; the editor keeps the rest of the dossier.
 */
export const STANDARD_COSTS_HEADING = "Standard extra costs";

type Props = {
  currency: string;
  value: ExtraCost[];
  onChange: (next: ExtraCost[]) => void;
  saving?: boolean;
};

export function StandardExtraCostsPanel({ currency, value, onChange, saving = false }: Props) {
  return (
    <div className="rounded-xl border border-border/80 bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{STANDARD_COSTS_HEADING}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            What this developer charges outside the unit price on every offer in this project: club
            membership, parking, maintenance deposit. A new offer starts with these, and can still
            change its own copy afterwards.
          </p>
        </div>
        <Button className="whitespace-nowrap" disabled={saving} size="sm" type="submit" variant="outline">
          {saving ? "Saving…" : "Save standard costs"}
        </Button>
      </div>
      <div className="mt-3">
        <ExtraCostsEditor currency={currency} onChange={onChange} value={value} />
      </div>
    </div>
  );
}
