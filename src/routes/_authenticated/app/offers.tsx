import { useEffect, useState, type FormEvent } from "react";
import * as React from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { FileText, Printer, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  addDaysIso,
  formatCurrency,
  formatDate,
  signedAssetUrl,
  todayIsoDate,
  type Building,
  type BuildingType,
  type BrochurePage,
  type OfferRecord,
  type PlanRecord,
  type Project,
  type Unit,
} from "@/lib/app-data";
import {
  buildPaymentSchedule,
  createOfferSnapshot,
  validatePaymentPlan,
  validateUnitForOffer,
  type OfferSnapshotInput,
  type OfferUnit,
  type PaymentPlan,
  type PaymentScheduleRow,
} from "@/lib/offer-engine";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/app/offers")({
  head: () => ({
    meta: [
      { title: "Offers · Unit Offer" },
      { name: "description", content: "Prepare, save, and print accurate property offers for clients." },
      { property: "og:title", content: "Client offers · Unit Offer" },
      { property: "og:description", content: "Prepare, save, and print accurate property offers for clients." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const [projectsResult, unitsResult, buildingsResult, typesResult, pagesResult, plansResult, offersResult] = await Promise.all([
      supabase.from("projects").select("*").order("name"),
      supabase.from("units").select("*").order("code"),
      supabase.from("buildings").select("*"),
      supabase.from("building_types").select("*"),
      supabase.from("brochure_pages").select("*", { order: "page_number" }),
      supabase.from("payment_plans").select("*", { order: "name" }),
      supabase.from("offers").select("*").order("created_at", { ascending: false }).limit(20),
    ]);
    if (projectsResult.error) throw projectsResult.error;
    if (unitsResult.error) throw unitsResult.error;
    if (buildingsResult.error) throw buildingsResult.error;
    if (typesResult.error) throw typesResult.error;
    if (pagesResult.error) throw pagesResult.error;
    if (plansResult.error) throw plansResult.error;
    if (offersResult.error) throw offersResult.error;
    return {
      projects: projectsResult.data,
      units: unitsResult.data,
      buildings: buildingsResult.data,
      buildingTypes: typesResult.data,
      pages: pagesResult.data,
      plans: plansResult.data,
      offers: offersResult.data,
    };
  },
  component: OffersPage,
});

function OffersPage() {
  const { projects, units, buildings, buildingTypes, pages, plans, offers } = Route.useLoaderData();
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [unitId, setUnitId] = useState("");
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [offerDate, setOfferDate] = useState(todayIsoDate());
  const [validUntil, setValidUntil] = useState(addDaysIso(todayIsoDate(), 14));
  const [agentEmail, setAgentEmail] = useState("");
  const [preview, setPreview] = useState<OfferRecord | null>(null);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const project = projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const projectUnits = units.filter((unit) => unit.project_id === project?.id && unit.status === "available");
  const projectPlans = plans.filter((plan) => plan.project_id === project?.id);
  const selectedUnit = projectUnits.find((unit) => unit.id === unitId) ?? projectUnits[0] ?? null;
  const previewSnapshot = preview ? preview.snapshot as unknown as OfferSnapshotInput : null;
  const previewPaths = previewSnapshot ? collectAssetPaths(previewSnapshot) : [];

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setAgentEmail(data.user?.email ?? "");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!projectUnits.some((unit) => unit.id === unitId)) setUnitId(projectUnits[0]?.id ?? "");
    setPlanIds([]);
  }, [project?.id]);

  useEffect(() => {
    let active = true;
    setAssetUrls({});
    void Promise.all(previewPaths.map(async (path) => [path, await signedAssetUrl(path)] as const)).then((items) => {
      if (!active) return;
      setAssetUrls(Object.fromEntries(items.flatMap(([path, url]) => url ? [[path, url]] : [])));
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Some offer images could not be loaded.");
    });
    return () => {
      active = false;
    };
  }, [preview?.id]);

  function togglePlan(id: string) {
    setPlanIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function createOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !selectedUnit) {
      setError("Choose a project and an available unit first.");
      return;
    }
    if (!planIds.length) {
      setError("Choose at least one payment plan.");
      return;
    }
    if (!project.disclaimer.trim()) {
      setError("Add the project’s legal disclaimer before creating an offer.");
      return;
    }
    if (!offerDate || validUntil < offerDate) {
      setError("The offer expiry date must be on or after the offer date.");
      return;
    }
    const unitErrors = validateUnitForOffer(toOfferUnit(selectedUnit), offerDate);
    if (unitErrors.length) {
      setError(unitErrors.join(" "));
      return;
    }
    const building = buildings.find((item) => item.id === selectedUnit.building_id);
    if (!building) {
      setError("This unit’s building record is missing.");
      return;
    }
    const chosenPlans = projectPlans.filter((plan) => planIds.includes(plan.id));
    const schedules: OfferSnapshotInput["plans"] = [];
    for (const record of chosenPlans) {
      if (record.applies_to_unit_ids.length && !record.applies_to_unit_ids.includes(selectedUnit.id)) {
        setError(`${record.name} does not apply to ${selectedUnit.code}.`);
        return;
      }
      if (record.validity_start && offerDate < record.validity_start) {
        setError(`${record.name} is not valid yet.`);
        return;
      }
      if (record.validity_end && offerDate > record.validity_end) {
        setError(`${record.name} has expired.`);
        return;
      }
      const plan = fromPlanRecord(record);
      const planErrors = validatePaymentPlan(plan);
      if (planErrors.length) {
        setError(`${record.name}: ${planErrors.join(" ")}`);
        return;
      }
      try {
        schedules.push({ plan, calculation: buildPaymentSchedule(toOfferUnit(selectedUnit), plan) });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The payment plan could not be calculated.");
        return;
      }
    }

    const form = new FormData(event.currentTarget);
    const clientName = String(form.get("client_name") ?? "").trim();
    if (!clientName) {
      setError("Enter the client’s name.");
      return;
    }
    const { data: authData, error: userError } = await supabase.auth.getUser();
    if (userError || !authData.user) {
      setError("Your sign-in has expired. Sign in again before creating an offer.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const buildingType = buildingTypeFor(building, buildingTypes);
      const snapshot = createOfferSnapshot({
        project,
        unit: toOfferUnit(selectedUnit),
        building,
        buildingType,
        includedBrochurePages: pages.filter((page) => page.project_id === project.id && page.include_in_offer),
        plans: schedules,
      });
      const { data: created, error: insertError } = await supabase.from("offers").insert({
        project_id: project.id,
        unit_id: selectedUnit.id,
        created_by: authData.user.id,
        client_name: clientName,
        client_email: String(form.get("client_email") ?? "").trim(),
        client_phone: String(form.get("client_phone") ?? "").trim(),
        agent_name: String(form.get("agent_name") ?? "").trim(),
        agent_contact: String(form.get("agent_contact") ?? "").trim(),
        offer_date: offerDate,
        valid_until: validUntil,
        note: String(form.get("note") ?? "").trim(),
        snapshot: JSON.parse(JSON.stringify(snapshot)) as Json,
      }).select("*").single();
      if (insertError) throw insertError;
      setPreview(created);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The offer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (!projects.length) {
    return <div className="border-y border-border py-16 text-center"><FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><h1 className="mt-4 font-display text-4xl">Create an offer</h1><p className="mt-2 text-sm text-muted-foreground">Add a development before preparing a client offer.</p></div>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-medium text-primary">Client proposals</p><h1 className="mt-2 font-display text-4xl sm:text-5xl">Offers</h1><p className="mt-3 text-sm text-muted-foreground">Select a unit and payment plans; the saved offer keeps its original pricing snapshot.</p></div>
        {preview ? <Button className="no-print" onClick={() => window.print()} type="button"><Printer aria-hidden="true" /> Print offer</Button> : null}
      </div>
      {error ? <p className="border-l-2 border-destructive px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}

      {previewSnapshot && preview ? (
        <OfferDocument
          offer={preview}
          snapshot={previewSnapshot}
          assetUrls={assetUrls}
          onClose={() => setPreview(null)}
        />
      ) : (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
          <form className="space-y-6 border border-border bg-card p-5 sm:p-6" onSubmit={(event) => void createOffer(event)}>
            <div><h2 className="text-lg font-semibold">New client offer</h2><p className="mt-1 text-sm text-muted-foreground">Your offer uses current, approved project data.</p></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Project"><Select onValueChange={(value) => setProjectId(value)} value={project?.id ?? ""}><SelectTrigger aria-label="Project"><SelectValue /></SelectTrigger><SelectContent>{projects.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Available unit"><Select onValueChange={setUnitId} value={selectedUnit?.id ?? ""}><SelectTrigger aria-label="Available unit"><SelectValue placeholder="Choose unit" /></SelectTrigger><SelectContent>{projectUnits.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.code} · {unit.area} m²</SelectItem>)}</SelectContent></Select></Field>
            </div>
            {selectedUnit && project ? (
              <div className="grid grid-cols-2 gap-3 border-y border-border py-4 text-sm sm:grid-cols-4">
                <UnitDatum label="List price" value={formatCurrency(selectedUnit.list_price, project.currency)} />
                <UnitDatum label="Garage" value={formatCurrency(selectedUnit.garage_price, project.currency)} />
                <UnitDatum label="Area" value={`${selectedUnit.area} m²`} />
                <UnitDatum label="Price valid through" value={selectedUnit.price_valid_until ?? "No expiry"} />
              </div>
            ) : null}

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Payment plans</legend>
              {projectPlans.length ? projectPlans.map((plan) => {
                const applies = plan.applies_to_unit_ids.length === 0 || (selectedUnit !== null && plan.applies_to_unit_ids.includes(selectedUnit.id));
                return (
                  <label className={`flex items-start gap-3 border px-3 py-3 ${applies ? "border-border" : "border-border/50 opacity-50"}`} key={plan.id}>
                    <input checked={planIds.includes(plan.id)} disabled={!applies} onChange={() => togglePlan(plan.id)} type="checkbox" />
                    <span className="min-w-0"><span className="block text-sm font-medium">{plan.name}</span><span className="mt-1 block text-xs text-muted-foreground">{plan.discount_percent}% discount · starts {formatDate(plan.start_date)}</span></span>
                  </label>
                );
              }) : <p className="border-y border-border py-3 text-sm text-muted-foreground">Add a valid payment plan first.</p>}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Client name"><Input autoComplete="name" name="client_name" placeholder="Client’s full name" required /></Field>
              <Field label="Client email"><Input autoComplete="email" name="client_email" placeholder="client@email.com" type="email" /></Field>
              <Field label="Client phone"><Input autoComplete="tel" name="client_phone" placeholder="+1 555 0100" type="tel" /></Field>
              <Field label="Agent name"><Input autoComplete="name" name="agent_name" placeholder="Your name" /></Field>
              <Field label="Agent contact"><Input defaultValue={agentEmail} name="agent_contact" placeholder="Email or phone" /></Field>
              <Field label="Offer date"><Input onChange={(event) => setOfferDate(event.target.value)} name="offer_date" required type="date" value={offerDate} /></Field>
              <Field label="Valid through"><Input onChange={(event) => setValidUntil(event.target.value)} name="valid_until" required type="date" value={validUntil} /></Field>
              <Field className="sm:col-span-2" label="Optional note"><Textarea className="min-h-20" name="note" placeholder="A note for this client" /></Field>
            </div>
            {project && !project.disclaimer.trim() ? <p className="text-sm text-destructive">Add a legal disclaimer to this project before creating an offer.</p> : null}
            <div className="flex justify-end"><Button disabled={busy || !projectUnits.length || !projectPlans.length} type="submit"><Plus aria-hidden="true" /> {busy ? "Preparing…" : "Create & preview offer"}</Button></div>
          </form>

          <section>
            <h2 className="mb-4 text-lg font-semibold">Recent offers</h2>
            {offers.length ? (
              <div className="divide-y divide-border border-y border-border">
                {offers.map((offer) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-4" key={offer.id}>
                    <div><p className="font-medium">{offer.client_name}</p><p className="mt-1 text-sm text-muted-foreground">{offer.unit_id ? "Saved unit snapshot" : "Saved offer"} · {formatDate(offer.created_at)}</p></div>
                    <Button onClick={() => setPreview(offer)} size="sm" type="button" variant="outline">Open</Button>
                  </div>
                ))}
              </div>
            ) : <div className="border-y border-border py-12 text-center"><FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-medium">No offers yet</p><p className="mt-1 text-sm text-muted-foreground">Completed offers will be saved here.</p></div>}
          </section>
        </div>
      )}
    </div>
  );
}

