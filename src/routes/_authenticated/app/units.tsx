import * as React from "react";
import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { FileSpreadsheet, Plus, Search, Upload, Warehouse } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentRole } from "@/hooks/use-current-role";
import { parseCsv } from "@/lib/csv";
import { formatCurrency, type Building, type Project, type Unit } from "@/lib/app-data";
import { supabase } from "@/integrations/supabase/client";

const importFields = [
  { key: "code", label: "Unit code", required: true },
  { key: "building", label: "Building", required: true },
  { key: "floor", label: "Floor", required: false },
  { key: "unit_number", label: "Unit number", required: false },
  { key: "area", label: "Area", required: true },
  { key: "bedrooms", label: "Bedrooms", required: false },
  { key: "finishing", label: "Finishing", required: false },
  { key: "delivery_period", label: "Delivery period", required: false },
  { key: "status", label: "Availability", required: false },
  { key: "list_price", label: "List price", required: true },
  { key: "garage_price", label: "Garage price", required: false },
  { key: "price_valid_until", label: "Price valid until", required: false },
  { key: "maintenance_percent", label: "Maintenance %", required: false },
] as const;

type ImportField = (typeof importFields)[number]["key"];
type ImportMapping = Record<ImportField, string>;
type PreparedUnit = {
  project_id: string;
  building_id: string;
  code: string;
  floor: string;
  unit_number: string;
  area: number;
  bedrooms: number;
  finishing: string;
  delivery_period: string;
  status: string;
  list_price: number;
  garage_price: number;
  price_valid_until: string | null;
  maintenance_percent: number;
  maintenance_base: "list_plus_garage";
};

