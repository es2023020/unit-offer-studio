import { StandardExtraCostsPanel } from "@/components/standard-extra-costs-panel";
import { FinancialPolicyPanel } from "@/components/financial-policy-panel";
import {
  UNSET_FINANCIAL_POLICY,
  readFinancialPolicy,
} from "@/lib/offer-financial-policy";
import { normaliseClientRecords } from "@/lib/client-records";
import { projectReadiness } from "@/lib/project-readiness";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  refusedByVaultType,
  tooLarge,
  VAULT_TYPE_HINT,
} from "@/lib/upload-limits";
import * as React from "react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type MouseEvent,
} from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CircleDashed,
  Download,
  Eye,
  FileImage,
  CopyPlus,
  FilePlus2,
  FileText,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { beginBrochureUpload, createUploadGate } from "@/lib/upload-gate";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";
import { DeleteProjectConfirm, deleteNameMatches } from "@/components/delete-project-confirm";
import { copyProjectName, projectCopy } from "@/lib/project-copy";
import { brochurePagesToSign, stillExists } from "@/lib/project-presence";
import { createPinWriter } from "@/lib/building-pin";
import { projectSetupChanges } from "@/lib/project-setup-diff";
import { saveBrochurePages } from "@/lib/brochure-save";
import { brochurePagesClaim, brochureProgressNotice } from "@/lib/brochure-import-notice";
import { UndoDeleteNotice } from "@/components/undo-delete-notice";
import { rememberDelete } from "@/lib/undoable-delete";
import {
  persistIfSignedIn,
  persistRows,
  replaceRowsForProject,
} from "@/lib/workspace-write";
import {
  saveBrochurePageDelete,
  saveBrochurePageRestore,
  saveBuildingDelete,
  saveBuildingPatch,
  saveBuildingPin,
  saveBuildingTypeDelete,
  saveBuildingTypePatch,
  saveNewBuilding,
  saveNewBuildingType,
  saveNewProjectDocument,
  saveProjectCopy,
  saveProjectDelete,
  saveProjectDocumentDelete,
  saveProjectPatch,
} from "@/lib/workspace-actions";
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
import { UploadDropzone } from "@/components/upload-dropzone";
import { useCurrentRole } from "@/hooks/use-current-role";
import {
  formatDate,
  signedAssetUrl,
  uploadProjectAsset,
  type BrochurePage,
  type BuildingType,
  type Project,
  type ProjectDocument,
  type ProjectDocumentCategory,
  type ProposalDossier,
} from "@/lib/app-data";
import {
  fetchOpenRouterStatus,
  fileToBoundedDataUrl,
  runOpenRouterTask,
} from "@/lib/openrouter-client";
import type { AiExtractedProject } from "@/lib/openrouter-models";
import {
  assignBrochureSlots,
  PROPOSAL_SLOTS,
  slotTitle,
  STATIC_SLOT_ORDER,
  type StaticSlotKey,
} from "@/lib/proposal-sequence";

// The printed page numbers of the spreads the readiness steps point at. They are
// read from the sequence, never written here: a spread that moves or disappears
// must move or disappear in this checklist too.
function sequencePage(key: string): number {
  return PROPOSAL_SLOTS.find((slot) => slot.key === key)?.slot ?? 0;
}
const accessPage = sequencePage("access");
const unitPlanPage = sequencePage("unit_master_plan");
const floorPlanPage = sequencePage("floor_plan");
import {
  addBrochurePage,
  appendBrochurePages,
  createBuilding,
  createBuildingType,
  createDefaultProposalDossier,
  createProject,
  deleteBuilding,
  deleteProject,
  getWorkspaceSettings,
  listBrochurePages,
  listBuildingTypes,
  listBuildings,
  listProjectDocuments,
  listProjects,
  listPaymentPlans,
  listUnits,
  subscribeWorkspace,
  reorderBrochurePage,
  replaceBrochurePages,
  updateBrochurePage,
  updateBuilding,
  updateBuildingType,
  updateProject,
} from "@/lib/workspace-store";