function OfferDocument({ offer, snapshot, assetUrls, onClose }: {
  offer: OfferRecord;
  snapshot: OfferSnapshotInput;
  assetUrls: Record<string, string>;
  onClose: () => void;
}) {
  const projectName = readText(snapshot.project, "name") || "Property offer";
  const currency = readText(snapshot.project, "currency") || "USD";
  const masterPath = readText(snapshot.project, "master_plan_path");
  const floorPath = readText(snapshot.buildingType, "floor_plan_path");
  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
        <div><p className="font-medium">Offer for {offer.client_name}</p><p className="text-sm text-muted-foreground">Saved {formatDate(offer.created_at)} · valid through {formatDate(offer.valid_until)}</p></div>
        <Button onClick={onClose} type="button" variant="outline">Back to offers</Button>
      </div>

      <section className="print-sheet print-page-break border border-border bg-card p-7 sm:p-10">
        <p className="text-xs font-semibold uppercase text-primary">Unit Offer · Client proposal</p>
        <h2 className="mt-8 font-display text-4xl sm:text-5xl">{projectName}</h2>
        <p className="mt-3 text-lg text-muted-foreground">Prepared for {offer.client_name}</p>
        <div className="mt-10 grid gap-6 border-y border-border py-5 sm:grid-cols-2">
          <UnitDatum label="Unit" value={snapshot.unit.code} />
          <UnitDatum label="Building" value={snapshot.building.code} />
          <UnitDatum label="Offer date" value={formatDate(offer.offer_date)} />
          <UnitDatum label="Valid through" value={formatDate(offer.valid_until)} />
        </div>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-sm text-muted-foreground">List price</p><p className="mt-1 font-display text-4xl">{formatCurrency(snapshot.unit.listPrice, currency)}</p></div>
          <div className="text-right text-sm text-muted-foreground"><p>{snapshot.unit.bedrooms} bedrooms · {snapshot.unit.area} m²</p><p className="mt-1">{snapshot.unit.finishing || "Finishing to be confirmed"}</p></div>
        </div>
        {offer.note ? <p className="mt-8 border-l-2 border-primary pl-4 text-sm leading-6">{offer.note}</p> : null}
      </section>

      {snapshot.includedBrochurePages.map((page, index) => {
        const path = readText(page, "image_path");
        const source = assetUrls[path];
        return (
          <section className="print-sheet print-page-break grid min-h-[60vh] place-items-center border border-border bg-card p-5" key={`${path}-${index}`}>
            {source ? <img alt={`${projectName} brochure page ${index + 1}`} className="max-h-[78vh] w-full object-contain" src={source} /> : <p className="text-sm text-muted-foreground">Brochure page {index + 1}</p>}
          </section>
        );
      })}

      <section className="print-sheet print-page-break border border-border bg-card p-7 sm:p-10">
        <h2 className="font-display text-3xl">Location & unit</h2>
        <p className="mt-2 text-sm text-muted-foreground">Building {snapshot.building.code} · Unit {snapshot.unit.code}</p>
        <div className="relative mt-6 overflow-hidden border border-border bg-muted">
          {masterPath && assetUrls[masterPath] ? <img alt={`${projectName} site plan`} className="block h-auto w-full" src={assetUrls[masterPath]} /> : <div className="grid aspect-[4/3] place-items-center text-sm text-muted-foreground">Master plan unavailable</div>}
          {snapshot.building.master_plan_x !== null && snapshot.building.master_plan_y !== null && masterPath && assetUrls[masterPath] ? (
            <span className="absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-background bg-primary text-xs font-bold text-primary-foreground" style={{ left: `${snapshot.building.master_plan_x}%`, top: `${snapshot.building.master_plan_y}%` }}>{snapshot.building.code}</span>
          ) : null}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-4 text-sm sm:grid-cols-4">
          <UnitDatum label="Floor" value={snapshot.unit.floor || "—"} />
          <UnitDatum label="Area" value={`${snapshot.unit.area} m²`} />
          <UnitDatum label="Bedrooms" value={String(snapshot.unit.bedrooms)} />
          <UnitDatum label="Delivery" value={snapshot.unit.deliveryPeriod || "To be confirmed"} />
        </div>
      </section>

      <section className="print-sheet print-page-break border border-border bg-card p-7 sm:p-10">
        <h2 className="font-display text-3xl">Floor plan</h2>
        <p className="mt-2 text-sm text-muted-foreground">{readText(snapshot.buildingType, "name") || "Unit type"}</p>
        <div className="mt-6 grid min-h-[40vh] place-items-center border border-border bg-muted p-4">
          {floorPath && assetUrls[floorPath] ? <img alt={`${snapshot.unit.code} floor plan`} className="max-h-[60vh] w-full object-contain" src={assetUrls[floorPath]} /> : <p className="text-sm text-muted-foreground">Floor plan not uploaded.</p>}
        </div>
      </section>

      <section className="print-sheet print-page-break border border-border bg-card p-7 sm:p-10">
        <h2 className="font-display text-3xl">Payment schedule</h2>
        {snapshot.plans.map(({ plan, calculation }) => (
          <div className="mt-7" key={plan.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-lg font-semibold">{plan.name}</h3><p className="text-sm text-muted-foreground">Unit price after discount: {formatCurrency(calculation.planPrice, currency)}</p></div>
            <div className="mt-3 overflow-x-auto border-y border-border">
              <table className="w-full min-w-[600px] text-left text-sm"><thead className="border-b border-border bg-muted text-xs uppercase text-muted-foreground"><tr><th className="px-2 py-2">Payment</th><th className="px-2 py-2">Due date</th><th className="px-2 py-2">Unit payment</th><th className="px-2 py-2">Garage</th><th className="px-2 py-2">Total</th></tr></thead><tbody className="divide-y divide-border">{calculation.installments.map((item) => <tr key={`${plan.name}-${item.number}`}><td className="px-2 py-2">{item.label}{item.deliveryMilestone ? " · delivery" : ""}</td><td className="px-2 py-2">{formatDate(item.date)}</td><td className="px-2 py-2">{formatCurrency(item.amount, currency)}</td><td className="px-2 py-2">{formatCurrency(item.garageAmount, currency)}</td><td className="px-2 py-2 font-medium">{formatCurrency(item.totalAmount, currency)}</td></tr>)}</tbody></table>
            </div>
            <p className="mt-3 text-sm">Maintenance: {formatCurrency(calculation.maintenanceAmount, currency)} <span className="text-muted-foreground">(separate lump sum)</span></p>
          </div>
        ))}
      </section>

      <section className="print-sheet border border-border bg-card p-7 sm:p-10">
        <h2 className="font-display text-3xl">Important information</h2>
        <p className="mt-5 whitespace-pre-wrap text-sm leading-7">{readText(snapshot.project, "disclaimer")}</p>
        <div className="mt-8 grid gap-5 border-t border-border pt-5 sm:grid-cols-2">
          <div><p className="text-xs uppercase text-muted-foreground">Developer</p><p className="mt-2 font-medium">{readText(snapshot.project, "developer_name") || projectName}</p><p className="mt-1 text-sm">{readText(snapshot.project, "developer_email")}</p><p className="text-sm">{readText(snapshot.project, "developer_phone")}</p></div>
          <div><p className="text-xs uppercase text-muted-foreground">Your agent</p><p className="mt-2 font-medium">{offer.agent_name || "Sales representative"}</p><p className="mt-1 text-sm">{offer.agent_contact}</p></div>
        </div>
      </section>
    </div>
  );
}

