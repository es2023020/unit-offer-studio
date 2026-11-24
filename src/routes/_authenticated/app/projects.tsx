import * as React from "react";
import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Building2, FileImage, FilePlus2, MapPin, Plus, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentRole } from "@/hooks/use-current-role";
import {
  formatDate,
  signedAssetUrl,
  uploadProjectAsset,
  type Building,
  type BuildingType,
  type BrochurePage,
  type Project,
} from "@/lib/app-data";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/app/projects")({
  head: () => ({
    meta: [
      { title: "Projects · Unit Offer" },
      { name: "description", content: "Set up developments, offer brochures, building plans, and legal details." },
      { property: "og:title", content: "Projects · Unit Offer" },
      { property: "og:description", content: "Set up developments, offer brochures, building plans, and legal details." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const [projectsResult, buildingsResult, typesResult, pagesResult] = await Promise.all([
      supabase.from("projects").select("*").order("created_at", { ascending: false }),
      supabase.from("buildings").select("*").order("code"),
      supabase.from("building_types").select("*").order("name"),
      supabase.from("brochure_pages").select("*").order("page_number"),
    ]);
    if (projectsResult.error) throw projectsResult.error;
    if (buildingsResult.error) throw buildingsResult.error;
    if (typesResult.error) throw typesResult.error;
    if (pagesResult.error) throw pagesResult.error;
    return {
      projects: projectsResult.data,
      buildings: buildingsResult.data,
      buildingTypes: typesResult.data,
      brochurePages: pagesResult.data,
    };
  },
  component: ProjectsPage,
});

function ProjectsPage() {
  const { projects, buildings, buildingTypes, brochurePages } = Route.useLoaderData();
  const router = useRouter();
  const role = useCurrentRole();
  const [selectedId, setSelectedId] = useState("");
  const [masterPlanUrl, setMasterPlanUrl] = useState<string | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState("");
  const [newBuilding, setNewBuilding] = useState("");
  const [newType, setNewType] = useState("");
  const [typeArea, setTypeArea] = useState("84");
  const [typeBedrooms, setTypeBedrooms] = useState("2");
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeProject = projects.find((project) => project.id === selectedId) ?? projects[0] ?? null;
  const projectBuildings = buildings.filter((building) => building.project_id === activeProject?.id);
  const projectTypes = buildingTypes.filter((type) => type.project_id === activeProject?.id);
  const projectPages = brochurePages.filter((page) => page.project_id === activeProject?.id);
  const selectedBuilding = projectBuildings.find((building) => building.id === selectedBuildingId) ?? null;

  useEffect(() => {
    let active = true;
    setMasterPlanUrl(null);
    if (activeProject?.master_plan_path) {
      void signedAssetUrl(activeProject.master_plan_path).then((url) => {
        if (active) setMasterPlanUrl(url);
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not open the master plan.");
      });
    }
    return () => {
      active = false;
    };
  }, [activeProject?.master_plan_path]);

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      setError("Sign in again to create a project.");
      setBusy(false);
      return;
    }
    const { error: insertError } = await supabase.from("projects").insert({
      name: String(form.get("name") ?? "").trim(),
      developer_name: String(form.get("developer_name") ?? "").trim(),
      location: String(form.get("location") ?? "").trim(),
      currency: String(form.get("currency") ?? "USD").trim().toUpperCase(),
      developer_email: String(form.get("developer_email") ?? "").trim(),
      developer_phone: String(form.get("developer_phone") ?? "").trim(),
      disclaimer: String(form.get("disclaimer") ?? "").trim(),
      created_by: authData.user.id,
    });
    setBusy(false);
    if (insertError) {
      setError(insertError.message);
      return;
    }
    setNotice("Project created.");
    setFormOpen(false);
    await router.invalidate();
  }

  async function uploadMasterPlan(file: File | undefined) {
    if (!activeProject || !file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose a master-plan image.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = await uploadProjectAsset(activeProject.id, "master-plan", file);
      const { error: updateError } = await supabase.from("projects").update({ master_plan_path: path }).eq("id", activeProject.id);
      if (updateError) throw updateError;
      setNotice("Master plan uploaded. Add buildings, then click the plan to place each pin.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The master plan could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadBrochure(file: File | undefined) {
    if (!activeProject || !file) return;
    if (file.type !== "application/pdf") {
      setError("Choose a PDF brochure.");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError("Brochure PDFs must be 50 MB or smaller.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("Preparing brochure pages…");
    try {
      const [{ renderPdfPages }, originalPath] = await Promise.all([
        import("@/lib/pdf-pages"),
        uploadProjectAsset(activeProject.id, "brochure", file),
      ]);
      const images = await renderPdfPages(file);
      const rows: Array<{
        project_id: string;
        page_number: number;
        image_path: string;
        page_type: string;
        include_in_offer: boolean;
      }> = [];
      for (let index = 0; index < images.length; index += 1) {
        const image = images[index];
        if (!image) continue;
        const number = index + 1;
        const pageFile = new File([image], `page-${number}.png`, { type: "image/png" });
        rows.push({
          project_id: activeProject.id,
          page_number: number,
          image_path: await uploadProjectAsset(activeProject.id, "brochure-pages", pageFile),
          page_type: number === 1 ? "cover" : "overview",
          include_in_offer: true,
        });
      }
      const { error: pagesError } = await supabase.from("brochure_pages").upsert(rows, { onConflict: "project_id,page_number" });
      if (pagesError) throw pagesError;
      const { error: cleanupError } = await supabase.from("brochure_pages").delete().eq("project_id", activeProject.id).gt("page_number", rows.length);
      if (cleanupError) throw cleanupError;
      const { error: updateError } = await supabase.from("projects").update({ brochure_pdf_path: originalPath }).eq("id", activeProject.id);
      if (updateError) throw updateError;
      setNotice(`${rows.length} brochure ${rows.length === 1 ? "page is" : "pages are"} ready to tag.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The brochure could not be prepared.");
      setNotice("");
    } finally {
      setBusy(false);
    }
  }

  async function addBuilding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject) return;
    const code = newBuilding.trim();
    if (!code) return;
    const { error: insertError } = await supabase.from("buildings").insert({ project_id: activeProject.id, code });
    if (insertError) setError(insertError.message);
    else {
      setNewBuilding("");
      await router.invalidate();
    }
  }

  async function addBuildingType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject || !newType.trim()) return;
    const { error: insertError } = await supabase.from("building_types").insert({
      project_id: activeProject.id,
      name: newType.trim(),
      specifications: [{ floor: "Typical", area: Number(typeArea), bedrooms: Number(typeBedrooms) }],
    });
    if (insertError) setError(insertError.message);
    else {
      setNewType("");
      await router.invalidate();
    }
  }

  async function uploadFloorPlan(type: BuildingType, file: File | undefined) {
    if (!file) return;
    try {
      const path = await uploadProjectAsset(type.project_id, "floor-plans", file);
      const { error: updateError } = await supabase.from("building_types").update({ floor_plan_path: path }).eq("id", type.id);
      if (updateError) throw updateError;
      setNotice(`${type.name} floor plan updated.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The floor plan could not be uploaded.");
    }
  }

  async function placeBuildingPin(event: MouseEvent<HTMLDivElement>) {
    if (!activeProject || !selectedBuilding || !masterPlanUrl) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100));
    const { error: updateError } = await supabase.from("buildings").update({ master_plan_x: x, master_plan_y: y }).eq("id", selectedBuilding.id);
    if (updateError) setError(updateError.message);
    else {
      setNotice(`Building ${selectedBuilding.code} pin saved.`);
      await router.invalidate();
    }
  }

  async function tagBrochurePage(page: BrochurePage, pageType: string) {
    const { error: updateError } = await supabase.from("brochure_pages").update({ page_type: pageType }).eq("id", page.id);
    if (updateError) setError(updateError.message);
    else await router.invalidate();
  }

  async function setBrochureInclusion(page: BrochurePage, include: boolean) {
    const { error: updateError } = await supabase.from("brochure_pages").update({ include_in_offer: include }).eq("id", page.id);
    if (updateError) setError(updateError.message);
    else await router.invalidate();
  }

  if (!projects.length) {
    return (
      <div className="mx-auto max-w-3xl py-4">
        <PageHeading eyebrow="Project setup" title="Start with a development" description="Add the details, plans, and documents your sales team will use in every offer." />
        {role === "admin" ? (
          <ProjectForm open onCancel={() => undefined} onSubmit={createProject} busy={busy} />
        ) : (
          <p className="mt-8 border-y border-border py-6 text-sm text-muted-foreground">An administrator needs to add the first development.</p>
        )}
        {error ? <Feedback kind="error">{error}</Feedback> : null}
      </div>
    );
  }

  if (!activeProject) return null;

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Project setup"
        title="Developments"
        description="Project details, sales plans, and branded offer pages are kept together."
        action={role === "admin" ? (
          <Button onClick={() => setFormOpen(!formOpen)} type="button" variant={formOpen ? "outline" : "default"}>
            <Plus aria-hidden="true" /> {formOpen ? "Close form" : "Add project"}
          </Button>
        ) : undefined}
      />
      {formOpen ? <ProjectForm open onCancel={() => setFormOpen(false)} onSubmit={createProject} busy={busy} /> : null}
      {error ? <Feedback kind="error">{error}</Feedback> : null}
      {notice ? <Feedback kind="success">{notice}</Feedback> : null}

      <div className="grid gap-8 xl:grid-cols-[minmax(220px,0.7fr)_minmax(0,1.8fr)]">
        <section aria-label="Project list" className="border-y border-border">
          {projects.map((project) => (
            <button
              className={`flex w-full items-start justify-between gap-3 border-b border-border px-3 py-4 text-left transition-colors last:border-b-0 hover:bg-muted/70 ${activeProject.id === project.id ? "bg-secondary/70" : ""}`}
              key={project.id}
              onClick={() => {
                setSelectedId(project.id);
                setSelectedBuildingId("");
                setError("");
                setNotice("");
              }}
              type="button"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{project.name}</span>
                <span className="mt-1 block truncate text-sm text-muted-foreground">{project.location || project.developer_name || "Project setup"}</span>
              </span>
              <span className="shrink-0 rounded-full bg-muted px-2 py-1 text-xs capitalize text-muted-foreground">{project.status}</span>
            </button>
          ))}
        </section>

        <div className="min-w-0 space-y-8">
          <section className="border-b border-border pb-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{activeProject.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{activeProject.developer_name} {activeProject.location ? `· ${activeProject.location}` : ""}</p>
              </div>
              <span className="text-sm text-muted-foreground">{activeProject.currency}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <FileImage aria-hidden="true" className="size-5 text-primary" />
                  <div><p className="text-sm font-medium">Master plan</p><p className="text-xs text-muted-foreground">{activeProject.master_plan_path ? "Ready" : "Add a site plan image"}</p></div>
                </div>
                {role === "admin" ? (
                  <label className="cursor-pointer">
                    <input accept="image/*" className="sr-only" disabled={busy} onChange={(event) => void uploadMasterPlan(event.target.files?.[0])} type="file" />
                    <span className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"><Upload aria-hidden="true" className="size-3.5" /> Upload</span>
                  </label>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <FilePlus2 aria-hidden="true" className="size-5 text-primary" />
                  <div><p className="text-sm font-medium">Offer brochure</p><p className="text-xs text-muted-foreground">{projectPages.length ? `${projectPages.length} prepared pages` : "Add a PDF brochure"}</p></div>
                </div>
                {role === "admin" ? (
                  <label className="cursor-pointer">
                    <input accept="application/pdf" className="sr-only" disabled={busy} onChange={(event) => void uploadBrochure(event.target.files?.[0])} type="file" />
                    <span className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"><Upload aria-hidden="true" className="size-3.5" /> Upload PDF</span>
                  </label>
                ) : null}
              </div>
            </div>
          </section>

          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-xl font-semibold">Master plan & buildings</h2><p className="mt-1 text-sm text-muted-foreground">Choose a building, then place its pin on the site plan.</p></div>
              {role === "admin" ? (
                <form className="flex gap-2" onSubmit={(event) => void addBuilding(event)}>
                  <Input aria-label="Building code" className="w-32" onChange={(event) => setNewBuilding(event.target.value)} placeholder="Building code" value={newBuilding} />
                  <Button aria-label="Add building" disabled={!newBuilding.trim()} size="icon" type="submit"><Plus aria-hidden="true" /></Button>
                </form>
              ) : null}
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(230px,0.65fr)]">
              <div className="overflow-hidden border border-border bg-muted">
                {masterPlanUrl ? (
                  <div className="relative cursor-crosshair" onClick={(event) => void placeBuildingPin(event)}>
                    <img alt={`${activeProject.name} master plan`} className="block h-auto w-full" src={masterPlanUrl} />
                    {projectBuildings.map((building) => building.master_plan_x !== null && building.master_plan_y !== null ? (
                      <span
                        aria-label={`Building ${building.code}`}
                        className={`absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-background text-[10px] font-bold shadow-md ${building.id === selectedBuildingId ? "bg-accent text-accent-foreground" : "bg-primary text-primary-foreground"}`}
                        key={building.id}
                        style={{ left: `${building.master_plan_x}%`, top: `${building.master_plan_y}%` }}
                      >{building.code}</span>
                    ) : null)}
                    {!selectedBuilding ? <span className="absolute bottom-3 left-3 bg-card/90 px-3 py-2 text-xs text-foreground">Select a building to place its pin</span> : null}
                  </div>
                ) : (
                  <div className="grid aspect-[4/3] place-items-center p-6 text-center">
                    <div><MapPin aria-hidden="true" className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 text-sm font-medium">No master plan uploaded</p><p className="mt-1 text-xs text-muted-foreground">Add a plan image to place building pins.</p></div>
                  </div>
                )}
              </div>
              <div className="space-y-3">
                {projectBuildings.length ? projectBuildings.map((building) => (
                  <div className={`border p-3 ${selectedBuildingId === building.id ? "border-primary bg-secondary/60" : "border-border bg-card"}`} key={building.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button className="font-medium" onClick={() => setSelectedBuildingId(building.id)} type="button">Building {building.code}</button>
                      <span className="text-xs text-muted-foreground">{building.master_plan_x === null ? "Pin needed" : "Pinned"}</span>
                    </div>
                    <Select
                      onValueChange={(value) => {
                        void supabase.from("buildings").update({ building_type_id: value === "none" ? null : value }).eq("id", building.id).then(({ error: updateError }) => {
                          if (updateError) setError(updateError.message);
                          else void router.invalidate();
                        });
                      }}
                      value={building.building_type_id ?? "none"}
                    >
                      <SelectTrigger aria-label={`Floor plan type for building ${building.code}`} className="mt-3 h-8 text-xs"><SelectValue placeholder="Choose floor-plan type" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No type selected</SelectItem>
                        {projectTypes.map((type) => <SelectItem key={type.id} value={type.id}>{type.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )) : <p className="border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Add a building to place its pin.</p>}
              </div>
            </div>
          </section>

          <section className="border-t border-border pt-7">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-xl font-semibold">Floor-plan types</h2><p className="mt-1 text-sm text-muted-foreground">A building links its units to a reusable plan and specifications.</p></div>
            </div>
            {role === "admin" ? (
              <form className="grid gap-2 sm:grid-cols-[1fr_120px_120px_auto]" onSubmit={(event) => void addBuildingType(event)}>
                <Input aria-label="Building type name" onChange={(event) => setNewType(event.target.value)} placeholder="Type name, e.g. 2-bedroom" value={newType} />
                <Input aria-label="Typical area in square metres" min="0" onChange={(event) => setTypeArea(event.target.value)} placeholder="Area m²" type="number" value={typeArea} />
                <Input aria-label="Bedroom count" min="0" onChange={(event) => setTypeBedrooms(event.target.value)} placeholder="Bedrooms" type="number" value={typeBedrooms} />
                <Button disabled={!newType.trim()} type="submit">Add type</Button>
              </form>
            ) : null}
            {projectTypes.length ? (
              <div className="mt-4 divide-y divide-border border-y border-border">
                {projectTypes.map((type) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3" key={type.id}>
                    <div><p className="font-medium">{type.name}</p><p className="mt-1 text-xs text-muted-foreground">{type.floor_plan_path ? "Plan uploaded" : "No floor-plan image"}</p></div>
                    {role === "admin" ? (
                      <label className="cursor-pointer">
                        <input accept="image/*" className="sr-only" onChange={(event) => void uploadFloorPlan(type, event.target.files?.[0])} type="file" />
                        <span className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"><Upload aria-hidden="true" className="size-3.5" /> Upload plan</span>
                      </label>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="border-t border-border pt-7">
            <div className="mb-4"><h2 className="text-xl font-semibold">Brochure pages</h2><p className="mt-1 text-sm text-muted-foreground">Choose each page’s category and whether it appears in offers.</p></div>
            {projectPages.length ? (
              <div className="divide-y divide-border border-y border-border">
                {projectPages.map((page) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3" key={page.id}>
                    <span className="text-sm">Page {page.page_number}</span>
                    <div className="flex flex-wrap items-center gap-3">
                      <Select onValueChange={(value) => void tagBrochurePage(page, value)} value={page.page_type}>
                        <SelectTrigger aria-label={`Category for brochure page ${page.page_number}`} className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(["cover", "overview", "location", "amenities", "renders", "closing"] as const).map((tag) => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input checked={page.include_in_offer} onChange={(event) => void setBrochureInclusion(page, event.target.checked)} type="checkbox" />
                        Include
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="border-y border-border py-6 text-sm text-muted-foreground">No brochure pages have been prepared yet.</p>}
          </section>

          <section className="border-t border-border pt-7">
            <h2 className="text-xl font-semibold">Offer details</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <p className="text-sm"><span className="text-muted-foreground">Developer contact</span><br />{activeProject.developer_email || activeProject.developer_phone || "Not added"}</p>
              <p className="text-sm"><span className="text-muted-foreground">Disclaimer</span><br />{activeProject.disclaimer || "Add legal wording in project details."}</p>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Updated {formatDate(activeProject.updated_at)}</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function ProjectForm({ open, onCancel, onSubmit, busy }: {
  open: boolean;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
}) {
  if (!open) return null;
  return (
    <form className="mb-8 grid gap-4 border border-border bg-card p-5 sm:grid-cols-2" onSubmit={onSubmit}>
      <div className="sm:col-span-2"><h2 className="font-semibold">New development</h2><p className="mt-1 text-sm text-muted-foreground">These details are saved with every offer from this project.</p></div>
      <Field label="Project name"><Input autoFocus name="name" placeholder="Project name" required /></Field>
      <Field label="Developer name"><Input name="developer_name" placeholder="Developer" /></Field>
      <Field label="Location"><Input name="location" placeholder="City, district" /></Field>
      <Field label="Offer currency"><Input defaultValue="USD" maxLength={3} name="currency" required /></Field>
      <Field label="Developer email"><Input name="developer_email" placeholder="sales@developer.com" type="email" /></Field>
      <Field label="Developer phone"><Input name="developer_phone" placeholder="+1 555 0100" type="tel" /></Field>
      <Field className="sm:col-span-2" label="Legal disclaimer"><Textarea className="min-h-20" name="disclaimer" placeholder="Prices, availability, and terms are subject to confirmation…" /></Field>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button onClick={onCancel} type="button" variant="outline">Cancel</Button>
        <Button disabled={busy} type="submit">{busy ? "Saving…" : "Create project"}</Button>
      </div>
    </form>
  );
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-sm font-medium text-primary">{eyebrow}</p><h1 className="mt-2 font-display text-4xl sm:text-5xl">{title}</h1><p className="mt-3 text-sm text-muted-foreground">{description}</p></div>
      {action}
    </div>
  );
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  const id = `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return <div className={`space-y-2 ${className}`}><Label htmlFor={id}>{label}</Label>{React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}</div>;
}

function Feedback({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return <p className={`border-l-2 px-3 py-2 text-sm ${kind === "error" ? "border-destructive text-destructive" : "border-primary text-primary"}`} role={kind === "error" ? "alert" : "status"}>{children}</p>;
}