export const Route = createFileRoute("/_authenticated/app/projects")({
  validateSearch: (search: Record<string, unknown>): { projectId?: string } =>
    typeof search["projectId"] === "string" ? { projectId: search["projectId"] } : {},
  head: () => ({
    meta: [
      { title: "Projects · Unit Offer Studio" },
      {
        name: "description",
        content: "Set up developments, offer brochures, building plans, and legal details.",
      },
      { property: "og:title", content: "Projects · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Set up developments, offer brochures, building plans, and legal details.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () =>
    await loadWorkspaceSlice(() => ({
      projects: listProjects(),
      buildings: listBuildings(),
      buildingTypes: listBuildingTypes(),
      brochurePages: listBrochurePages(),
      projectDocuments: listProjectDocuments(),
    })),
  component: ProjectsPage,
});

function ProjectsPage() {
  const { projects, buildings, buildingTypes, brochurePages, projectDocuments } =
    Route.useLoaderData();
  const searchParams = Route.useSearch();
  const router = useRouter();
  const role = useCurrentRole();
  const isAdmin = role === "admin";
  // The store is what the delete updates, so it is the honest answer to "does this
  // project still exist" while the route's loader data is still catching up.
  const storeProjectIds = useSyncExternalStore(
    subscribeWorkspace,
    () =>
      listProjects()
        .map((project) => project.id)
        .join(","),
    () => "",
  );
  const knownProjectIds = new Set(storeProjectIds ? storeProjectIds.split(",") : []);

  const [selectedId, setSelectedId] = useState(searchParams.projectId ?? "");
  const [masterPlanUrl, setMasterPlanUrl] = useState<string | null>(null);
  const [masterPlanPreviewFailed, setMasterPlanPreviewFailed] = useState(false);
  const [unnumberedPlanUrl, setUnnumberedPlanUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [projectLogoUrl, setProjectLogoUrl] = useState<string | null>(null);
  const [brochureUrls, setBrochureUrls] = useState<Record<string, string>>({});
  const [dossierOpen, setDossierOpen] = useState(false);
  const [dossierDraft, setDossierDraft] = useState<ProposalDossier | null>(null);
  const [floorPlanPreview, setFloorPlanPreview] = useState<{ name: string; url: string } | null>(
    null,
  );
  const [selectedBuildingId, setSelectedBuildingId] = useState("");
  const [newBuilding, setNewBuilding] = useState("");
  const [newType, setNewType] = useState("");
  const [typeArea, setTypeArea] = useState("84");
  const [typeBedrooms, setTypeBedrooms] = useState("2");
  const [formOpen, setFormOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [confirmBuildingId, setConfirmBuildingId] = useState("");
  const [buildingNameTyped, setBuildingNameTyped] = useState("");
  const [aiSourceText, setAiSourceText] = useState("");
  const [aiExtractBusy, setAiExtractBusy] = useState(false);
  const [extractedSetup, setExtractedSetup] = useState<AiExtractedProject | null>(null);
  const [docCategory, setDocCategory] = useState<ProjectDocumentCategory>("spec_sheet");
  const [busy, setBusy] = useState(false);

  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiPanelError, setAiPanelError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetchOpenRouterStatus()
      .then((status) => {
        if (!cancelled) setAiConfigured(status.configured);
      })
      .catch(() => {
        if (!cancelled) setAiConfigured(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (searchParams.projectId) {
      setSelectedId(searchParams.projectId);
    }
  }, [searchParams.projectId]);

  const activeProject =
    projects.find((project) => project.id === selectedId) ?? projects[0] ?? null;
  const projectBuildings = buildings.filter(
    (building) => building.project_id === activeProject?.id,
  );
  const projectTypes = buildingTypes.filter((type) => type.project_id === activeProject?.id);
  const projectPages = brochurePages.filter((page) => page.project_id === activeProject?.id);
  const projectDocs = projectDocuments.filter((doc) => doc.project_id === activeProject?.id);
  const selectedBuilding =
    projectBuildings.find((building) => building.id === selectedBuildingId) ?? null;

  useEffect(() => {
    let active = true;
    setMasterPlanUrl(null);
    setMasterPlanPreviewFailed(false);
    if (activeProject?.master_plan_path) {
      const path = activeProject.master_plan_path;
      // A plan uploaded a second ago can come back with no signed URL yet; one
      // retry is what turns "uploaded but blank" into the plan on screen.
      const load = (attempt: number): void => {
        void signedAssetUrl(path).then((url) => {
          if (!active) return;
          if (url) {
            setMasterPlanUrl(url);
            return;
          }
          if (attempt < 1) {
            setTimeout(() => load(attempt + 1), 1_200);
            return;
          }
          setMasterPlanUrl(null);
          setMasterPlanPreviewFailed(true);
        });
      };
      void signedAssetUrl(path).catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "Could not open the master plan.");
      });
      load(0);
    }
    return () => {
      active = false;
    };
  }, [activeProject?.master_plan_path]);

  useEffect(() => {
    let active = true;
    setUnnumberedPlanUrl(null);
    if (activeProject?.unnumbered_master_plan_path) {
      void signedAssetUrl(activeProject.unnumbered_master_plan_path)
        .then((url) => {
          if (active) setUnnumberedPlanUrl(url);
        })
        .catch(() => {
          if (active) setUnnumberedPlanUrl(null);
        });
    }
    return () => {
      active = false;
    };
  }, [activeProject?.unnumbered_master_plan_path]);

  useEffect(() => {
    let active = true;
    setLogoUrl(null);
    if (activeProject?.logo_path) {
      void signedAssetUrl(activeProject.logo_path)
        .then((url) => {
          if (active) setLogoUrl(url);
        })
        .catch(() => {
          if (active) setLogoUrl(null);
        });
    }
    return () => {
      active = false;
    };
  }, [activeProject?.logo_path]);

  useEffect(() => {
    let active = true;
    setProjectLogoUrl(null);
    if (activeProject?.project_logo_path) {
      void signedAssetUrl(activeProject.project_logo_path)
        .then((url) => {
          if (active) setProjectLogoUrl(url);
        })
        .catch(() => {
          if (active) setProjectLogoUrl(null);
        });
    }
    return () => {
      active = false;
    };
  }, [activeProject?.project_logo_path]);

  useEffect(() => {
    if (activeProject) {
      setDossierDraft(
        activeProject.proposal_dossier ?? createDefaultProposalDossier(activeProject),
      );
    } else {
      setDossierDraft(null);
    }
  }, [activeProject?.id, activeProject?.updated_at]);

  useEffect(() => {
    let active = true;
    const pagesToLoad = brochurePagesToSign(brochurePages, activeProject?.id, knownProjectIds);
    void Promise.all(
      pagesToLoad.map(async (page) => [page.id, await signedAssetUrl(page.image_path)] as const),
    ).then((entries) => {
      if (!active) return;
      setBrochureUrls(Object.fromEntries(entries.flatMap(([id, url]) => (url ? [[id, url]] : []))));
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ids that matter
  }, [activeProject?.id, brochurePages, storeProjectIds]);

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const created = createProject({
        name: String(form.get("name") ?? ""),
        developer_name: String(form.get("developer_name") ?? ""),
        location: String(form.get("location") ?? ""),
        currency: String(form.get("currency") ?? "USD"),
        developer_email: String(form.get("developer_email") ?? ""),
        developer_phone: String(form.get("developer_phone") ?? ""),
        disclaimer: String(form.get("disclaimer") ?? ""),
        brand_color: String(form.get("brand_color") ?? "#1A3C34"),
      });
      await persistIfSignedIn("projects", created as unknown as Record<string, unknown>);
      setSelectedId(created.id);
      setFormOpen(false);
      setNotice("Project created.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create project.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const statusRaw = String(form.get("status") ?? activeProject.status);
      const status: Project["status"] =
        statusRaw === "active" || statusRaw === "archived" ? statusRaw : "setup";
      await saveProjectPatch(activeProject.id, {
        name: String(form.get("name") ?? "").trim(),
        developer_name: String(form.get("developer_name") ?? "").trim(),
        location: String(form.get("location") ?? "").trim(),
        currency: String(form.get("currency") ?? "USD")
          .trim()
          .toUpperCase(),
        status,
        developer_email: String(form.get("developer_email") ?? "").trim(),
        developer_phone: String(form.get("developer_phone") ?? "").trim(),
        disclaimer: String(form.get("disclaimer") ?? "").trim(),
        brand_color: String(form.get("brand_color") ?? "#1A3C34").trim() || "#1A3C34",
        ready_to_send: form.get("ready_to_send") === "true",
      });
      setEditOpen(false);
      setNotice("Project details updated.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update project.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Copy the open project: its settings, its buildings and its units, and nothing
   * that belongs to the original's sales or its files. A copy starts available.
   */
  async function handleDuplicateProject() {
    if (!activeProject) {
      setError("Choose a project in the list before duplicating one.");
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const name = copyProjectName(
        activeProject.name,
        projects.map((project) => project.name),
      );
      const copy = projectCopy({ project: activeProject, buildings, units: listUnits() }, name);
      const saved = await saveProjectCopy(copy);
      const left = copy.unitsWithoutBuilding;
      setNotice(
        `Created ${saved.project.name} with ${saved.buildings} building${saved.buildings === 1 ? "" : "s"} and ${saved.units} unit${saved.units === 1 ? "" : "s"}. Offers, payment plans, brochure pages and uploaded files stay with ${activeProject.name}.${
          left
            ? ` ${left} unit${left === 1 ? "" : "s"} named a building this project no longer has, so ${left === 1 ? "it was" : "they were"} left out.`
            : ""
        }`,
      );
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That project was not copied. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProject() {
    if (!activeProject) {
      // A silent return here is indistinguishable from a dead button: the probe
      // clicked, nothing happened, and there was nothing on screen to say why.
      setError("Choose a project in the list before deleting one.");
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const target = { id: activeProject.id, name: activeProject.name };
      const result = await saveProjectDelete(target.id);
      if (result?.projectId && result.projectId !== target.id) {
        throw new Error(
          `The server deleted a different project (${result.projectName || result.projectId}) than the one on screen (${target.name}). Check the project list.`,
        );
      }
      setConfirmDeleteProject(false);
      setEditOpen(false);
      setSelectedId("");
      const files = result?.objectsRemoved ?? 0;
      const leftovers = result?.orphansRemoved ?? 0;
      setNotice(
        `Deleted ${result?.projectName || target.name}${
          files ? ` with ${files} file${files === 1 ? "" : "s"}` : ""
        }${leftovers ? ` and ${leftovers} leftover file${leftovers === 1 ? "" : "s"}` : ""}.`,
      );
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That project was not deleted. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // One upload per file, whatever fires the handler twice: two POSTs put two
  // objects in the bucket and the database keeps the second, orphaning the first.
  const masterPlanGate = useRef(createUploadGate());
  const unnumberedPlanGate = useRef(createUploadGate());

  // Pins are placed by clicking, often eleven buildings in a row. The writes are
  // chained per building so the last click is what the database keeps, and a slow
  // write for one building can never land on another.
  const pinWriter = useRef(
    createPinWriter(async (buildingId, x, y) => {
      await saveBuildingPin(buildingId, x, y);
    }),
  );
  // Which click the notice belongs to: an earlier write finishing late must not
  // announce itself as the last thing the operator did.
  const latestPinWrite = useRef(0);

  function persistPin(building: { id: string; code: string }, x: number, y: number) {
    const ticket = ++latestPinWrite.current;
    void pinWriter.current.write(building.id, x, y).then(
      () => {
        if (ticket === latestPinWrite.current) {
          setNotice(`Building ${building.code} pin saved (${x}%, ${y}%).`);
        }
      },
      (cause: unknown) => {
        setError(
          `Building ${building.code} pin was not saved: ${
            cause instanceof Error ? cause.message : "the server refused the write"
          } It stays on this screen until you reload.`,
        );
      },
    );
  }

  async function assignFloorPlanType(buildingId: string, buildingTypeId: string | null) {
    try {
      await saveBuildingPatch(buildingId, { building_type_id: buildingTypeId });
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That floor-plan type was not saved.");
    }
  }

  async function uploadMasterPlan(file: File | undefined) {
    if (!activeProject || !file) return;
    if (!masterPlanGate.current.enter()) return;
    const projectId = activeProject.id;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isPdf && !isImage) {
      setError("Choose a master-plan image or PDF file.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        setNotice("Converting master-plan PDF…");
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(projectId, "master-plan", assetFile);
      await saveProjectPatch(projectId, { master_plan_path: path });
      setNotice("Master plan uploaded. Select a building and click the plan to place its pin.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The master plan could not be uploaded.");
    } finally {
      masterPlanGate.current.leave();
      setBusy(false);
    }
  }

  async function clearMasterPlan() {
    if (!activeProject) return;
    await saveProjectPatch(activeProject.id, { master_plan_path: null });
    setNotice("Numbered master plan removed.");
    await router.invalidate();
  }

  async function uploadUnnumberedMasterPlan(file: File | undefined) {
    if (!activeProject || !file) return;
    if (!unnumberedPlanGate.current.enter()) return;
    const projectId = activeProject.id;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isPdf && !isImage) {
      setError("Choose an unnumbered master-plan image or PDF file.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        setNotice("Converting unnumbered master-plan PDF…");
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(projectId, "unnumbered-master-plan", assetFile);
      await saveProjectPatch(projectId, { unnumbered_master_plan_path: path });
      // Say exactly what this plan is for: the numbered plan is the one the pin
      // canvas draws, and saying otherwise reads as a failed upload.
      setNotice(
        "Unnumbered plan uploaded. It is used for Spread 06 (Access) only; the pin canvas uses the numbered master plan.",
      );
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The unnumbered master plan could not be uploaded.",
      );
    } finally {
      unnumberedPlanGate.current.leave();
      setBusy(false);
    }
  }

  async function clearUnnumberedMasterPlan() {
    if (!activeProject) return;
    await saveProjectPatch(activeProject.id, { unnumbered_master_plan_path: null });
    setNotice("Unnumbered master plan removed.");
    await router.invalidate();
  }

  async function uploadLogo(file: File | undefined) {
    if (!activeProject || !file) return;
    const projectId = activeProject.id;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isImage && !isPdf) {
      setError("Choose an image or PDF file (PNG, SVG, JPG, PDF) for the developer logo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        setNotice("Converting logo PDF page 1…");
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that logo PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(projectId, "logo", assetFile);
      await saveProjectPatch(projectId, { logo_path: path });
      setNotice("Developer logo updated.");
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The developer logo could not be uploaded.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function clearLogo() {
    if (!activeProject) return;
    await saveProjectPatch(activeProject.id, { logo_path: null });
    setNotice("Developer logo removed.");
    await router.invalidate();
  }

  async function uploadProjectLogo(file: File | undefined) {
    if (!activeProject || !file) return;
    const projectId = activeProject.id;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isImage && !isPdf) {
      setError("Choose an image or PDF file for the project logo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that logo PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(projectId, "project-logo", assetFile);
      await saveProjectPatch(projectId, { project_logo_path: path });
      setNotice("Project logo updated for Cover right half.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project logo could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  async function clearProjectLogo() {
    if (!activeProject) return;
    await saveProjectPatch(activeProject.id, { project_logo_path: null });
    setNotice("Project logo removed.");
    await router.invalidate();
  }

  async function uploadDossierSlotImage(field: keyof ProposalDossier, file: File | undefined) {
    if (!activeProject || !dossierDraft || !file) return;
    const projectId = activeProject.id;
    if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
      setError("Choose an image or PDF render for this spread.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (file.type === "application/pdf") {
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(projectId, `dossier-${String(field)}`, assetFile);
      const next = { ...dossierDraft, [field]: path };
      setDossierDraft(next);
      await saveProjectPatch(projectId, { proposal_dossier: next });
      setNotice("Spread visual uploaded.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload spread visual.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDossier(
    event: FormEvent<HTMLFormElement>,
    saved = "23-page proposal dossier content saved.",
  ) {
    event.preventDefault();
    if (!activeProject || !dossierDraft) return;
    const projectId = activeProject.id;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await saveProjectPatch(projectId, { proposal_dossier: dossierDraft });
      setNotice(saved);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save proposal dossier.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Brochure pages are created locally first so the 23-page proposal updates at
   * once; when a real session exists they are then written to the database, and
   * a failure is shown instead of being reported as saved.
   */
  const uploadGate = useRef(createUploadGate());
  // One drop produced two storage objects with two keys: the second upload
  // started before the first finished. The gate is set synchronously, so an
  // overlapping call is refused rather than doubled.
  const documentGate = useRef(createUploadGate());

  async function persistBrochurePages(
    projectId: string,
    rows: BrochurePage[],
    projectFields?: Record<string, unknown>,
  ): Promise<boolean> {
    // The pages are passed in, captured before any await: reading them from the
    // store here let a refresh empty the list mid-upload. One request clears the
    // old set, records the project fields and writes the new pages, and the count
    // comes back from the database.
    const saved = await saveBrochurePages(
      projectId,
      rows as unknown as Array<Record<string, unknown>>,
      undefined,
      projectFields,
    );
    // Zero means there was no session: the pages are in this browser only, which
    // the caller has to say out loud instead of calling it a save.
    return saved.saved > 0;
  }

  /**
   * Read the stored brochure again, for the text its import threw away.
   *
   * A project imported before the page text was kept has its page images and its PDF and
   * no words, so the spreads that need filling have nothing to be filled from. Importing
   * the brochure a second time would replace pages, images and copy already checked, so
   * the file the project already holds is read instead: each page row takes its own words,
   * the empty spreads take the sentences about them, and nothing else is written.
   */
  async function rereadBrochureText() {
    if (!activeProject) return;
    const projectId = activeProject.id;
    const storedPath = String(
      (activeProject as unknown as { brochure_pdf_path?: string }).brochure_pdf_path ?? "",
    );
    setError("");
    setNotice("");
    if (!storedPath) {
      setError(
        "This project has no stored brochure file, so there is nothing to read again. Upload the brochure once and its text is kept from then on.",
      );
      return;
    }
    if (!projectPages.length) {
      setError("This project has no brochure pages to read.");
      return;
    }
    setBusy(true);
    try {
      const [{ extractPdfPageTexts }, { planPageTexts, planRereadFill }, { downloadSupabaseStorageAsset }] =
        await Promise.all([
          import("@/lib/pdf-pages"),
          import("@/lib/brochure-text-reread"),
          import("@/lib/supabase"),
        ]);
      const file = await downloadSupabaseStorageAsset(storedPath);
      const texts = await extractPdfPageTexts(file);
      const updates = new Map(planPageTexts(projectPages, texts).map((row) => [row.id, row.text]));
      const rows = projectPages.map((page) => ({
        ...page,
        text: updates.has(page.id) ? updates.get(page.id)! : (page.text ?? null),
      }));
      const assigned = projectPages
        .filter((page) => page.include_in_offer && page.slot_key)
        .map((page) => page.slot_key as StaticSlotKey);
      const dossier = (activeProject.proposal_dossier ?? {}) as Record<string, unknown>;
      const { dossierPatch, fieldSources, filled } = planRereadFill(
        projectPages,
        texts,
        dossier,
        assigned,
      );
      const projectFields = Object.keys(dossierPatch).length
        ? {
            proposal_dossier: { ...dossier, ...dossierPatch },
            field_sources: {
              ...((activeProject as unknown as { field_sources?: Record<string, unknown> })
                .field_sources ?? {}),
              ...fieldSources,
            },
          }
        : undefined;
      const persisted = await persistBrochurePages(projectId, rows as BrochurePage[], projectFields);
      if (projectFields) updateProject(projectId, projectFields as never);
      const read = updates.size;
      setNotice(
        `Read ${read} page${read === 1 ? "" : "s"} of the stored brochure. ${
          filled.length
            ? `Filled ${filled.length} spread${filled.length === 1 ? "" : "s"} from it.`
            : "No spread was empty of copy the brochure could fill."
        }${persisted ? "" : " Saved in this browser only, not in the database."}`,
      );
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The stored brochure could not be read again.",
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * Import a brochure and report what actually happened.
   *
   * The failures below are shown as a banner and do not throw, so a caller that
   * announces pages has to read the result: taking "it returned" as "it saved"
   * is how the AI panel came to say the pages were added while the red banner
   * said the upload failed.
   */
  async function uploadBrochure(
    fileList: FileList | File[] | null,
    mode: "replace" | "append" = "replace",
  ): Promise<{ saved: boolean; pageCount: number; persisted: boolean; reason?: string }> {
    // Three inputs feed this and `busy` only updates on the next render, so two
    // selections a moment apart both started: two uploads, two storage objects,
    // and two replaces racing each other. The ref is set synchronously.
    const projectId = activeProject?.id ?? "";
    if (!projectId || !fileList?.length) {
      return { saved: false, pageCount: 0, persisted: false, reason: "No brochure was chosen." };
    }
    const files = Array.from(fileList);
    // Check the selection before claiming the gate. A refusal is not an upload in
    // flight, and claiming the gate first is what left it closed after a wrong file
    // type: every later upload then said another one was already running.
    const begin = beginBrochureUpload(uploadGate.current, files, {
      maxBytes: MAX_UPLOAD_BYTES,
      maxLabel: MAX_UPLOAD_LABEL,
    });
    if (!begin.ok) {
      setError(begin.reason);
      return { saved: false, pageCount: 0, persisted: false, reason: begin.reason };
    }
    const firstFile = files[0]!;
    const allImages = files.every((item) => item.type.startsWith("image/"));
    setBusy(true);
    setError("");
    setNotice(brochureProgressNotice(0, 0));
    // False when there was no session, so the pages are only in this browser.
    let persisted = true;
    try {
      if (allImages) {
        if (mode === "replace") {
          const rows: Array<{
            page_number: number;
            image_path: string;
            page_type: BrochurePage["page_type"];
            slot_key: StaticSlotKey | null;
            include_in_offer: boolean;
          }> = [];
          const slotKeys = assignBrochureSlots(files.map(() => ""));
          for (let idx = 0; idx < files.length; idx += 1) {
            const path = await uploadProjectAsset(projectId, "brochure-pages", files[idx]!);
            setNotice(brochureProgressNotice(idx + 1, files.length, "save"));
            rows.push({
              page_number: idx + 1,
              image_path: path,
              page_type: idx === 0 ? "cover" : "overview",
              slot_key: slotKeys[idx] ?? null,
              include_in_offer: slotKeys[idx] != null,
            });
          }
          // The rows to write are the ones this call created, never a read back
          // out of the store: a refresh landing between the upload and the save
          // used to empty that read and the save wrote nothing.
          const written = replaceBrochurePages(projectId, rows);
          persisted = await persistBrochurePages(projectId, written);
        } else {
          const paths: string[] = [];
          for (let idx = 0; idx < files.length; idx += 1) {
            paths.push(await uploadProjectAsset(projectId, "brochure-pages", files[idx]!));
            setNotice(brochureProgressNotice(idx + 1, files.length, "save"));
          }
          const written = appendBrochurePages(
            projectId,
            paths.map((image_path) => ({ image_path })),
          );
          persisted = await persistBrochurePages(projectId, written);
        }
        setNotice(
          `${
            files.length === 1 ? "Brochure page added." : `${files.length} brochure pages ready.`
          }${persisted ? "" : " They are in this browser only, not in the database."}`,
        );
        await router.invalidate();
        return { saved: true, pageCount: files.length, persisted };
      }

      const { renderPdfPages, extractPdfPageTexts } = await import("@/lib/pdf-pages");
      const [images, pageTexts] = await Promise.all([
        renderPdfPages(firstFile, {
          scale: 1.4,
          onPage: (rendered, total) => setNotice(brochureProgressNotice(rendered, total)),
        }),
        extractPdfPageTexts(firstFile),
      ]);
      // Auto-map each imported page onto its slot in the 23-page proposal
      // sequence; pages that look like the old designed unit/payment pages
      // stay unassigned because those are regenerated per offer.
      const slotKeys = assignBrochureSlots(images.map((_, index) => pageTexts[index] ?? ""));
      const rows: Array<{
        page_number: number;
        image_path: string;
        page_type: BrochurePage["page_type"];
        slot_key: StaticSlotKey | null;
        include_in_offer: boolean;
        use_studio_layout: boolean;
        text: string | null;
      }> = [];
      for (let index = 0; index < images.length; index += 1) {
        const image = images[index];
        if (!image) continue;
        const number = index + 1;
        const pageFile = new File([image], `page-${number}.png`, { type: "image/png" });
        const slot = slotKeys[index] ?? null;
        rows.push({
          page_number: number,
          image_path: await uploadProjectAsset(projectId, "brochure-pages", pageFile),
          page_type: number === 1 ? "cover" : "overview",
          slot_key: slot,
          include_in_offer: slot != null,
          use_studio_layout: slot === "branded_apartments",
          // The page's own words, kept with the page. They used to be read here, used to
          // map the page and fill the project, and then thrown away - so a spread with no
          // page of its own had nothing to print but what had been typed into it by hand.
          text: (pageTexts[index] ?? "").trim() || null,
        });
        setNotice(brochureProgressNotice(number, images.length, "save"));
      }
      // The archive is decided after the pages exist: the file itself when it
      // fits, a compressed copy built from these pages when it does not. Uploading
      // the whole PDF first meant a brochure over the ceiling failed at storage and
      // took the page extraction with it.
      const [{ storeBrochureOriginal }, { compressRenderedPages }] = await Promise.all([
        import("@/lib/brochure-original"),
        import("@/lib/pdf-compress"),
      ]);
      const stored = await storeBrochureOriginal(firstFile, images, {
        upload: (blob, name) =>
          uploadProjectAsset(
            projectId,
            "brochure",
            new File([blob], name, { type: "application/pdf" }),
          ),
        compress: compressRenderedPages,
      });
      const originalPath = stored.path;

      // Fill what the brochure states and the project does not have yet, with the
      // page each value came from. A field he typed or uploaded is left alone, and
      // a field the brochure does not state stays blank.
      const [
        { extractProjectFields },
        { planProjectFill },
        { shouldRetryWithoutProvenance, shouldRetryWithoutPageText, writeFailureOf },
        { brochureImportNotice },
      ] = await Promise.all([
        import("@/lib/brochure-fields"),
        import("@/lib/brochure-fill"),
        import("@/lib/brochure-save-retry"),
        import("@/lib/brochure-import-notice"),
      ]);
      const parseForFields = {
        pageCount: pageTexts.length,
        pages: pageTexts.map((text, index) => ({ pageIndex: index + 1, text })),
        // Page images are not passed here: lifting the master plan out of a page
        // is its own step, and a placeholder image would be a guess.
        images: [],
      };
      const extraction = extractProjectFields(parseForFields, {
        projectName: activeProject?.name ?? "",
      });
      const dossier = activeProject?.proposal_dossier;
      const fillPlan = planProjectFill(extraction.fields, {
        tagline: dossier?.tagline,
        description: dossier?.overview_text,
        amenities: (dossier?.overview_highlights ?? []).join("\n"),
      });
      const dossierPatch: Record<string, unknown> = {};
      const filled: Array<{ label: string; pageIndex: number }> = [];
      if (fillPlan.updates.tagline) {
        dossierPatch["tagline"] = fillPlan.updates.tagline;
        filled.push({ label: "tagline", pageIndex: fillPlan.sources.tagline ?? 0 });
      }
      if (fillPlan.updates.description) {
        dossierPatch["overview_text"] = fillPlan.updates.description;
        filled.push({ label: "overview", pageIndex: fillPlan.sources.description ?? 0 });
      }
      if (fillPlan.updates.amenities) {
        dossierPatch["overview_highlights"] = fillPlan.updates.amenities.split("\n");
        filled.push({ label: "amenities", pageIndex: fillPlan.sources.amenities ?? 0 });
      }
      const fillPatch: Record<string, unknown> = {};
      if (Object.keys(dossierPatch).length) {
        fillPatch["proposal_dossier"] = { ...(dossier ?? {}), ...dossierPatch };
        fillPatch["field_sources"] = {
          ...((activeProject as unknown as { field_sources?: Record<string, number> })
            ?.field_sources ?? {}),
          ...fillPlan.sources,
        };
      }
      // Lift the images the brochure prints. The master plan goes to its slot only
      // when the project has none: anything he uploaded wins. Each lifted image
      // keeps the page it came from, and a PDF whose images cannot be read keeps
      // the rest of the import rather than failing it.
      const [{ extractPdfEmbeddedImages }, { planAssetUploads }] = await Promise.all([
        import("@/lib/pdf-pages"),
        import("@/lib/brochure-asset-plan"),
      ]);
      const lifted: Array<{ label: string; pageIndex: number }> = [];
      try {
        const embedded = await extractPdfEmbeddedImages(firstFile);
        const withImages = {
          ...parseForFields,
          images: embedded.map((item) => ({
            pageIndex: item.pageIndex,
            index: item.index,
            width: item.width,
            height: item.height,
            dataUrl: "",
          })),
        };
        const decisions = planAssetUploads(
          extractProjectFields(withImages, { projectName: activeProject?.name ?? "" }).assets,
          {
            master_plan_path: activeProject?.master_plan_path ?? null,
            unnumbered_master_plan_path: activeProject?.unnumbered_master_plan_path ?? null,
          },
        );
        for (const decision of decisions) {
          const source = embedded.find(
            (item) => item.pageIndex === decision.pageIndex && item.index === decision.index,
          );
          if (!source) continue;
          const path = await uploadProjectAsset(
            projectId,
            "master-plan",
            new File([source.blob], `master-plan-page-${decision.pageIndex}.png`, {
              type: "image/png",
            }),
          );
          fillPatch[decision.slot] = path;
          fillPatch["field_sources"] = {
            ...((fillPatch["field_sources"] as Record<string, number> | undefined) ?? {}),
            [decision.slot]: decision.pageIndex,
          };
          lifted.push({ label: "master plan", pageIndex: decision.pageIndex });
        }
      } catch {
        // The brochure's images are a bonus; the pages and the copy are the job.
      }

      const written: BrochurePage[] =
        mode === "append"
          ? appendBrochurePages(projectId, rows)
          : replaceBrochurePages(projectId, rows);
      // The PDF's path goes in the same request that saves the pages: two
      // follow-up writes were skipped whenever the session check came back false,
      // and every upload left its PDF in storage with nothing pointing at it.
      let projectFields: Record<string, unknown> = {
        brochure_pdf_path: originalPath,
        ...fillPatch,
      };
      // Two columns arrive with their own migrations: field_sources, and the page's own
      // text. Until either is applied the pages and the copy still have to save, so a
      // refusal that names one of those columns is retried without it. The decision reads
      // the server's error code, not its sentence: the sentence is sanitised, so the column
      // name is not in it.
      let provenanceStored = Boolean(fillPatch["field_sources"]);
      let pageTextStored = rows.some((row) => Boolean(row.text));
      let pageRows: BrochurePage[] = written;
      for (let attempt = 0; ; attempt += 1) {
        try {
          persisted = await persistBrochurePages(projectId, pageRows, projectFields);
          break;
        } catch (cause) {
          const failure = writeFailureOf(cause);
          if (provenanceStored && shouldRetryWithoutProvenance(failure, true)) {
            const { field_sources: _dropped, ...withoutSources } = projectFields;
            projectFields = withoutSources;
            provenanceStored = false;
            continue;
          }
          if (pageTextStored && shouldRetryWithoutPageText(failure, true)) {
            pageRows = pageRows.map((row) => ({ ...row, text: null }));
            pageTextStored = false;
            continue;
          }
          throw cause;
        }
      }
      updateProject(projectId, projectFields as never);
      setNotice(
        brochureImportNotice({
          pageCount: rows.length,
          compressedNote: stored.note,
          filled,
          lifted,
          provenanceStored,
          browserOnly: !persisted,
          noTextLayer: pageTexts.every((text) => !text.trim()),
        }),
      );
      await router.invalidate();
      return { saved: true, pageCount: rows.length, persisted };
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "The brochure could not be prepared.";
      setError(reason);
      setNotice("");
      return { saved: false, pageCount: 0, persisted: false, reason };
    } finally {
      uploadGate.current.leave();
      setBusy(false);
    }
  }

  async function downloadBrochurePdf() {
    if (!activeProject?.brochure_pdf_path) return;
    const url = await signedAssetUrl(activeProject.brochure_pdf_path);
    if (!url) {
      setError("Original brochure PDF could not be loaded from local storage.");
      return;
    }
    triggerFileDownload(
      `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "project"}-brochure.pdf`,
      url,
    );
  }

  async function bulkUploadFloorPlans(fileList: FileList) {
    if (!activeProject || !fileList.length) return;
    const projectId = activeProject.id;
    const files = Array.from(fileList);
    setBusy(true);
    setError("");
    setNotice("Preparing floor-plan types…");
    try {
      let createdCount = 0;
      const existingNames = new Set(projectTypes.map((t) => t.name.toLowerCase()));
      const makeUniqueName = (raw: string): string => {
        const clean = raw.trim() || "Floor Plan";
        if (!existingNames.has(clean.toLowerCase())) {
          existingNames.add(clean.toLowerCase());
          return clean;
        }
        let suffix = 2;
        while (existingNames.has(`${clean} (${suffix})`.toLowerCase())) {
          suffix += 1;
        }
        const unique = `${clean} (${suffix})`;
        existingNames.add(unique.toLowerCase());
        return unique;
      };

      for (const file of files) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        const baseName = file.name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .trim();
        if (isPdf) {
          const { renderPdfPages } = await import("@/lib/pdf-pages");
          const pages = await renderPdfPages(file, { maxPages: 12, scale: 1.8 });
          for (let i = 0; i < pages.length; i += 1) {
            const pageBlob = pages[i];
            if (!pageBlob) continue;
            const label =
              pages.length === 1
                ? makeUniqueName(baseName)
                : makeUniqueName(`${baseName} Page ${i + 1}`);
            const imgFile = new File([pageBlob], `${label}.png`, { type: "image/png" });
            const path = await uploadProjectAsset(projectId, "floor-plans", imgFile);
            const created = await saveNewBuildingType({
              project_id: projectId,
              name: label,
              specifications: [
                {
                  floor: "Typical",
                  area: Number(typeArea) || 0,
                  bedrooms: Number(typeBedrooms) || 0,
                },
              ],
            });
            await saveBuildingTypePatch(created.id, { floor_plan_path: path });
            createdCount += 1;
          }
        } else if (file.type.startsWith("image/")) {
          const label = makeUniqueName(baseName);
          const path = await uploadProjectAsset(projectId, "floor-plans", file);
          const created = await saveNewBuildingType({
            project_id: projectId,
            name: label,
            specifications: [
              {
                floor: "Typical",
                area: Number(typeArea) || 0,
                bedrooms: Number(typeBedrooms) || 0,
              },
            ],
          });
          await saveBuildingTypePatch(created.id, { floor_plan_path: path });
          createdCount += 1;
        }
      }

      if (!createdCount) {
        throw new Error("No supported floor-plan images or PDFs were found.");
      }
      setNotice(`Added ${createdCount} floor-plan type${createdCount === 1 ? "" : "s"}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload floor plans.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAiExtractProject(options: { file?: File; text?: string }) {
    if (!activeProject) return;
    setError("");
    setNotice("");
    setAiPanelError("");
    setAiExtractBusy(true);
    try {
      const settings = getWorkspaceSettings();
      let documentText = options.text?.trim() ?? "";
      let imageDataUrls: string[] = [];
      let pagesRead = 0;
      let pageCount = 0;

      if (options.file) {
        const file = options.file;
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        if (isPdf) {
          const { extractPdfContent } = await import("@/lib/pdf-pages");
          // The whole document, not the first dozen pages: the master plan sits
          // around page 6 and the floor plans much later, and a page that is
          // never read is a spread that can never be filled. Bounded by a page
          // count and by the server's own text ceiling, and the operator is told
          // when either one stops it.
          const extracted = await extractPdfContent(file, {
            maxTextPages: 60,
            maxImagePages: 8,
            scale: 1.1,
          });
          documentText = extracted.text;
          imageDataUrls = extracted.imageDataUrls;
          pagesRead = Math.min(extracted.pageCount, 60);
          pageCount = extracted.pageCount;
        } else if (file.type.startsWith("image/")) {
          imageDataUrls = [await fileToBoundedDataUrl(file, 1600)];
        } else {
          documentText = await file.text();
        }
      }

      if (!documentText && !imageDataUrls.length) {
        throw new Error("Upload a brochure PDF/image/text or paste project details first.");
      }

      const response = await runOpenRouterTask({
        task: "extract_project",
        ...(settings.aiModel ? { model: settings.aiModel } : {}),
        ...(documentText ? { documentText } : {}),
        ...(imageDataUrls.length ? { imageDataUrls } : {}),
        context: {
          currentProjectName: activeProject.name,
          currentCurrency: activeProject.currency,
        },
      });
      if (response.task !== "extract_project") {
        throw new Error("Unexpected response format from the AI service.");
      }
      setExtractedSetup(response.data);
      // An import that leaves no brochure pages leaves no spreads either: the
      // project would end up with a name and nothing to print, which is what
      // "the import just renames the project" looked like. The same PDF becomes
      // the brochure's pages when the project has none yet.
      //
      // The upload reports what it did. Announcing the pages off the back of
      // "the upload function returned" is how this panel came to say they were
      // added while the red banner beside it said the upload had failed.
      let pageClaim = "";
      if (options.file && projectPages.length === 0) {
        const isPdfFile =
          options.file.type === "application/pdf" ||
          options.file.name.toLowerCase().endsWith(".pdf");
        if (isPdfFile) {
          const outcome = await uploadBrochure([options.file], "append");
          pageClaim = brochurePagesClaim({
            added: outcome.saved,
            failed: !outcome.saved,
            browserOnly: outcome.saved && !outcome.persisted,
          });
        }
      }
      const skipped =
        pageCount > 0 && pagesRead < pageCount
          ? ` Read ${pagesRead} of ${pageCount} pages; the rest was skipped to stay inside the model's limits.`
          : "";
      setNotice(
        `AI extracted project setup.${pageClaim ? ` ${pageClaim}` : ""} Review and click Apply to update this development.${skipped}`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "AI extraction failed.";
      setError(message);
      setAiPanelError(message);
    } finally {
      setAiExtractBusy(false);
    }
  }

  async function applyExtractedProjectSetup() {
    if (!activeProject || !extractedSetup) return;
    setError("");
    setBusy(true);
    try {
      await saveProjectPatch(activeProject.id, {
        ...(extractedSetup.name ? { name: extractedSetup.name } : {}),
        ...(extractedSetup.developer_name ? { developer_name: extractedSetup.developer_name } : {}),
        ...(extractedSetup.location ? { location: extractedSetup.location } : {}),
        ...(extractedSetup.currency ? { currency: extractedSetup.currency.toUpperCase() } : {}),
        ...(extractedSetup.developer_email
          ? { developer_email: extractedSetup.developer_email }
          : {}),
        ...(extractedSetup.developer_phone
          ? { developer_phone: extractedSetup.developer_phone }
          : {}),
        ...(extractedSetup.disclaimer ? { disclaimer: extractedSetup.disclaimer } : {}),
      });

      const existingBuildingCodes = new Set(projectBuildings.map((b) => b.code.toLowerCase()));
      let addedBuildings = 0;
      for (const code of extractedSetup.buildings ?? []) {
        const clean = code.trim();
        if (clean && !existingBuildingCodes.has(clean.toLowerCase())) {
          await saveNewBuilding(activeProject.id, clean);
          existingBuildingCodes.add(clean.toLowerCase());
          addedBuildings += 1;
        }
      }

      const existingTypeNames = new Set(projectTypes.map((t) => t.name.toLowerCase()));
      let addedTypes = 0;
      for (const item of extractedSetup.buildingTypes ?? []) {
        const clean = item.name.trim();
        if (clean && !existingTypeNames.has(clean.toLowerCase())) {
          await saveNewBuildingType({
            project_id: activeProject.id,
            name: clean,
            specifications: [
              {
                floor: item.floor?.trim() || "Typical",
                area: Math.max(0, Number(item.area) || 0),
                bedrooms: Math.max(0, Number(item.bedrooms) || 0),
              },
            ],
          });
          existingTypeNames.add(clean.toLowerCase());
          addedTypes += 1;
        }
      }

      setExtractedSetup(null);
      setNotice(
        `Applied project details${addedBuildings ? `, +${addedBuildings} buildings` : ""}${addedTypes ? `, +${addedTypes} floor-plan types` : ""}.`,
      );
      // The refresh is a cache rebuild, not part of the write: the buttons must
      // not sit disabled on it, which is what a "Saving…" that never clears was.
      setBusy(false);
      void router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not apply extracted setup.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadProjectDocuments(fileList: FileList) {
    if (!activeProject || !fileList.length) return;
    const projectId = activeProject.id;
    const files = Array.from(fileList);
    if (tooLarge(files)) {
      setError(`Each uploaded document must be ${MAX_UPLOAD_LABEL} or smaller.`);
      return;
    }
    // The bucket keeps PDFs and images and refuses everything else with a 415.
    // Saying it here is the difference between a sentence he can act on and a
    // storage error he cannot.
    const refused = refusedByVaultType(files);
    if (refused.length) {
      setError(
        refused.length === 1
          ? `The vault keeps PDFs and images. Save “${refused[0]}” as a PDF first.`
          : `${refused.length} files were not stored: the vault keeps PDFs and images. Save them as PDFs first.`,
      );
      return;
    }
    if (!documentGate.current.enter()) {
      setError("Another document upload is already running.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const path = await uploadProjectAsset(projectId, `vault-${docCategory}`, file);
        // The row is what makes the document a document: the upload alone left
        // the file in the bucket and the card empty after a reload.
        await saveNewProjectDocument({
          project_id: projectId,
          name: file.name,
          category: docCategory,
          mime_type: file.type || "application/octet-stream",
          size_bytes: file.size,
          file_path: path,
        });
      }
      setNotice(
        files.length === 1
          ? `Uploaded ${files[0]!.name} to the project vault.`
          : `Uploaded ${files.length} files to the project vault.`,
      );
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload document.");
    } finally {
      documentGate.current.leave();
      setBusy(false);
    }
  }

  async function handleDownloadDocument(doc: ProjectDocument) {
    const url = await signedAssetUrl(doc.file_path);
    if (!url) {
      setError(`Could not load “${doc.name}” from local storage.`);
      return;
    }
    triggerFileDownload(doc.name, url);
  }

  async function handlePreviewDocument(doc: ProjectDocument) {
    const url = await signedAssetUrl(doc.file_path);
    if (!url) return;
    setFloorPlanPreview({ name: doc.name, url });
  }

  async function handleAddBuilding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject) return;
    setError("");
    try {
      const created = await saveNewBuilding(activeProject.id, newBuilding);
      setNewBuilding("");
      setSelectedBuildingId(created.id);
      setNotice(`Building ${created.code} added. Click the master plan to place its pin.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add building.");
    }
  }

  async function handleDeleteBuilding(buildingId: string) {
    setError("");
    try {
      await saveBuildingDelete(buildingId);
      if (selectedBuildingId === buildingId) setSelectedBuildingId("");
      setNotice("Building removed.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove building.");
    }
  }

  // A floor-plan type is a row like any other: removing it has to reach the
  // database, or the next read puts it back.
  async function handleDeleteBuildingType(typeId: string, typeName: string) {
    setError("");
    try {
      await saveBuildingTypeDelete(typeId);
      setNotice(`Removed the ${typeName} floor plan.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove that floor plan.");
    }
  }

  // A brochure page and a document are rows like any other: removing them has to
  // reach the database, or the next read puts them back on screen.
  async function handleDeleteBrochurePage(pageId: string) {
    setError("");
    try {
      const { page, pages, prune } = await saveBrochurePageDelete(pageId);
      // The page is gone from the project and the numbering has closed up. Undo
      // writes the whole set back as it was, so page numbers do not double up, and
      // the image is still there because nothing pruned it yet.
      rememberDelete({
        key: pageId,
        label: `brochure page ${page.page_number}`,
        restore: async () => {
          await saveBrochurePageRestore(page.project_id, pages);
          await router.invalidate();
        },
        prune,
      });
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove that brochure page.");
    }
  }

  async function handleDeleteProjectDocument(docId: string, docName: string) {
    setError("");
    try {
      await saveProjectDocumentDelete(docId);
      setNotice(`Removed ${docName}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove that document.");
    }
  }

  async function handleAddBuildingType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject || !newType.trim()) return;
    setError("");
    try {
      await saveNewBuildingType({
        project_id: activeProject.id,
        name: newType,
        specifications: [
          { floor: "Typical", area: Number(typeArea) || 0, bedrooms: Number(typeBedrooms) || 0 },
        ],
      });
      setNewType("");
      setNotice("Floor-plan type added.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add floor-plan type.");
    }
  }

  async function uploadFloorPlan(type: BuildingType, file: File | undefined) {
    if (!file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isPdf && !isImage) {
      setError("Choose a floor-plan image or PDF file.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        setNotice(`Converting ${type.name} floor-plan PDF…`);
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that floor-plan PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(type.project_id, "floor-plans", assetFile);
      await saveBuildingTypePatch(type.id, { floor_plan_path: path });
      setNotice(`${type.name} floor plan updated.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The floor plan could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  async function previewFloorPlan(type: BuildingType) {
    if (!type.floor_plan_path) return;
    const url = await signedAssetUrl(type.floor_plan_path);
    if (url) setFloorPlanPreview({ name: type.name, url });
  }

  function placeBuildingPin(event: MouseEvent<HTMLDivElement>) {
    if (!activeProject || !selectedBuilding || !masterPlanUrl || !isAdmin) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x =
      Math.round(
        Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)) * 100,
      ) / 100;
    const y =
      Math.round(
        Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100)) * 100,
      ) / 100;
    updateBuilding(selectedBuilding.id, { master_plan_x: x, master_plan_y: y });
    // The pin is under the cursor already; this is the write that makes it survive
    // a reload. Re-reading the workspace here would put the old position back while
    // the write is still in flight.
    persistPin({ id: selectedBuilding.id, code: selectedBuilding.code }, x, y);
  }

  if (!projects.length) {
    return (
      <div className="mx-auto max-w-3xl py-4">
        <PageHeading
          eyebrow="Project setup"
          title="Start with a development"
          description="Add the details, plans, and documents your sales team will use in every offer."
        />
        {isAdmin ? (
          <div className="mt-6">
            <ProjectForm
              open
              onCancel={() => undefined}
              onSubmit={handleCreateProject}
              busy={busy}
            />
          </div>
        ) : (
          <p className="mt-8 border-y border-border py-6 text-sm text-muted-foreground">
            An administrator needs to add the first development.
          </p>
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
        action={
          isAdmin ? (
            <Button
              className="whitespace-nowrap"
              onClick={() => {
                setFormOpen(!formOpen);
                setEditOpen(false);
              }}
              type="button"
              variant={formOpen ? "outline" : "default"}
            >
              <Plus aria-hidden="true" /> {formOpen ? "Close form" : "Add project"}
            </Button>
          ) : undefined
        }
      />

      {formOpen && isAdmin ? (
        <ProjectForm
          open
          onCancel={() => setFormOpen(false)}
          onSubmit={handleCreateProject}
          busy={busy}
        />
      ) : null}
      {error ? <Feedback kind="error">{error}</Feedback> : null}
      {notice ? <Feedback kind="success">{notice}</Feedback> : null}
      <UndoDeleteNotice />

      <div className="grid gap-6 xl:grid-cols-[minmax(230px,0.7fr)_minmax(0,1.8fr)]">
        <section
          aria-label="Project list"
          className="self-start overflow-hidden rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(16,32,26,0.04)]"
        >
          <div className="border-b border-border/80 px-4 py-3 text-xs font-medium text-muted-foreground">
            Developments ({projects.length})
          </div>
          {projects.map((project) => (
            <button
              className={`flex w-full items-start justify-between gap-3 border-b border-border/80 px-4 py-3.5 text-left transition-colors last:border-b-0 hover:bg-muted/60 ${
                activeProject.id === project.id ? "bg-secondary/75" : ""
              }`}
              key={project.id}
              onClick={() => {
                setSelectedId(project.id);
                setSelectedBuildingId("");
                setEditOpen(false);
                setConfirmDeleteProject(false);
                setError("");
                setNotice("");
              }}
              type="button"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{project.name}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {project.location || project.developer_name || "Project setup"}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium capitalize text-muted-foreground">
                <span
                  className={`size-2 rounded-full ${
                    project.status === "active"
                      ? "bg-emerald-500"
                      : project.status === "setup"
                        ? "bg-amber-500"
                        : "bg-slate-400"
                  }`}
                />
                {project.status}
              </span>
            </button>
          ))}
        </section>

        <div className="min-w-0 space-y-6">
          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{activeProject.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {activeProject.developer_name || "Developer not specified"}
                  {activeProject.location ? ` · ${activeProject.location}` : ""} ·{" "}
                  <span className="capitalize">{activeProject.status}</span> · Prices in{" "}
                  {activeProject.currency}
                </p>
              </div>
              {isAdmin ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    className="whitespace-nowrap"
                    onClick={() => {
                      setEditOpen(!editOpen);
                      setConfirmDeleteProject(false);
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />{" "}
                    {editOpen ? "Cancel edit" : "Edit details"}
                  </Button>
                  <Button
                    className="whitespace-nowrap"
                    disabled={busy}
                    onClick={() => void handleDuplicateProject()}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <CopyPlus aria-hidden="true" className="size-3.5" /> Duplicate project
                  </Button>
                  {!confirmDeleteProject ? (
                    <Button
                      className="whitespace-nowrap text-destructive hover:text-destructive"
                      onClick={() => setConfirmDeleteProject(true)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" /> Delete project...
                    </Button>
                  ) : (
                    <DeleteProjectConfirm
                      busy={busy}
                      onCancel={() => setConfirmDeleteProject(false)}
                      onConfirm={() => void handleDeleteProject()}
                      projectName={activeProject.name}
                    />
                  )}
                </div>
              ) : null}
            </div>

            <div className="mb-5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {projectReadiness({
                project: activeProject,
                types: projectTypes,
                // Everything the offer will print, read from the rows the app stores:
                // a price on the unit, a plan for the project, the brochure pages, and
                // the client saved on its dossier.
                units: listUnits().filter((unit) => unit.project_id === activeProject?.id),
                plans: listPaymentPlans().filter((plan) => plan.project_id === activeProject?.id),
                brochurePages: projectPages,
                clients: normaliseClientRecords(
                  (activeProject?.proposal_dossier ??
                    {}) as Parameters<typeof normaliseClientRecords>[0],
                ),
                accessPage,
                unitPlanPage,
                floorPlanPage,
              }).map((step) => (
                <ReadinessStep
                  detail={step.detail}
                  done={step.done}
                  key={step.key}
                  label={step.label}
                />
              ))}
            </div>

            {editOpen && isAdmin ? (
              <ProjectForm
                busy={busy}
                initial={activeProject}
                onCancel={() => setEditOpen(false)}
                onSubmit={handleUpdateProject}
                open
              />
            ) : null}

            <div className="grid gap-3 lg:grid-cols-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/25 p-4">
                <div className="flex items-center gap-3">
                  {logoUrl ? (
                    <img
                      alt={`${activeProject.developer_name || activeProject.name} logo`}
                      className="size-10 rounded-lg border border-border/80 bg-white object-contain p-1"
                      referrerPolicy="no-referrer"
                      src={logoUrl}
                    />
                  ) : (
                    <span
                      className="grid size-10 place-items-center rounded-lg border border-border/70 text-xs font-semibold text-white"
                      style={{ backgroundColor: activeProject.brand_color || "#1A3C34" }}
                    >
                      {(activeProject.developer_name || activeProject.name)
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                  )}
                  <div>
                    <p className="text-sm font-medium">Developer logo (Cover left)</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {activeProject.logo_path ? "Logo ready" : "Monogram fallback"} ·{" "}
                      {activeProject.brand_color || "#1A3C34"}
                    </p>
                  </div>
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    {activeProject.logo_path ? (
                      <Button
                        className="h-8 px-2 text-xs text-muted-foreground"
                        onClick={() => void clearLogo()}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Remove
                      </Button>
                    ) : null}
                    <label className="cursor-pointer">
                      <input
                        accept="image/*,application/pdf"
                        className="sr-only"
                        disabled={busy}
                        onChange={(event) => {
                          void uploadLogo(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                        type="file"
                      />
                      <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
                        <Upload aria-hidden="true" className="size-3.5" /> Dev Logo
                      </span>
                    </label>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/25 p-4">
                <div className="flex items-center gap-3">
                  {projectLogoUrl ? (
                    <img
                      alt={`${activeProject.name} project logo`}
                      className="size-10 rounded-lg border border-border/80 bg-white object-contain p-1"
                      referrerPolicy="no-referrer"
                      src={projectLogoUrl}
                    />
                  ) : (
                    <span
                      className="grid size-10 place-items-center rounded-lg border border-border/70 text-xs font-semibold text-white"
                      style={{ backgroundColor: activeProject.brand_color || "#1A3C34" }}
                    >
                      {activeProject.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div>
                    <p className="text-sm font-medium">Project logo (Cover right)</p>
                    <p className="text-xs text-muted-foreground">
                      {activeProject.project_logo_path
                        ? "Project logo ready"
                        : "Optional project mark"}
                    </p>
                  </div>
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    {activeProject.project_logo_path ? (
                      <Button
                        className="h-8 px-2 text-xs text-muted-foreground"
                        onClick={() => void clearProjectLogo()}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Remove
                      </Button>
                    ) : null}
                    <label className="cursor-pointer">
                      <input
                        accept="image/*,application/pdf"
                        className="sr-only"
                        disabled={busy}
                        onChange={(event) => {
                          void uploadProjectLogo(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                        type="file"
                      />
                      <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
                        <Upload aria-hidden="true" className="size-3.5" /> Project Logo
                      </span>
                    </label>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/25 p-4">
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
                    <FilePlus2 aria-hidden="true" className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-medium">Offer brochure</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {projectPages.length
                        ? `${projectPages.length} custom spreads`
                        : `Studio ${PROPOSAL_SLOTS.length}-spread layout active`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeProject.brochure_pdf_path ? (
                    <Button
                      className="h-8 px-2.5 text-xs whitespace-nowrap"
                      onClick={() => void downloadBrochurePdf()}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Download aria-hidden="true" className="size-3.5" /> PDF
                    </Button>
                  ) : null}
                  {isAdmin ? (
                    <>
                      <label className="cursor-pointer">
                        <input
                          accept="application/pdf,image/*"
                          className="sr-only"
                          disabled={busy}
                          multiple
                          onChange={(event) => {
                            void uploadBrochure(event.target.files, "append");
                            event.target.value = "";
                          }}
                          type="file"
                        />
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted whitespace-nowrap">
                          <Plus aria-hidden="true" className="size-3.5" /> Append
                        </span>
                      </label>
                      <label className="cursor-pointer">
                        <input
                          accept="application/pdf,image/*"
                          className="sr-only"
                          disabled={busy}
                          multiple
                          onChange={(event) => {
                            void uploadBrochure(event.target.files, "replace");
                            event.target.value = "";
                          }}
                          type="file"
                        />
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted whitespace-nowrap">
                          <Upload aria-hidden="true" className="size-3.5" /> Replace
                        </span>
                      </label>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/25 p-4 lg:col-span-3">
                <div className="grid w-full gap-3 sm:grid-cols-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="grid size-8 place-items-center rounded-md bg-primary/10 text-primary">
                        <FileImage aria-hidden="true" className="size-4" />
                      </span>
                      <div>
                        <p className="text-sm font-medium">
                          Unnumbered master plan (Spread 06 · Access)
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {activeProject.unnumbered_master_plan_path
                            ? "Clean unnumbered plan ready"
                            : "Upload plan without building numbers"}
                        </p>
                      </div>
                    </div>
                    {isAdmin ? (
                      <div className="flex items-center gap-2">
                        {activeProject.unnumbered_master_plan_path ? (
                          <Button
                            className="h-8 px-2 text-xs text-muted-foreground"
                            onClick={() => void clearUnnumberedMasterPlan()}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Remove
                          </Button>
                        ) : null}
                        <label className="cursor-pointer">
                          <input
                            accept="image/*,application/pdf"
                            className="sr-only"
                            disabled={busy}
                            onChange={(event) => {
                              void uploadUnnumberedMasterPlan(event.target.files?.[0]);
                              event.target.value = "";
                            }}
                            type="file"
                          />
                          <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
                            <Upload aria-hidden="true" className="size-3.5" /> Upload
                          </span>
                        </label>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="grid size-8 place-items-center rounded-md bg-primary/10 text-primary">
                        <MapPin aria-hidden="true" className="size-4" />
                      </span>
                      <div>
                        <p className="text-sm font-medium">
                          Numbered master plan (Spread 18 · Unit pin)
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {activeProject.master_plan_path
                            ? "Numbered site plan ready for pins"
                            : "Upload numbered plan for unit callouts"}
                        </p>
                      </div>
                    </div>
                    {isAdmin ? (
                      <div className="flex items-center gap-2">
                        {activeProject.master_plan_path ? (
                          <Button
                            className="h-8 px-2 text-xs text-muted-foreground"
                            onClick={() => void clearMasterPlan()}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Remove
                          </Button>
                        ) : null}
                        <label className="cursor-pointer">
                          <input
                            accept="image/*,application/pdf"
                            className="sr-only"
                            disabled={busy}
                            onChange={(event) => {
                              void uploadMasterPlan(event.target.files?.[0]);
                              event.target.value = "";
                            }}
                            type="file"
                          />
                          <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
                            <Upload aria-hidden="true" className="size-3.5" /> Upload
                          </span>
                        </label>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {isAdmin ? (
              <div className="mt-5 space-y-4 rounded-xl border border-primary/25 bg-primary/5 p-4 sm:p-5">
                {aiConfigured === false ? (
                  <div className="rounded-lg border border-amber-400/50 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                    <span className="font-semibold">AI is not connected.</span> The server has no
                    OPENROUTER_API_KEY, so extraction cannot run.{" "}
                    <Link className="underline underline-offset-2" to="/app/settings">
                      Open AI settings
                    </Link>
                  </div>
                ) : null}
                {aiPanelError ? (
                  <div
                    className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                    role="alert"
                  >
                    {aiPanelError}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Sparkles aria-hidden="true" className="size-4 text-primary" />
                      AI Brochure & Fact-Sheet Extractor
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Drop a brochure PDF, site fact-sheet image, or paste notes to extract
                      developer info, legal disclaimer, buildings, and floor-plan types.
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <UploadDropzone
                    accept="application/pdf,image/*,text/plain,.txt,.md"
                    disabled={aiExtractBusy || busy || aiConfigured === false}
                    hint="PDF brochure, fact-sheet image, or text document"
                    onFiles={(files) => {
                      if (files[0]) void handleAiExtractProject({ file: files[0] });
                    }}
                    title={
                      aiExtractBusy ? "Extracting project details…" : "Drop file for AI analysis"
                    }
                  />
                  <div className="flex flex-col gap-2">
                    <Textarea
                      className="min-h-24 flex-1 bg-card text-xs"
                      onChange={(event) => setAiSourceText(event.target.value)}
                      placeholder="Or paste brochure overview, developer contact details, building codes, or unit type specs..."
                      value={aiSourceText}
                    />
                    <div className="flex justify-end">
                      <Button
                        className="h-8 text-xs whitespace-nowrap"
                        disabled={aiExtractBusy || !aiSourceText.trim() || aiConfigured === false}
                        onClick={() => void handleAiExtractProject({ text: aiSourceText })}
                        size="sm"
                        type="button"
                      >
                        <Sparkles aria-hidden="true" className="size-3.5" />
                        {aiExtractBusy ? "Analyzing…" : "Extract from text"}
                      </Button>
                    </div>
                  </div>
                </div>

                {extractedSetup ? (
                  <div className="space-y-3 rounded-lg border border-border bg-card p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-foreground">Extracted project setup</p>
                      <div className="flex items-center gap-2">
                        <Button
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setExtractedSetup(null)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Dismiss
                        </Button>
                        <Button
                          className="h-7 px-3 text-xs"
                          disabled={busy}
                          onClick={() => void applyExtractedProjectSetup()}
                          size="sm"
                          type="button"
                        >
                          Apply to {activeProject.name}
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      {(() => {
                        // Apply rewrites the project itself, so show the change
                        // field by field before it happens: a mangled name or a
                        // location that lost the development's own name has to be
                        // visible here, not discovered afterwards.
                        const changes = projectSetupChanges(activeProject, extractedSetup);
                        if (!changes.length) {
                          return (
                            <p className="text-muted-foreground">
                              Nothing here would change the project&rsquo;s own fields.
                            </p>
                          );
                        }
                        return (
                          <>
                            <p className="font-medium text-foreground">This will change:</p>
                            {changes.map((change) => (
                              <p className="text-muted-foreground" key={change.label}>
                                <strong className="text-foreground">{change.label}:</strong>{" "}
                                <span className="line-through">{change.before || "empty"}</span>
                                {" → "}
                                <span className="text-foreground">{change.after}</span>
                              </p>
                            ))}
                          </>
                        );
                      })()}
                    </div>
                    {extractedSetup.buildings?.length ? (
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Buildings:</strong>{" "}
                        {extractedSetup.buildings.join(", ")}
                      </p>
                    ) : null}
                    {extractedSetup.buildingTypes?.length ? (
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Floor-plan types:</strong>{" "}
                        {extractedSetup.buildingTypes
                          .map((t) => `${t.name} (${t.area} m², ${t.bedrooms} bd)`)
                          .join(" · ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Master plan & buildings</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isAdmin
                    ? "Select a building on the right, then click the site plan to place its pin."
                    : "Pinned buildings and assigned floor-plan types."}
                </p>
              </div>
              {isAdmin ? (
                <form className="flex gap-2" onSubmit={(event) => void handleAddBuilding(event)}>
                  <Input
                    aria-label="Building code"
                    className="w-36"
                    onChange={(event) => setNewBuilding(event.target.value)}
                    placeholder="Building code"
                    value={newBuilding}
                  />
                  <Button
                    aria-label="Add building"
                    disabled={!newBuilding.trim()}
                    size="icon"
                    type="submit"
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                </form>
              ) : null}
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(240px,0.65fr)]">
              <div className="overflow-hidden rounded-xl border border-border/80 bg-muted">
                {masterPlanUrl ? (
                  <div
                    className={`relative ${isAdmin && selectedBuilding ? "cursor-crosshair" : ""}`}
                    onClick={(event) => void placeBuildingPin(event)}
                  >
                    <img
                      alt={`${activeProject.name} master plan`}
                      className="block h-auto w-full"
                      referrerPolicy="no-referrer"
                      src={masterPlanUrl}
                    />
                    {projectBuildings.map((building) =>
                      building.master_plan_x !== null && building.master_plan_y !== null ? (
                        <button
                          aria-label={`Building ${building.code}`}
                          className={`absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-background text-[11px] font-bold shadow-md transition-transform ${
                            building.id === selectedBuildingId
                              ? "scale-110 bg-accent text-accent-foreground"
                              : "bg-primary text-primary-foreground"
                          }`}
                          key={building.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedBuildingId(building.id);
                          }}
                          style={{
                            left: `${building.master_plan_x}%`,
                            top: `${building.master_plan_y}%`,
                          }}
                          type="button"
                        >
                          {building.code}
                        </button>
                      ) : null,
                    )}
                    {isAdmin && !selectedBuilding && projectBuildings.length ? (
                      <span className="absolute bottom-3 left-3 rounded-lg border border-border/80 bg-card/95 px-3 py-1.5 text-xs text-foreground shadow-sm backdrop-blur">
                        Select a building to place or move its pin
                      </span>
                    ) : null}
                  </div>
                ) : activeProject?.master_plan_path ? (
                  // The plan is saved; the preview is still being signed, or the
                  // signed link was refused. Saying "No master plan uploaded" here
                  // reads as a failed upload, so name the real state.
                  <div className="grid aspect-[4/3] place-items-center p-6 text-center">
                    <div>
                      <MapPin aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                      <p className="mt-3 text-sm font-medium">Master plan saved</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {masterPlanPreviewFailed
                          ? "The file is stored, but its preview could not be opened. Re-upload it if this stays."
                          : "Preparing the preview. It appears here in a moment."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid aspect-[4/3] place-items-center p-6 text-center">
                    <div>
                      <MapPin aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                      <p className="mt-3 text-sm font-medium">No master plan uploaded</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Add a plan image above to place building pins.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {projectBuildings.length ? (
                  projectBuildings.map((building) => (
                    <div
                      className={`rounded-xl border p-3.5 transition-colors ${
                        selectedBuildingId === building.id
                          ? "border-primary bg-secondary/60"
                          : "border-border/80 bg-muted/20"
                      }`}
                      key={building.id}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          className="font-medium text-left hover:underline"
                          onClick={() => setSelectedBuildingId(building.id)}
                          type="button"
                        >
                          Building {building.code}
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {building.master_plan_x === null ? "Pin needed" : "Pinned"}
                          </span>
                          {isAdmin ? (
                            confirmBuildingId === building.id ? (
                              <span className="flex items-center gap-1.5">
                                <input
                                  aria-label={`Type ${building.code} to remove the building`}
                                  className="h-7 w-24 rounded border border-border bg-background px-1.5 text-xs"
                                  onChange={(event) => setBuildingNameTyped(event.target.value)}
                                  placeholder={building.code}
                                  value={buildingNameTyped}
                                />
                                <button
                                  aria-label={`Remove building ${building.code} permanently`}
                                  className="text-xs text-destructive disabled:opacity-50"
                                  disabled={!deleteNameMatches(buildingNameTyped, building.code)}
                                  onClick={() => {
                                    setConfirmBuildingId("");
                                    setBuildingNameTyped("");
                                    void handleDeleteBuilding(building.id);
                                  }}
                                  type="button"
                                >
                                  Remove
                                </button>
                                <button
                                  className="text-xs text-muted-foreground"
                                  onClick={() => {
                                    setConfirmBuildingId("");
                                    setBuildingNameTyped("");
                                  }}
                                  type="button"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                aria-label={`Remove building ${building.code}`}
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                  setConfirmBuildingId(building.id);
                                  setBuildingNameTyped("");
                                }}
                                title="Delete building: type its code to confirm"
                                type="button"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )
                          ) : null}
                        </div>
                      </div>
                      <Select
                        disabled={!isAdmin}
                        onValueChange={(value) => {
                          void assignFloorPlanType(building.id, value === "none" ? null : value);
                        }}
                        value={building.building_type_id ?? "none"}
                      >
                        <SelectTrigger
                          aria-label={`Floor plan type for building ${building.code}`}
                          className="mt-3 h-8 bg-card text-xs"
                        >
                          <SelectValue placeholder="Choose floor-plan type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No type selected</SelectItem>
                          {projectTypes.map((type) => (
                            <SelectItem key={type.id} value={type.id}>
                              {type.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))
                ) : (
                  <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    Add a building to place its pin.
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Floor-plan types</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  A building links its units to a reusable floor plan and typical specifications.
                </p>
              </div>
            </div>
            {isAdmin ? (
              <div className="space-y-4">
                <form
                  className="grid gap-2 sm:grid-cols-[1fr_120px_120px_auto]"
                  onSubmit={(event) => void handleAddBuildingType(event)}
                >
                  <Input
                    aria-label="Building type name"
                    onChange={(event) => setNewType(event.target.value)}
                    placeholder="Type name, e.g. 2-bedroom"
                    value={newType}
                  />
                  <Input
                    aria-label="Typical area in square metres"
                    min="0"
                    onChange={(event) => setTypeArea(event.target.value)}
                    placeholder="Area m²"
                    type="number"
                    value={typeArea}
                  />
                  <Input
                    aria-label="Bedroom count"
                    min="0"
                    onChange={(event) => setTypeBedrooms(event.target.value)}
                    placeholder="Bedrooms"
                    type="number"
                    value={typeBedrooms}
                  />
                  <Button className="whitespace-nowrap" disabled={!newType.trim()} type="submit">
                    Add type
                  </Button>
                </form>
                <UploadDropzone
                  accept="image/*,application/pdf"
                  disabled={busy}
                  hint="Multi-file images or multi-page PDF automatically create and attach each floor-plan type"
                  multiple
                  onFiles={(files) => void bulkUploadFloorPlans(files)}
                  title="Bulk upload floor-plan drawings"
                />
              </div>
            ) : null}

            {projectTypes.length ? (
              <div className="mt-4 divide-y divide-border/80 border-t border-border/80">
                {projectTypes.map((type) => {
                  const spec = type.specifications[0];
                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      key={type.id}
                    >
                      <div>
                        <p className="font-medium">{type.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                          {spec ? `${spec.area} m² · ${spec.bedrooms} bd · ` : ""}
                          {type.floor_plan_path ? "Floor plan ready" : "No floor-plan image"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {type.floor_plan_path ? (
                          <Button
                            className="h-8 text-xs whitespace-nowrap"
                            onClick={() => void previewFloorPlan(type)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <Eye aria-hidden="true" className="size-3.5" /> Preview
                          </Button>
                        ) : null}
                        {isAdmin ? (
                          <>
                            <label className="cursor-pointer">
                              <input
                                accept="image/*,application/pdf"
                                className="sr-only"
                                disabled={busy}
                                onChange={(event) => {
                                  void uploadFloorPlan(type, event.target.files?.[0]);
                                  event.target.value = "";
                                }}
                                type="file"
                              />
                              <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
                                <Upload aria-hidden="true" className="size-3.5" /> Upload plan
                              </span>
                            </label>
                            <Button
                              aria-label={`Delete ${type.name}`}
                              className="size-8 text-muted-foreground hover:text-destructive"
                              onClick={() => void handleDeleteBuildingType(type.id, type.name)}
                              size="icon"
                              type="button"
                              variant="ghost"
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Brochure pages</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose each page’s category, reorder sheets, and include pages in client PDFs.
                </p>
              </div>
            </div>
            {isAdmin ? (
              <UploadDropzone
                accept="application/pdf,image/*"
                className="mb-5"
                disabled={busy}
                hint="Drop multi-page PDFs or page images here to append to your brochure"
                multiple
                onFiles={(files) => void uploadBrochure(files, "append")}
                title="Drop brochure PDF or images to append"
              />
            ) : null}
            {projectPages.length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {projectPages.map((page, pageIndex) => {
                  const thumbUrl = brochureUrls[page.id];
                  return (
                    <div
                      className="rounded-xl border border-border/80 bg-muted/20 p-3"
                      key={page.id}
                    >
                      <div className="aspect-[4/3] overflow-hidden rounded-lg border border-border/80 bg-muted">
                        {thumbUrl ? (
                          <img
                            alt={`Brochure page ${page.page_number}`}
                            className="h-full w-full object-contain"
                            referrerPolicy="no-referrer"
                            src={thumbUrl}
                          />
                        ) : (
                          <div className="grid h-full place-items-center text-xs text-muted-foreground">
                            Page {page.page_number}
                          </div>
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium tabular-nums">
                          Page {page.page_number}
                        </span>
                        {isAdmin ? (
                          <div className="flex items-center gap-1">
                            <button
                              aria-label={`Move brochure page ${page.page_number} earlier`}
                              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              disabled={pageIndex === 0}
                              onClick={() => {
                                reorderBrochurePage(page.id, "up");
                                void router.invalidate();
                              }}
                              title="Move earlier"
                              type="button"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              aria-label={`Move brochure page ${page.page_number} later`}
                              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              disabled={pageIndex === projectPages.length - 1}
                              onClick={() => {
                                reorderBrochurePage(page.id, "down");
                                void router.invalidate();
                              }}
                              title="Move later"
                              type="button"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                            <button
                              aria-label={`Remove brochure page ${page.page_number}`}
                              className="p-1 text-muted-foreground hover:text-destructive"
                              onClick={() => void handleDeleteBrochurePage(page.id)}
                              title="Delete page"
                              type="button"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-col items-start gap-2">
                        <Select
                          disabled={!isAdmin}
                          onValueChange={(value) => {
                            const nextSlot =
                              value === "unassigned" ? null : (value as StaticSlotKey);
                            updateBrochurePage(page.id, {
                              slot_key: nextSlot,
                              ...(nextSlot === "branded_apartments"
                                ? { use_studio_layout: true }
                                : {}),
                            });
                            void router.invalidate();
                          }}
                          value={page.slot_key ?? "unassigned"}
                        >
                          <SelectTrigger
                            aria-label={`Proposal page for brochure page ${page.page_number}`}
                            className="h-8 w-full min-w-0 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Not in offer</SelectItem>
                            {STATIC_SLOT_ORDER.map((key) => (
                              <SelectItem key={key} value={key}>
                                {slotTitle(key)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            checked={page.include_in_offer}
                            disabled={!isAdmin}
                            onChange={(event) => {
                              updateBrochurePage(page.id, {
                                include_in_offer: event.target.checked,
                              });
                              void router.invalidate();
                            }}
                            type="checkbox"
                          />
                          Include
                        </label>
                      </div>
                      {page.include_in_offer ? (
                        <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <input
                            checked={Boolean(page.use_studio_layout)}
                            disabled={!isAdmin}
                            onChange={(event) => {
                              updateBrochurePage(page.id, {
                                use_studio_layout: event.target.checked,
                              });
                              void router.invalidate();
                            }}
                            type="checkbox"
                          />
                          Use fixed Studio spread instead of raw image
                          {page.slot_key === "branded_apartments"
                            ? " (recommended for Spread 22)"
                            : ""}
                        </label>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="border-y border-border py-6 text-sm text-muted-foreground">
                No brochure pages have been prepared yet. Upload a PDF brochure or page images
                above, or customize the built-in 23-page Studio Dossier below.
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
              <Button
                disabled={busy || !projectPages.length}
                onClick={() => void rereadBrochureText()}
                size="sm"
                type="button"
                variant="outline"
              >
                Read the brochure&apos;s text again
              </Button>
              <p className="text-xs text-muted-foreground">
                Reads the brochure this project already stores and fills the spreads that have no
                copy of their own from it. It writes no page, no image and no field you have
                filled.
              </p>
            </div>
          </section>

          {dossierDraft ? (
            <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">23-page proposal dossier studio</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Configure every two-page spread (Cover, Tagline, Landmarks, Page 6 Access, Page
                    7 Named Hotel Brand, Clubhouse, Interiors, fixed Page 22 Branded Apartments
                    &amp; Page 23 Developer Track Record).
                  </p>
                </div>
                <Button
                  className="whitespace-nowrap"
                  onClick={() => setDossierOpen((prev) => !prev)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {dossierOpen ? "Hide spread editor" : "Edit 23-page content"}
                </Button>
              </div>

              <div className="mt-4 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                {PROPOSAL_SLOTS.map((slot) => (
                  <div
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-1.5 text-xs"
                    key={slot.key}
                  >
                    <span className="truncate font-medium">
                      {String(slot.slot).padStart(2, "0")} · {slot.title}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        slot.kind === "generated"
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {slot.kind === "generated" ? "Per offer" : "Static"}
                    </span>
                  </div>
                ))}
              </div>

              {isAdmin ? (
                <form
                  className="mt-6 border-t border-border/80 pt-6"
                  onSubmit={(e) =>
                    void handleSaveDossier(e, "Standard extra costs saved for this project.")
                  }
                >
                  <StandardExtraCostsPanel
                    currency={activeProject.currency}
                    onChange={(next) =>
                      setDossierDraft((current) =>
                        current ? { ...current, standard_extra_costs: next } : current,
                      )
                    }
                    saving={busy}
                    value={dossierDraft.standard_extra_costs ?? []}
                  />
                  <FinancialPolicyPanel
                    currency={activeProject.currency}
                    onChange={(next) =>
                      setDossierDraft((current) =>
                        current ? { ...current, financial_policy: next } : current,
                      )
                    }
                    value={readFinancialPolicy(dossierDraft) ?? UNSET_FINANCIAL_POLICY}
                  />
                </form>
              ) : null}

              {dossierOpen ? (
                <form
                  className="mt-6 space-y-6 border-t border-border/80 pt-6"
                  onSubmit={(e) => void handleSaveDossier(e)}
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="01 · Developer hotline">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, hotline: e.target.value })
                        }
                        value={dossierDraft.hotline}
                      />
                    </Field>
                    <Field label="01 · Developer website">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, website: e.target.value })
                        }
                        value={dossierDraft.website}
                      />
                    </Field>
                    <Field label="02 · Project tagline">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, tagline: e.target.value })
                        }
                        value={dossierDraft.tagline}
                      />
                    </Field>
                    <Field label="02 · Tagline subtitle">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, tagline_subtitle: e.target.value })
                        }
                        value={dossierDraft.tagline_subtitle}
                      />
                    </Field>
                    <Field className="sm:col-span-2" label="03 · Project overview text">
                      <Textarea
                        className="min-h-20"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, overview_text: e.target.value })
                        }
                        value={dossierDraft.overview_text}
                      />
                    </Field>
                    <Field className="sm:col-span-2" label="04 · Location & connectivity narrative">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, location_text: e.target.value })
                        }
                        value={dossierDraft.location_text}
                      />
                    </Field>
                    <Field label="06 · Neighboring development (Access)">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            neighboring_development: e.target.value,
                          })
                        }
                        value={dossierDraft.neighboring_development}
                      />
                    </Field>
                    <Field label="06 · Number of entry points">
                      <Input
                        disabled={!isAdmin}
                        min={1}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            entry_points_count: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        type="number"
                        value={String(dossierDraft.entry_points_count)}
                      />
                    </Field>
                    <Field className="sm:col-span-2" label="06 · Entry roads (one per line)">
                      <Textarea
                        className="min-h-20"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            access_roads: e.target.value.split("\n"),
                          })
                        }
                        value={dossierDraft.access_roads.join("\n")}
                      />
                    </Field>
                    <Field label="07 · Named hotel brand (replaces 'world-famous')">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, hotel_brand: e.target.value })
                        }
                        placeholder="e.g. Fairmont / Four Seasons / Vespera Grand"
                        value={dossierDraft.hotel_brand}
                      />
                    </Field>
                    <Field label="07 · Hotel rooms count">
                      <Input
                        disabled={!isAdmin}
                        min={0}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            hotel_rooms: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        type="number"
                        value={dossierDraft.hotel_rooms ?? ""}
                      />
                    </Field>
                    <Field className="sm:col-span-2" label="07 · Retail outlets summary">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, retail_outlets: e.target.value })
                        }
                        value={dossierDraft.retail_outlets}
                      />
                    </Field>
                    <Field label="08 · Business park">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, business_park_text: e.target.value })
                        }
                        value={dossierDraft.business_park_text}
                      />
                    </Field>
                    <Field label="08 · Food & beverage outlets">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, fb_outlets: e.target.value })
                        }
                        value={dossierDraft.fb_outlets}
                      />
                    </Field>
                    <Field label="09 · Entertainment area">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            entertainment_area_text: e.target.value,
                          })
                        }
                        value={dossierDraft.entertainment_area_text}
                      />
                    </Field>
                    <Field label="09 · Entertainment outlets">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            entertainment_outlets: e.target.value,
                          })
                        }
                        value={dossierDraft.entertainment_outlets}
                      />
                    </Field>
                    <Field label="10 · Residential clubhouse">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, clubhouse_text: e.target.value })
                        }
                        value={dossierDraft.clubhouse_text}
                      />
                    </Field>
                    <Field label="11 · Pools & gym">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, pools_gym_text: e.target.value })
                        }
                        value={dossierDraft.pools_gym_text}
                      />
                    </Field>
                    <Field label="12 · Lounges & coworking">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            lounges_coworking_text: e.target.value,
                          })
                        }
                        value={dossierDraft.lounges_coworking_text}
                      />
                    </Field>
                    <Field label="13 · Clubhouse restaurants & cafés">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            restaurants_cafes_text: e.target.value,
                          })
                        }
                        value={dossierDraft.restaurants_cafes_text}
                      />
                    </Field>
                    <Field label="14 · Residential apartments caption">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            apartments_render_caption: e.target.value,
                          })
                        }
                        value={dossierDraft.apartments_render_caption}
                      />
                    </Field>
                    <Field label="15 · Building front-view caption">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            building_render_caption: e.target.value,
                          })
                        }
                        value={dossierDraft.building_render_caption}
                      />
                    </Field>
                    <Field label="16 · Interior intro">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, interior_intro_text: e.target.value })
                        }
                        value={dossierDraft.interior_intro_text}
                      />
                    </Field>
                    <Field label="17 · Interior features">
                      <Textarea
                        className="min-h-16"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            interior_features_text: e.target.value,
                          })
                        }
                        value={dossierDraft.interior_features_text}
                      />
                    </Field>
                    <Field label="22 · Branded apartments title (fixed spread)">
                      <Input
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            branded_apartments_title: e.target.value,
                          })
                        }
                        value={dossierDraft.branded_apartments_title}
                      />
                    </Field>
                    <Field label="22 · Branded apartments image">
                      <div className="flex items-center gap-2">
                        <label className="cursor-pointer">
                          <input
                            accept="image/*,application/pdf"
                            className="sr-only"
                            disabled={!isAdmin || busy}
                            onChange={(e) => {
                              void uploadDossierSlotImage(
                                "branded_apartments_image_path",
                                e.target.files?.[0],
                              );
                              e.target.value = "";
                            }}
                            type="file"
                          />
                          <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-muted">
                            <Upload aria-hidden="true" className="size-3.5" />
                            {dossierDraft.branded_apartments_image_path
                              ? "Replace render"
                              : "Upload render"}
                          </span>
                        </label>
                      </div>
                    </Field>
                    <Field
                      className="sm:col-span-2"
                      label="22 · Branded apartments narrative (fixed, no duplicates)"
                    >
                      <Textarea
                        className="min-h-20"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({
                            ...dossierDraft,
                            branded_apartments_text: e.target.value,
                          })
                        }
                        value={dossierDraft.branded_apartments_text}
                      />
                    </Field>
                    <Field
                      className="sm:col-span-2"
                      label="23 · Developer history & track record summary"
                    >
                      <Textarea
                        className="min-h-20"
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setDossierDraft({ ...dossierDraft, developer_history: e.target.value })
                        }
                        value={dossierDraft.developer_history}
                      />
                    </Field>
                  </div>
                  {isAdmin ? (
                    <div className="flex justify-end">
                      <Button disabled={busy} type="submit">
                        {busy ? "Saving…" : "Save 23-page dossier content"}
                      </Button>
                    </div>
                  ) : null}
                </form>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Project documents vault</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Store specification sheets, reservation contracts, price lists, CAD/PDF files, or
                  any supporting project documents locally.
                </p>
              </div>
              {isAdmin ? (
                <Select
                  onValueChange={(value) => setDocCategory(value as ProjectDocumentCategory)}
                  value={docCategory}
                >
                  <SelectTrigger aria-label="Document category" className="h-9 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="spec_sheet">Spec sheet</SelectItem>
                    <SelectItem value="contract">Contract / Form</SelectItem>
                    <SelectItem value="price_list">Price list</SelectItem>
                    <SelectItem value="brochure">Brochure</SelectItem>
                    <SelectItem value="master_plan">Master plan</SelectItem>
                    <SelectItem value="floor_plan">Floor plan</SelectItem>
                    <SelectItem value="other">Other document</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
            </div>

            {isAdmin ? (
              <UploadDropzone
                accept="*/*"
                className="mb-4"
                disabled={busy}
                hint={VAULT_TYPE_HINT}
                multiple
                onFiles={(files) => void uploadProjectDocuments(files)}
                title="Drop any project file to store in vault"
              />
            ) : null}

            {projectDocs.length ? (
              <div className="divide-y divide-border/80 border-t border-border/80">
                {projectDocs.map((doc) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    key={doc.id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <FileText aria-hidden="true" className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{doc.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {formatDocCategory(doc.category)} · {formatFileSize(doc.size_bytes)} ·{" "}
                          {formatDate(doc.created_at)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {doc.mime_type.startsWith("image/") ? (
                        <Button
                          className="h-8 px-2.5 text-xs"
                          onClick={() => void handlePreviewDocument(doc)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          <Eye aria-hidden="true" className="size-3.5" /> Preview
                        </Button>
                      ) : null}
                      <Button
                        className="h-8 px-2.5 text-xs"
                        onClick={() => void handleDownloadDocument(doc)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <Download aria-hidden="true" className="size-3.5" /> Download
                      </Button>
                      {isAdmin ? (
                        <Button
                          aria-label={`Delete ${doc.name}`}
                          className="size-8 text-muted-foreground hover:text-destructive"
                          onClick={() => void handleDeleteProjectDocument(doc.id, doc.name)}
                          size="icon"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="border-t border-border/80 pt-4 text-sm text-muted-foreground">
                No documents saved in the vault yet.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
            <h2 className="text-xl font-semibold">Offer details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <p className="text-sm">
                <span className="text-muted-foreground">Developer contact</span>
                <br />
                {activeProject.developer_email || activeProject.developer_phone
                  ? `${activeProject.developer_email}${
                      activeProject.developer_email && activeProject.developer_phone ? " · " : ""
                    }${activeProject.developer_phone}`
                  : "Not added"}
              </p>
              <p className="text-sm">
                <span className="text-muted-foreground">Legal disclaimer</span>
                <br />
                {activeProject.disclaimer ||
                  "Add legal wording in project details before issuing offers."}
              </p>
            </div>
            <p className="mt-3 text-xs text-muted-foreground tabular-nums">
              Updated {formatDate(activeProject.updated_at)}
            </p>
          </section>
        </div>
      </div>

      {floorPlanPreview ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setFloorPlanPreview(null)}
          role="dialog"
        >
          <div
            className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-border/80 pb-3">
              <h3 className="text-lg font-semibold">{floorPlanPreview.name} · Floor plan</h3>
              <Button
                onClick={() => setFloorPlanPreview(null)}
                size="icon"
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <img
              alt={`${floorPlanPreview.name} floor plan`}
              className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
              referrerPolicy="no-referrer"
              src={floorPlanPreview.url}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReadinessStep({ label, detail, done }: { label: string; detail: string; done: boolean }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-muted/20 p-3">
      {done ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-600" />
      ) : (
        <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600" />
      )}
      <div className="min-w-0">
        {/* These two lines used to truncate, so at 1280px a step read "Unnumbered p…" and
            "Page 6 unnum…" and the one thing the card exists to tell you was cut off. */}
        <p className="text-xs font-semibold leading-snug text-foreground">{label}</p>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground tabular-nums">{detail}</p>
      </div>
    </div>
  );
}

const BRAND_COLOR_SWATCHES = ["#1A3C34", "#1E3A5F", "#4A2545", "#2D3748", "#7C2D12", "#0F766E"];

function ProjectForm({
  open,
  onCancel,
  onSubmit,
  busy,
  initial,
}: {
  open: boolean;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  initial?: Project;
}) {
  const [brandColor, setBrandColor] = useState(initial?.brand_color || "#1A3C34");

  useEffect(() => {
    setBrandColor(initial?.brand_color || "#1A3C34");
  }, [initial?.id, initial?.brand_color]);

  if (!open) return null;
  return (
    <form
      className="mb-6 grid gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:grid-cols-2 sm:p-6"
      onSubmit={onSubmit}
    >
      <div className="sm:col-span-2">
        <h2 className="font-semibold">{initial ? "Edit development" : "New development"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          These details are saved with every offer created from this project.
        </p>
      </div>
      <Field label="Project name">
        <Input
          autoFocus
          defaultValue={initial?.name ?? ""}
          name="name"
          placeholder="Project name"
          required
        />
      </Field>
      <Field label="Developer name">
        <Input
          defaultValue={initial?.developer_name ?? ""}
          name="developer_name"
          placeholder="Developer"
        />
      </Field>
      <Field label="Location">
        <Input
          defaultValue={initial?.location ?? ""}
          name="location"
          placeholder="City, district"
        />
      </Field>
      <Field label="Offer currency">
        <Input defaultValue={initial?.currency ?? "USD"} maxLength={3} name="currency" required />
      </Field>
      {initial ? (
        <Field label="Status">
          <Select defaultValue={initial.status} name="status">
            <SelectTrigger aria-label="Project status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="setup">Setup</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="field-brand-color">Offer brand color</Label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Offer brand color picker"
            className="h-9 w-11 cursor-pointer rounded-md border border-input bg-background p-1"
            name="brand_color"
            onChange={(event) => setBrandColor(event.target.value.toUpperCase())}
            type="color"
            value={brandColor}
          />
          <div className="flex items-center gap-1.5">
            {BRAND_COLOR_SWATCHES.map((swatch) => (
              <button
                aria-label={`Use brand color ${swatch}`}
                className={`size-6 rounded-full border transition-transform ${
                  brandColor.toUpperCase() === swatch
                    ? "scale-110 border-foreground ring-2 ring-ring"
                    : "border-border"
                }`}
                key={swatch}
                onClick={() => setBrandColor(swatch)}
                style={{ backgroundColor: swatch }}
                type="button"
              />
            ))}
          </div>
          <span className="ml-auto text-xs font-mono text-muted-foreground tabular-nums">
            {brandColor}
          </span>
        </div>
      </div>
      <Field label="Developer email">
        <Input
          defaultValue={initial?.developer_email ?? ""}
          name="developer_email"
          placeholder="sales@developer.com"
          type="email"
        />
      </Field>
      <Field label="Developer phone">
        <Input
          defaultValue={initial?.developer_phone ?? ""}
          name="developer_phone"
          placeholder="+1 555 0100"
          type="tel"
        />
      </Field>
      <Field className="sm:col-span-2" label="Legal disclaimer">
        <Textarea
          className="min-h-20"
          defaultValue={initial?.disclaimer ?? ""}
          name="disclaimer"
          placeholder="Prices, availability, and terms are subject to confirmation…"
        />
      </Field>
      {initial ? (
        <Field className="sm:col-span-2" label="Ready to send">
          <label className="flex items-start gap-2 text-sm text-muted-foreground">
            <input
              className="mt-0.5 size-4"
              defaultChecked={initial.ready_to_send ?? false}
              name="ready_to_send"
              type="checkbox"
              value="true"
            />
            <span>
              This project is ready to send: from now on an offer needs the legal disclaimer and the
              building’s pin on the master plan before it can be created.
            </span>
          </label>
        </Field>
      ) : null}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button className="whitespace-nowrap" onClick={onCancel} type="button" variant="outline">
          Cancel
        </Button>
        <Button className="whitespace-nowrap" disabled={busy} type="submit">
          {busy ? "Saving…" : initial ? "Save changes" : "Create project"}
        </Button>
      </div>
    </form>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-primary">{eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl text-balance sm:text-5xl">{title}</h1>
        <p className="mt-3 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className={`space-y-2 ${className}`}>
      <Label htmlFor={id}>{label}</Label>
      {React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}
    </div>
  );
}

function Feedback({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return (
    <p
      className={`rounded-xl border px-4 py-3 text-sm ${
        kind === "error"
          ? "border-destructive/30 bg-destructive/5 text-destructive"
          : "border-primary/25 bg-primary/5 text-primary"
      }`}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

function triggerFileDownload(filename: string, url: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDocCategory(category: ProjectDocumentCategory): string {
  return category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