export const Route = createFileRoute("/_authenticated/app/units")({
  head: () => ({
    meta: [
      { title: "Units · Unit Offer" },
      { name: "description", content: "Review availability, specifications, and current unit pricing." },
      { property: "og:title", content: "Unit inventory · Unit Offer" },
      { property: "og:description", content: "Review availability, specifications, and current unit pricing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const [projectsResult, unitsResult, buildingsResult] = await Promise.all([
      supabase.from("projects").select("id, name, currency").order("name"),
      supabase.from("units").select("*").order("code"),
      supabase.from("buildings").select("*").order("code"),
    ]);
    if (projectsResult.error) throw projectsResult.error;
    if (unitsResult.error) throw unitsResult.error;
    if (buildingsResult.error) throw buildingsResult.error;
    return { projects: projectsResult.data, units: unitsResult.data, buildings: buildingsResult.data };
  },
  component: UnitsPage,
});

function UnitsPage() {
  const { projects, units, buildings } = Route.useLoaderData();
  const router = useRouter();
  const role = useCurrentRole();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvName, setCsvName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ImportMapping>(() => emptyMapping());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const project = projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const projectUnits = units.filter((unit) => unit.project_id === project?.id);
  const projectBuildings = buildings.filter((building) => building.project_id === project?.id);
  const importCheck = useMemo(
    () => validateRows(rows, headers, mapping, project?.id ?? "", projectBuildings, projectUnits),
    [rows, headers, mapping, project?.id, projectBuildings, projectUnits],
  );
  const visibleUnits = projectUnits.filter((unit) => {
    const query = search.trim().toLowerCase();
    return (!query || unit.code.toLowerCase().includes(query) || unit.floor.toLowerCase().includes(query))
      && (statusFilter === "all" || unit.status === statusFilter);
  });

  function handleCsv(file: File | undefined) {
    if (!file) return;
    setError("");
    void file.text().then((text) => {
      const parsed = parseCsv(text);
      if (!parsed.headers.length || !parsed.rows.length) {
        setError("That file does not contain a header row and unit data.");
        return;
      }
      setCsvName(file.name);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(suggestMapping(parsed.headers));
      setCsvOpen(true);
    }).catch(() => setError("The CSV file could not be read."));
  }

  async function createUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const { error: insertError } = await supabase.from("units").insert({
      project_id: project.id,
      building_id: String(form.get("building_id") ?? ""),
      code: String(form.get("code") ?? "").trim(),
      floor: String(form.get("floor") ?? "").trim(),
      unit_number: String(form.get("unit_number") ?? "").trim(),
      area: Number(form.get("area")),
      bedrooms: Number(form.get("bedrooms") ?? 0),
      finishing: String(form.get("finishing") ?? "").trim(),
      delivery_period: String(form.get("delivery_period") ?? "").trim(),
      status: String(form.get("status") ?? "available"),
      list_price: Number(form.get("list_price")),
      garage_price: Number(form.get("garage_price") ?? 0),
      price_valid_until: String(form.get("price_valid_until") ?? "") || null,
      maintenance_percent: Number(form.get("maintenance_percent") ?? 0),
      maintenance_base: "list_plus_garage",
    });
    setBusy(false);
    if (insertError) setError(insertError.message);
    else {
      setFormOpen(false);
      await router.invalidate();
    }
  }

  async function importUnits() {
    if (!project || !importCheck.ready.length) return;
    setError("");
    setBusy(true);
    const { error: insertError } = await supabase.from("units").insert(importCheck.ready);
    setBusy(false);
    if (insertError) setError(insertError.message);
    else {
      setCsvOpen(false);
      setCsvName("");
      setHeaders([]);
      setRows([]);
      await router.invalidate();
    }
  }

  async function changeUnitStatus(unit: Unit, status: string) {
    const { error: updateError } = await supabase.from("units").update({ status }).eq("id", unit.id);
    if (updateError) setError(updateError.message);
    else await router.invalidate();
  }

  if (!projects.length) {
    return <div className="border-y border-border py-16 text-center"><Warehouse aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><h1 className="mt-4 font-display text-4xl">Units</h1><p className="mt-2 text-sm text-muted-foreground">Add a project before entering units.</p></div>;
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-medium text-primary">Inventory</p><h1 className="mt-2 font-display text-4xl sm:text-5xl">Units</h1><p className="mt-3 text-sm text-muted-foreground">Availability and prices used to prepare new offers.</p></div>
        <div className="flex flex-wrap gap-2">
          {role === "admin" ? (
            <>
              <Button onClick={() => setCsvOpen(!csvOpen)} type="button" variant="outline"><FileSpreadsheet aria-hidden="true" /> Import CSV</Button>
              <Button onClick={() => setFormOpen(!formOpen)} type="button"><Plus aria-hidden="true" /> Add unit</Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <p className="border-l-2 border-destructive px-3 py-2 text-sm text-destructive" role="alert">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Select onValueChange={setProjectId} value={project?.id ?? ""}>
          <SelectTrigger aria-label="Choose project" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
          <SelectContent>{projects.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search units" className="pl-9" onChange={(event) => setSearch(event.target.value)} placeholder="Search unit or floor" value={search} />
        </div>
        <Select onValueChange={setStatusFilter} value={statusFilter}>
          <SelectTrigger aria-label="Filter by availability" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All availability</SelectItem>
            <SelectItem value="available">Available</SelectItem>
            <SelectItem value="reserved">Reserved</SelectItem>
            <SelectItem value="sold">Sold</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {formOpen && role === "admin" ? (
        <form className="grid gap-3 border border-border bg-card p-5 sm:grid-cols-3 xl:grid-cols-4" onSubmit={(event) => void createUnit(event)}>
          <div className="sm:col-span-3 xl:col-span-4"><h2 className="font-semibold">Add unit</h2><p className="mt-1 text-sm text-muted-foreground">Enter the fields agents use to prepare a client offer.</p></div>
          <Field label="Unit code"><Input name="code" placeholder="A-07-03" required /></Field>
          <Field label="Building"><Select name="building_id"><SelectTrigger aria-label="Building"><SelectValue placeholder="Choose building" /></SelectTrigger><SelectContent>{projectBuildings.map((building) => <SelectItem key={building.id} value={building.id}>{building.code}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Floor"><Input name="floor" placeholder="7" /></Field>
          <Field label="Unit number"><Input name="unit_number" placeholder="03" /></Field>
          <Field label="Area (m²)"><Input min="0" name="area" required step="0.01" type="number" /></Field>
          <Field label="Bedrooms"><Input min="0" name="bedrooms" type="number" /></Field>
          <Field label="Finishing"><Input name="finishing" placeholder="Turnkey" /></Field>
          <Field label="Delivery period"><Input name="delivery_period" placeholder="Q4 2027" /></Field>
          <Field label="Availability"><Select defaultValue="available" name="status"><SelectTrigger aria-label="Availability"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="available">Available</SelectItem><SelectItem value="reserved">Reserved</SelectItem><SelectItem value="sold">Sold</SelectItem></SelectContent></Select></Field>
          <Field label="List price"><Input min="0" name="list_price" required step="0.01" type="number" /></Field>
          <Field label="Garage price"><Input defaultValue="0" min="0" name="garage_price" step="0.01" type="number" /></Field>
          <Field label="Price valid through"><Input name="price_valid_until" type="date" /></Field>
          <Field label="Maintenance (%)"><Input defaultValue="0" min="0" name="maintenance_percent" step="0.001" type="number" /></Field>
          <div className="flex justify-end gap-2 sm:col-span-3 xl:col-span-4"><Button onClick={() => setFormOpen(false)} type="button" variant="outline">Cancel</Button><Button disabled={busy || !projectBuildings.length} type="submit">{busy ? "Saving…" : "Save unit"}</Button></div>
          {!projectBuildings.length ? <p className="text-sm text-destructive sm:col-span-3 xl:col-span-4">Add a building in project setup first.</p> : null}
        </form>
      ) : null}

      {csvOpen && role === "admin" ? (
        <section className="space-y-5 border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-semibold">Import availability</h2><p className="mt-1 text-sm text-muted-foreground">Choose a CSV file, map its columns, then review the rows before saving.</p></div>
            <label className="cursor-pointer">
              <input accept=".csv,text/csv" className="sr-only" onChange={(event) => handleCsv(event.target.files?.[0])} type="file" />
              <span className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted"><Upload aria-hidden="true" className="size-4" /> Choose CSV</span>
            </label>
          </div>
          {csvName ? <p className="text-sm font-medium">{csvName} · {rows.length} rows</p> : null}
          {headers.length ? (
            <>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
                {importFields.map((field) => (
                  <div className="space-y-1.5" key={field.key}>
                    <Label>{field.label}{field.required ? " *" : ""}</Label>
                    <Select onValueChange={(value) => setMapping((current) => ({ ...current, [field.key]: value === "__none" ? "" : value }))} value={mapping[field.key] || "__none"}>
                      <SelectTrigger aria-label={`Map ${field.label}`} className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="__none">Not mapped</SelectItem>{headers.map((header) => <SelectItem key={header} value={header}>{header}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-4 border-y border-border py-3 text-sm">
                <span><strong>{importCheck.ready.length}</strong> ready</span>
                <span className={importCheck.issues.length ? "text-destructive" : "text-muted-foreground"}><strong>{importCheck.issues.length}</strong> need attention</span>
              </div>
              {importCheck.issues.length ? (
                <ul className="max-h-32 space-y-1 overflow-y-auto text-sm text-destructive">
                  {importCheck.issues.slice(0, 12).map((issue) => <li key={issue}>Row {issue.split(":")[0]}: {issue.slice(issue.indexOf(":") + 2)}</li>)}
                  {importCheck.issues.length > 12 ? <li>And {importCheck.issues.length - 12} more rows need attention.</li> : null}
                </ul>
              ) : null}
              <div className="flex justify-end gap-2"><Button onClick={() => setCsvOpen(false)} type="button" variant="outline">Cancel</Button><Button disabled={busy || !importCheck.ready.length} onClick={() => void importUnits()} type="button">{busy ? "Importing…" : `Import ${importCheck.ready.length} units`}</Button></div>
            </>
          ) : null}
        </section>
      ) : null}

      {project ? (
        <div className="overflow-x-auto border-y border-border">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="border-b border-border bg-muted text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-3 font-medium">Unit</th><th className="px-3 py-3 font-medium">Building</th><th className="px-3 py-3 font-medium">Specs</th><th className="px-3 py-3 font-medium">List price</th><th className="px-3 py-3 font-medium">Valid through</th><th className="px-3 py-3 font-medium">Availability</th></tr></thead>
            <tbody className="divide-y divide-border">
              {visibleUnits.map((unit) => {
                const building = projectBuildings.find((item) => item.id === unit.building_id);
                return (
                  <tr className="bg-card" key={unit.id}>
                    <td className="px-3 py-3.5 font-semibold">{unit.code}<span className="mt-1 block text-xs font-normal text-muted-foreground">Floor {unit.floor || "—"} · {unit.unit_number || "—"}</span></td>
                    <td className="px-3 py-3.5">{building?.code ?? "—"}</td>
                    <td className="px-3 py-3.5">{unit.area} m² · {unit.bedrooms} bd</td>
                    <td className="px-3 py-3.5 font-medium tabular-nums">{formatCurrency(unit.list_price, project.currency)}</td>
                    <td className="px-3 py-3.5 text-muted-foreground">{unit.price_valid_until ?? "No expiry set"}</td>
                    <td className="px-3 py-3.5">
                      {role === "admin" ? (
                        <Select onValueChange={(value) => void changeUnitStatus(unit, value)} value={unit.status}>
                          <SelectTrigger aria-label={`Availability for ${unit.code}`} className={`h-8 w-32 border-0 text-xs capitalize ${statusColor(unit.status)}`}><SelectValue /></SelectTrigger>
                          <SelectContent><SelectItem value="available">Available</SelectItem><SelectItem value="reserved">Reserved</SelectItem><SelectItem value="sold">Sold</SelectItem></SelectContent>
                        </Select>
                      ) : <span className={`inline-flex rounded-full px-2.5 py-1 text-xs capitalize ${statusColor(unit.status)}`}>{unit.status}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visibleUnits.length ? <p className="py-10 text-center text-sm text-muted-foreground">No units match this search.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function emptyMapping(): ImportMapping {
  return Object.fromEntries(importFields.map((field) => [field.key, ""])) as ImportMapping;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function suggestMapping(headers: string[]): ImportMapping {
  const aliases: Record<ImportField, string[]> = {
    code: ["code", "unitcode", "unit", "unitid"],
    building: ["building", "buildingcode", "block"],
    floor: ["floor", "level"],
    unit_number: ["unitnumber", "number", "door"],
    area: ["area", "sqm", "m2", "size"],
    bedrooms: ["bedrooms", "bedroom", "beds"],
    finishing: ["finishing", "finish"],
    delivery_period: ["deliveryperiod", "delivery", "handover"],
    status: ["status", "availability"],
    list_price: ["listprice", "price", "unitprice"],
    garage_price: ["garageprice", "parkingprice"],
    price_valid_until: ["pricevaliduntil", "validuntil", "pricevalidity"],
    maintenance_percent: ["maintenancepercent", "maintenance", "hoa"],
  };
  const mapping = emptyMapping();
  for (const field of importFields) {
    const candidate = headers.find((header) => aliases[field.key].includes(normalizeHeader(header)));
    if (candidate) mapping[field.key] = candidate;
  }
  return mapping;
}

function validateRows(
  rows: string[][],
  headers: string[],
  mapping: ImportMapping,
  projectId: string,
  buildings: Building[],
  existingUnits: Unit[],
): { ready: PreparedUnit[]; issues: string[] } {
  const ready: PreparedUnit[] = [];
  const issues: string[] = [];
  const buildingLookup = new Map(buildings.map((building) => [building.code.toLowerCase(), building.id]));
  const seenCodes = new Set(existingUnits.map((unit) => unit.code.toLowerCase()));
  const read = (row: string[], field: ImportField) => {
    const header = mapping[field];
    const index = headers.indexOf(header);
    return index < 0 ? "" : row[index] ?? "";
  };

  rows.forEach((row, index) => {
    const line = index + 2;
    const code = read(row, "code").trim();
    const buildingCode = read(row, "building").trim();
    const area = Number(read(row, "area").replace(/,/g, ""));
    const price = Number(read(row, "list_price").replace(/[,$\s]/g, ""));
    const rowIssues: string[] = [];
    if (!code) rowIssues.push("unit code is missing");
    if (!buildingCode) rowIssues.push("building is missing");
    if (!Number.isFinite(area) || area <= 0) rowIssues.push("area is missing or invalid");
    if (!Number.isFinite(price) || price <= 0) rowIssues.push("list price is missing or invalid");
    const buildingId = buildingLookup.get(buildingCode.toLowerCase());
    if (buildingCode && !buildingId) rowIssues.push(`unknown building “${buildingCode}”`);
    if (code && seenCodes.has(code.toLowerCase())) rowIssues.push(`duplicate unit code “${code}”`);
    const statusText = read(row, "status").trim().toLowerCase();
    const statusAliases: Record<string, string> = { available: "available", open: "available", reserved: "reserved", sold: "sold" };
    const status = statusText ? statusAliases[statusText] : "available";
    if (!status) rowIssues.push(`unknown availability “${statusText}”`);

    if (rowIssues.length || !buildingId) {
      issues.push(`${line}: ${rowIssues.join(", ")}`);
      return;
    }
    seenCodes.add(code.toLowerCase());
    ready.push({
      project_id: projectId,
      building_id: buildingId,
      code,
      floor: read(row, "floor").trim(),
      unit_number: read(row, "unit_number").trim(),
      area,
      bedrooms: Math.max(0, Number(read(row, "bedrooms").trim()) || 0),
      finishing: read(row, "finishing").trim(),
      delivery_period: read(row, "delivery_period").trim(),
      status: status ?? "available",
      list_price: price,
      garage_price: Math.max(0, Number(read(row, "garage_price").replace(/[,$\s]/g, "")) || 0),
      price_valid_until: read(row, "price_valid_until").trim() || null,
      maintenance_percent: Math.max(0, Number(read(row, "maintenance_percent").replace(/[%\s]/g, "")) || 0),
      maintenance_base: "list_plus_garage",
    });
  });
  return { ready, issues };
}

function statusColor(status: string): string {
  if (status === "available") return "bg-status-available text-foreground";
  if (status === "reserved") return "bg-status-reserved text-foreground";
  return "bg-status-sold text-foreground";
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const id = `unit-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}</div>;
}