function fromPlanRecord(record: PlanRecord): PaymentPlan {
  const rows = Array.isArray(record.schedule_rows) ? record.schedule_rows as unknown as PaymentScheduleRow[] : [];
  return {
    name: record.name,
    discountPercent: Number(record.discount_percent),
    startDate: record.start_date,
    monthsBetweenInstallments: record.months_between_installments,
    scheduleRows: rows,
    garageInstallments: record.garage_installments,
    validityStart: record.validity_start,
    validityEnd: record.validity_end,
  };
}

function toOfferUnit(unit: Unit): OfferUnit {
  return {
    id: unit.id,
    code: unit.code,
    floor: unit.floor,
    unitNumber: unit.unit_number,
    area: unit.area,
    bedrooms: unit.bedrooms,
    finishing: unit.finishing,
    deliveryPeriod: unit.delivery_period,
    status: unit.status,
    listPrice: unit.list_price,
    garagePrice: unit.garage_price,
    priceValidUntil: unit.price_valid_until,
    maintenancePercent: unit.maintenance_percent,
    maintenanceBase: unit.maintenance_base as OfferUnit["maintenanceBase"],
  };
}

function buildingTypeFor(building: Building, types: BuildingType[]): BuildingType | null {
  return types.find((item) => item.id === building.building_type_id) ?? null;
}

function readText(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

function collectAssetPaths(snapshot: OfferSnapshotInput): string[] {
  const paths = [
    readText(snapshot.project, "master_plan_path"),
    readText(snapshot.buildingType, "floor_plan_path"),
    ...snapshot.includedBrochurePages.map((page) => readText(page, "image_path")),
  ];
  return [...new Set(paths.filter(Boolean))];
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  const id = `offer-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return <div className={`space-y-2 ${className}`}><Label htmlFor={id}>{label}</Label>{React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}</div>;
}

function UnitDatum({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-medium tabular-nums">{value}</p></div>;
}