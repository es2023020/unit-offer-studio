import * as React from "react";
import { useState, type FormEvent } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CalendarClock, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentRole } from "@/hooks/use-current-role";
import type { PaymentScheduleRow } from "@/lib/offer-engine";
import { type PlanRecord, type Project, type Unit } from "@/lib/app-data";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";

const initialRows: PaymentScheduleRow[] = [
  { label: "Payment", percentage: 100, installments: 1, remainder: false, deliveryMilestone: true },
];

export const Route = createFileRoute("/_authenticated/app/plans")({
  head: () => ({
    meta: [
      { title: "Payment plans · Unit Offer" },
      { name: "description", content: "Create valid payment schedules with exact installment totals." },
      { property: "og:title", content: "Payment plans · Unit Offer" },
      { property: "og:description", content: "Create valid payment schedules with exact installment totals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const [projectsResult, unitsResult, plansResult] = await Promise.all([
      supabase.from("projects").select("id, name, currency").order("name"),
      supabase.from("units").select("id, project_id, code, status, list_price, garage_price, price_valid_until"),
      supabase.from("payment_plans").select("*").order("created_at", { ascending: false }),
    ]);
    if (projectsResult.error) throw projectsResult.error;
    if (unitsResult.error) throw unitsResult.error;
    if (plansResult.error) throw plansResult.error;
    return { projects: projectsResult.data, units: unitsResult.data, plans: plansResult.data };
  },
  component: PlansPage,
});

function PlansPage() {
  const { projects, units, plans } = Route.useLoaderData();
  const router = useRouter();
  const role = useCurrentRole();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [rows, setRows] = useState<PaymentScheduleRow[]>(initialRows);
  const [appliesTo, setAppliesTo] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const project = projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const projectUnits = units.filter((unit) => unit.project_id === project?.id);
  const projectPlans = plans.filter((plan) => plan.project_id === project?.id);

  function updateRow(index: number, update: Partial<PaymentScheduleRow>) {
    setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...update } : row));
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    const form = new FormData(event.currentTarget);
    const planName = String(form.get("name") ?? "").trim();
    const validityStart = String(form.get("validity_start") ?? "") || null;
    const validityEnd = String(form.get("validity_end") ?? "") || null;
    const plan = {
      name: planName,
      discountPercent: Number(form.get("discount_percent") ?? 0),
      startDate: String(form.get("start_date") ?? ""),
      monthsBetweenInstallments: Number(form.get("months_between") ?? 1),
      scheduleRows: rows,
      garageInstallments: Number(form.get("garage_installments") ?? 1),
      validityStart,
      validityEnd,
    };
    const validationErrors = validateForSave(plan);
    if (validationErrors.length) {
      setError(validationErrors.join(" "));
      return;
    }
    setError("");
    setBusy(true);
    const { error: insertError } = await supabase.from("payment_plans").insert({
      project_id: project.id,
      name: plan.name,
      discount_percent: plan.discountPercent,
      start_date: plan.startDate,
      months_between_installments: plan.monthsBetweenInstallments,
      schedule_rows: rows as unknown as Json,
      delivery_milestone: rows.find((row) => row.deliveryMilestone)?.label ?? "On delivery",
      garage_installments: plan.garageInstallments,
      validity_start: validityStart,
      validity_end: validityEnd,
      applies_to_unit_ids: appliesTo,
    });
    setBusy(false);
    if (insertError) setError(insertError.message);
    else {
      setFormOpen(false);
      setRows(initialRows);
      setAppliesTo([]);
      await router.invalidate();
    }
  }

  if (!projects.length) {
    return <div className="border-y border-border py-16 text-center"><CalendarClock aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><h1 className="mt-4 font-display text-4xl">Payment plans</h1><p className="mt-2 text-sm text-muted-foreground">Add a project before creating a payment plan.</p></div>;
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-medium text-primary">Pricing rules</p><h1 className="mt-2 font-display text-4xl sm:text-5xl">Payment plans</h1><p className="mt-3 text-sm text-muted-foreground">Validated schedules are calculated against a unit’s current price.</p></div>
        {role === "admin" ? <Button onClick={() => setFormOpen(!formOpen)} type="button"><Plus aria-hidden="true" /> {formOpen ? "Close form" : "New plan"}</Button> : null}
      </div>
      <div className="max-w-sm">
        <Select onValueChange={setProjectId} value={project?.id ?? ""}><SelectTrigger aria-label="Choose project"><SelectValue /></SelectTrigger><SelectContent>{projects.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select>
      </div>
      {error ? <p className="border-l-2 border-destructive px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}

      {formOpen && role === "admin" ? (
        <form className="space-y-6 border border-border bg-card p-5" onSubmit={(event) => void savePlan(event)}>
          <div><h2 className="font-semibold">New payment plan</h2><p className="mt-1 text-sm text-muted-foreground">Percentages, the delivery milestone, and every installment are checked before saving.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Plan name"><Input autoFocus name="name" placeholder="Construction milestones" required /></Field>
            <Field label="Price discount (%)"><Input defaultValue="0" max="100" min="0" name="discount_percent" required step="0.01" type="number" /></Field>
            <Field label="First payment date"><Input name="start_date" required type="date" /></Field>
            <Field label="Months between installments"><Input defaultValue="1" min="1" name="months_between" required type="number" /></Field>
            <Field label="Garage installments"><Input defaultValue="1" min="1" name="garage_installments" required type="number" /></Field>
            <Field label="Plan starts being valid"><Input name="validity_start" type="date" /></Field>
            <Field label="Plan valid through"><Input name="validity_end" type="date" /></Field>
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-medium">Payment schedule</h3><p className="text-xs text-muted-foreground">Remainder rows divide the unpaid percentage evenly.</p></div><Button onClick={() => setRows((current) => [...current, { label: "", percentage: 0, installments: 1, remainder: false, deliveryMilestone: false }])} size="sm" type="button" variant="outline"><Plus aria-hidden="true" /> Add row</Button></div>
            <div className="space-y-2">
              {rows.map((row, index) => (
                <div className="grid gap-2 border border-border p-3 sm:grid-cols-[minmax(120px,1.2fr)_120px_120px_auto_auto_36px] sm:items-end" key={`row-${index}`}>
                  <Field label="Payment label"><Input onChange={(event) => updateRow(index, { label: event.target.value })} placeholder="Reservation" required value={row.label} /></Field>
                  <Field label="Percent"><Input disabled={row.remainder} max="100" min="0" onChange={(event) => updateRow(index, { percentage: Number(event.target.value) })} step="0.01" type="number" value={row.remainder ? "—" : row.percentage ?? 0} /></Field>
                  <Field label="Installments"><Input min="1" onChange={(event) => updateRow(index, { installments: Number(event.target.value) })} type="number" value={row.installments} /></Field>
                  <label className="flex h-9 items-center gap-2 text-xs text-muted-foreground"><input checked={row.remainder} onChange={(event) => updateRow(index, { remainder: event.target.checked, percentage: event.target.checked ? null : 0 })} type="checkbox" /> Remainder</label>
                  <label className="flex h-9 items-center gap-2 text-xs text-muted-foreground"><input checked={row.deliveryMilestone} onChange={(event) => updateRow(index, { deliveryMilestone: event.target.checked, installments: event.target.checked ? 1 : row.installments })} type="checkbox" /> At delivery</label>
                  <Button aria-label={`Remove payment row ${index + 1}`} className="h-9 w-9" disabled={rows.length <= 1} onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))} size="icon" type="button" variant="ghost"><Trash2 aria-hidden="true" /></Button>
                </div>
              ))}
            </div>
          </div>

          {projectUnits.length ? (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Applies to</legend>
              <p className="mb-3 text-xs text-muted-foreground">Leave all units unchecked to make this plan available for every unit in this project.</p>
              <div className="grid max-h-40 gap-2 overflow-y-auto border-y border-border py-3 sm:grid-cols-2 xl:grid-cols-3">
                {projectUnits.map((unit) => (
                  <label className="flex items-center gap-2 text-sm" key={unit.id}>
                    <input checked={appliesTo.includes(unit.id)} onChange={(event) => setAppliesTo((current) => event.target.checked ? [...current, unit.id] : current.filter((id) => id !== unit.id))} type="checkbox" />
                    <span>{unit.code}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          <div className="flex justify-end gap-2"><Button onClick={() => setFormOpen(false)} type="button" variant="outline">Cancel</Button><Button disabled={busy} type="submit">{busy ? "Saving…" : "Validate & save plan"}</Button></div>
        </form>
      ) : null}

      <section className="border-y border-border">
        {projectPlans.length ? projectPlans.map((plan) => (
          <PlanSummary key={plan.id} plan={plan} units={projectUnits} />
        )) : <div className="py-14 text-center"><CalendarClock aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">No payment plans</p><p className="mt-1 text-sm text-muted-foreground">Add plans after entering your developer’s payment rules.</p></div>}
      </section>
    </div>
  );
}

function PlanSummary({ plan, units }: { plan: PlanRecord; units: Array<Pick<Unit, "id" | "code">> }) {
  const rawRows = Array.isArray(plan.schedule_rows) ? plan.schedule_rows : [];
  const rows = rawRows as unknown as PaymentScheduleRow[];
  const unitCodes = plan.applies_to_unit_ids.length
    ? units.filter((unit) => plan.applies_to_unit_ids.includes(unit.id)).map((unit) => unit.code)
    : [];
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-card px-4 py-4 last:border-b-0 sm:px-5">
      <div className="min-w-0"><p className="font-semibold">{plan.name}</p><p className="mt-1 text-sm text-muted-foreground">{plan.discount_percent}% discount · {rows.length} payment rows · every {plan.months_between_installments} month(s)</p><p className="mt-1 text-xs text-muted-foreground">{unitCodes.length ? unitCodes.join(", ") : "All units"}</p></div>
      <div className="text-right text-sm"><p className="font-medium">Starts {plan.start_date}</p><p className="mt-1 text-xs text-muted-foreground">{plan.validity_end ? `Valid through ${plan.validity_end}` : "No end date"}</p></div>
    </div>
  );
}

function validateForSave(plan: {
  name: string;
  discountPercent: number;
  startDate: string;
  monthsBetweenInstallments: number;
  scheduleRows: PaymentScheduleRow[];
  garageInstallments: number;
  validityStart: string | null;
  validityEnd: string | null;
}): string[] {
  const errors: string[] = [];
  if (!plan.name) errors.push("Enter a plan name.");
  if (plan.discountPercent < 0 || plan.discountPercent > 100) errors.push("Discount must be between 0% and 100%.");
  if (!plan.startDate) errors.push("Choose the first payment date.");
  if (plan.monthsBetweenInstallments < 1) errors.push("Set a valid installment interval.");
  if (plan.garageInstallments < 1) errors.push("Garage payments need at least one installment.");
  if (plan.validityStart && plan.validityEnd && plan.validityEnd < plan.validityStart) errors.push("Plan end date must not come before its start date.");
  if (plan.scheduleRows.some((row) => !row.label.trim())) errors.push("Every payment row needs a label.");
  const fixed = plan.scheduleRows.filter((row) => !row.remainder).reduce((sum, row) => sum + (row.percentage ?? 0), 0);
  const remainderCount = plan.scheduleRows.filter((row) => row.remainder).length;
  if (remainderCount > 1) errors.push("Use only one remainder row.");
  if (remainderCount === 0 && Math.abs(fixed - 100) > 0.0001) errors.push("Payment percentages must total 100%.");
  if (remainderCount === 1 && fixed >= 100) errors.push("Fixed payments must leave an amount for the remainder row.");
  if (plan.scheduleRows.filter((row) => row.deliveryMilestone).length !== 1) errors.push("Exactly one payment row must mark delivery.");
  if (plan.scheduleRows.some((row) => row.deliveryMilestone && row.installments !== 1)) errors.push("The delivery milestone must be one payment.");
  return errors;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const id = `plan-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}</div>;
}