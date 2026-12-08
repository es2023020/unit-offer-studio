import * as React from "react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";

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
import { UploadDropzone } from "@/components/upload-dropzone";
import { UnitPriceFields } from "@/components/unit-price-fields";
import { Textarea } from "@/components/ui/textarea";
import { Toasts } from "@/components/ui/toasts";
import { useCurrentRole } from "@/hooks/use-current-role";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";
import { holdSummary, readUnitHold } from "@/lib/unit-hold";
import { ALL_PROJECTS, isAllProjects, unitsInScope } from "@/lib/unit-scope";
import { objectsToCsvDocument, parseSpreadsheetFile, parseSpreadsheetWorkbook } from "@/lib/csv";
import {
  deleteRow,
  deleteRows,
  hasServerSession,
  importUnitsFromSheet,
  persistRows,
  updateRow,
} from "@/lib/workspace-write";
import {
  saveNewBuilding,
  saveNewBuildingType,
  saveNewProject,
  saveNewUnits,
  saveBulkUnitEdit,
  saveUnitDelete,
  saveUnitHold,
  saveUnitPatch,
  saveUnitRestore,
} from "@/lib/workspace-actions";
import {
  mappingForHeaders,
  readRememberedImportMapping,
  withRememberedImportMapping,
} from "@/lib/unit-import-mapping-memory";
import { saveProjectPatch } from "@/lib/workspace-actions";
import { UndoDeleteNotice } from "@/components/undo-delete-notice";
import { rememberDelete } from "@/lib/undoable-delete";
import {
  IMPORT_FIELDS as importFields,
  unmappedRequiredFields,
  buildImportPlan,
  combineSheets,
  detectHeaderRow,
  emptyMapping,
  normalizeRows,
  suggestMapping,
  type ImportField,
  type ImportMapping,
  type PreparedUnit,
} from "@/lib/unit-import";
import { parseUnitPriceFields } from "@/lib/unit-price-fields";
import {
  formatCurrency,
  formatDate,
  signedAssetUrl,
  uploadProjectAsset,
  type Building,
  type BuildingType,
  type Unit,
} from "@/lib/app-data";
import { downloadInventoryPdf } from "@/lib/offer-pdf";
import {
  fetchOpenRouterStatus,
  fileToBoundedDataUrl,
  runOpenRouterTask,
} from "@/lib/openrouter-client";
import {
  createUnits,
  deleteUnit,
  getWorkspaceSettings,
  listBuildingTypes,
  listBuildings,
  listProjects,
  listUnits,
  updateUnit,
} from "@/lib/workspace-store";

type SortKey = "code" | "area" | "list_price" | "status";
type SortDir = "asc" | "desc";

export const Route = createFileRoute("/_authenticated/app/units")({
  validateSearch: (search: Record<string, unknown>): { projectId?: string } =>
    typeof search["projectId"] === "string" ? { projectId: search["projectId"] } : {},
  head: () => ({
    meta: [
      { title: "Units · Unit Offer Studio" },
      {
        name: "description",
        content: "Review availability, specifications, and current unit pricing.",
      },
      { property: "og:title", content: "Unit inventory · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Review availability, specifications, and current unit pricing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Hydration is awaited here: this page's loader runs in the same pass as the
  // layout's, and reading the store before it lands snapshots the browser's copy.
  loader: async () =>
    await loadWorkspaceSlice(() => ({
      projects: listProjects(),
      units: listUnits(),
      buildings: listBuildings(),
      buildingTypes: listBuildingTypes(),
    })),
  component: UnitsPage,
});

function UnitsPage() {
  const { projects, units, buildings, buildingTypes } = Route.useLoaderData();
  const searchParams = Route.useSearch();
  const router = useRouter();
  const role = useCurrentRole();
  const isAdmin = role === "admin";

  const [projectId, setProjectId] = useState(searchParams.projectId ?? projects[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [buildingFilter, setBuildingFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("code");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // 4,822 rows in one table is slow and reads as broken. The table pages; the
  // summary above it always counts the whole scope, so the two agree.
  const [pageIndex, setPageIndex] = useState(0);
  const [bulkStatus, setBulkStatus] = useState<Unit["status"] | "keep">("keep");
  const [bulkPricePercent, setBulkPricePercent] = useState("");
  const [bulkListPrice, setBulkListPrice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  // A hold is set by hand and by hand only: the offer path never touches a unit row.
  const [holdEdit, setHoldEdit] = useState<{
    unitId: string;
    heldFor: string;
    offerNumber: string;
    until: string;
  } | null>(null);
  const [holdBusy, setHoldBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvName, setCsvName] = useState("");
  // The uploaded file itself, kept so the server can read it. The rows stay in
  // state for the preview only; the import does not send them.
  const [importFile, setImportFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ImportMapping>(() => emptyMapping());
  const [headerRow, setHeaderRow] = useState(0);
  const [removeMissing, setRemoveMissing] = useState(false);
  const [newFloorPlanPath, setNewFloorPlanPath] = useState<string | null>(null);
  const [editFloorPlanPath, setEditFloorPlanPath] = useState<string | null>(null);
  const [aiImportText, setAiImportText] = useState("");
  const [aiImportBusy, setAiImportBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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

  useEffect(() => {
    if (searchParams.projectId) {
      setProjectId(searchParams.projectId);
    }
  }, [searchParams.projectId]);

  // "All projects" is a scope of its own, not an empty selection: it is the only
  // place in the product where a developer can see the size of their portfolio.
  const showingAllProjects = isAllProjects(projectId);
  const project = showingAllProjects
    ? null
    : (projects.find((item) => item.id === projectId) ?? projects[0] ?? null);
  // What the last import into this project confirmed, if anything: a starting point
  // for the mapping below, so the same price list does not have to be re-mapped.
  const rememberedImportMapping = readRememberedImportMapping(project?.proposal_dossier);
  const projectUnits = useMemo(
    () => (showingAllProjects ? units : unitsInScope(units, project?.id ?? "")),
    [units, project?.id, showingAllProjects],
  );
  const projectBuildings = useMemo(
    () =>
      showingAllProjects
        ? buildings
        : buildings.filter((building) => building.project_id === project?.id),
    [buildings, project?.id, showingAllProjects],
  );
  const projectBuildingTypes = useMemo(
    () =>
      showingAllProjects
        ? buildingTypes
        : buildingTypes.filter((item) => item.project_id === project?.id),
    [buildingTypes, project?.id, showingAllProjects],
  );

  const missingRequired = useMemo(
    () => unmappedRequiredFields(mapping, headers),
    [mapping, headers],
  );

  const plan = useMemo(
    () =>
      buildImportPlan({
        rows,
        headers,
        mapping,
        projectId: project?.id ?? "",
        buildings,
        buildingTypes,
        existingUnits: units,
        projects: projects.map((item) => ({ id: item.id, name: item.name })),
        headerRow,
      }),
    [
      rows,
      headers,
      mapping,
      project?.id,
      buildings,
      buildingTypes,
      projectBuildings,
      projectBuildingTypes,
      projectUnits,
      units,
      projects,
      headerRow,
    ],
  );

  const UNIT_PAGE_SIZE = 50;

  const visibleUnits = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = projectUnits.filter((unit) => {
      const matchesSearch =
        !query ||
        unit.code.toLowerCase().includes(query) ||
        unit.floor.toLowerCase().includes(query) ||
        unit.finishing.toLowerCase().includes(query) ||
        unit.unit_number.toLowerCase().includes(query);
      const matchesBuilding = buildingFilter === "all" || unit.building_id === buildingFilter;
      const matchesStatus = statusFilter === "all" || unit.status === statusFilter;
      return matchesSearch && matchesBuilding && matchesStatus;
    });
    const statusOrder: Record<Unit["status"], number> = {
      available: 0,
      reserved: 1,
      sold: 2,
    };
    const factor = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "area") return (a.area - b.area) * factor;
      if (sortKey === "list_price") return (a.list_price - b.list_price) * factor;
      if (sortKey === "status") return (statusOrder[a.status] - statusOrder[b.status]) * factor;
      return (
        a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }) * factor
      );
    });
  }, [projectUnits, search, buildingFilter, statusFilter, sortKey, sortDir]);

  function toggleSort(nextKey: SortKey) {
    if (sortKey === nextKey) {
      setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(nextKey);
      setSortDir("asc");
    }
  }

  // A company-wide total is only honest in one currency. When the projects in
  // scope disagree, the number is labelled rather than silently mixed.
  const scopeCurrencies = useMemo(() => {
    const set = new Set<string>();
    if (showingAllProjects) for (const item of projects) set.add(item.currency);
    else if (project) set.add(project.currency);
    return [...set];
  }, [projects, project, showingAllProjects]);
  const summaryCurrency = scopeCurrencies[0] ?? "EGP";
  const summaryMixedCurrencies = scopeCurrencies.length > 1;

  // A unit's price is in its own project's currency, which matters as soon as the
  // table can show more than one project at a time.
  const currencyByProject = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of projects) map.set(item.id, item.currency);
    return map;
  }, [projects]);
  const unitCurrency = (unit: { project_id: string }): string =>
    currencyByProject.get(unit.project_id) ?? summaryCurrency;

  const availableUnits = projectUnits.filter((u) => u.status === "available");
  const reservedCount = projectUnits.filter((u) => u.status === "reserved").length;
  const soldCount = projectUnits.filter((u) => u.status === "sold").length;
  const availableValue = availableUnits.reduce((sum, u) => sum + u.list_price, 0);

  async function handleSpreadsheet(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const sheets = await parseSpreadsheetWorkbook(file);
      const combined = combineSheets(sheets);
      const foundHeaders = combined.headers;
      const dataRows = combined.rows;
      if (!foundHeaders.length || !dataRows.length) {
        const rowCount = sheets.reduce((total, sheet) => total + sheet.rows.length, 0);
        setError(
          `Read ${sheets.length} sheet${sheets.length === 1 ? "" : "s"} and ${rowCount} row${
            rowCount === 1 ? "" : "s"
          }, but found no header row with unit data in them.`,
        );
        return;
      }
      // Keep the row the header was actually found on. This was 0, so the browser
      // planned the file from a different row offset than the server did and the
      // preview's row numbers disagreed with the rows the server wrote.
      setHeaderRow(combined.headerRow);
      setImportFile(file);
      setCsvName(
        combined.sheetNames.length > 1
          ? `${file.name} · ${combined.sheetNames.length} sheets`
          : file.name,
      );
      setHeaders(foundHeaders);
      setRows(dataRows);
      setMapping(mappingForHeaders(rememberedImportMapping, foundHeaders));
      setCsvOpen(true);
      setNotice(
        `Read ${sheets.length} sheet${sheets.length === 1 ? "" : "s"} · header on row ${
          combined.headerRow + 1
        } · ${dataRows.length} unit rows`,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The spreadsheet file could not be read. Upload a CSV or Excel (.xlsx) workbook.",
      );
    }
  }

  function downloadTemplate() {
    const firstBuildingCode = projectBuildings[0]?.code ?? "A";
    const firstTypeName = projectBuildingTypes[0]?.name ?? "";
    const csvContent = [
      "code,building,building_type,floor,unit_number,area,bedrooms,finishing,delivery_period,status,list_price,garage_price,price_valid_until,maintenance_percent,maintenance_base",
      `${firstBuildingCode}-09-01,${firstBuildingCode},${escapeCsvCell(firstTypeName)},9,01,96,2,Turnkey,Q4 2027,available,285000,18000,2027-12-31,5,list_plus_garage`,
    ].join("\n");
    triggerCsvDownload(
      `${(project?.name || "unit-template").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-template.csv`,
      csvContent,
    );
  }

  function exportInventoryCsv() {
    if (!project) return;
    const buildingCodeById = new Map(projectBuildings.map((b) => [b.id, b.code]));
    const typeNameById = new Map(projectBuildingTypes.map((t) => [t.id, t.name]));
    const headerRow =
      "code,building,building_type,floor,unit_number,area,bedrooms,finishing,delivery_period,status,list_price,garage_price,price_valid_until,maintenance_percent,maintenance_base";
    const dataRows = visibleUnits.map((unit) =>
      [
        escapeCsvCell(unit.code),
        escapeCsvCell(buildingCodeById.get(unit.building_id) ?? ""),
        escapeCsvCell(unit.building_type_id ? (typeNameById.get(unit.building_type_id) ?? "") : ""),
        escapeCsvCell(unit.floor),
        escapeCsvCell(unit.unit_number),
        unit.area,
        unit.bedrooms,
        escapeCsvCell(unit.finishing),
        escapeCsvCell(unit.delivery_period),
        unit.status,
        unit.list_price,
        unit.garage_price,
        unit.price_valid_until ?? "",
        unit.maintenance_percent,
        unit.maintenance_base,
      ].join(","),
    );
    triggerCsvDownload(
      `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-units.csv`,
      [headerRow, ...dataRows].join("\n"),
    );
    setNotice(
      `Exported ${visibleUnits.length} unit${visibleUnits.length === 1 ? "" : "s"} to CSV.`,
    );
  }

  async function handleExportInventoryPdf() {
    if (!project) return;
    setError("");
    setNotice("");
    setPdfBusy(true);
    try {
      const logoSrc = project.logo_path ? await signedAssetUrl(project.logo_path) : null;
      const filename = await downloadInventoryPdf(
        project,
        visibleUnits,
        projectBuildings,
        projectBuildingTypes,
        logoSrc,
      );
      setNotice(`Downloaded ${filename}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export inventory PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  async function uploadUnitFloorPlanFile(file: File | undefined, mode: "new" | "edit") {
    if (!project || !file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/");
    if (!isPdf && !isImage) {
      setError("Upload an image or PDF file for the unit floor plan.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let assetFile = file;
      if (isPdf) {
        const { renderPdfPages } = await import("@/lib/pdf-pages");
        const [firstPage] = await renderPdfPages(file, { maxPages: 1, scale: 2 });
        if (!firstPage) throw new Error("No readable page found in that PDF.");
        assetFile = new File([firstPage], `${file.name.replace(/\.pdf$/i, "")}.png`, {
          type: "image/png",
        });
      }
      const path = await uploadProjectAsset(project.id, "unit-floor-plans", assetFile);
      if (mode === "new") setNewFloorPlanPath(path);
      else setEditFloorPlanPath(path);
      setNotice("Unit custom floor plan attached.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not attach unit floor plan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAiExtractUnits(options: { file?: File; text?: string }) {
    if (!project) return;
    setError("");
    setNotice("");
    setAiPanelError("");
    setAiImportBusy(true);
    try {
      const settings = getWorkspaceSettings();
      let documentText = options.text?.trim() ?? "";
      let imageDataUrls: string[] = [];

      if (options.file) {
        const file = options.file;
        const lowerName = file.name.toLowerCase();
        const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
        const isSpreadsheet =
          lowerName.endsWith(".csv") ||
          lowerName.endsWith(".tsv") ||
          lowerName.endsWith(".xlsx") ||
          lowerName.endsWith(".json");

        if (isSpreadsheet) {
          await handleSpreadsheet(file);
          return;
        }
        if (isPdf) {
          const { extractPdfContent } = await import("@/lib/pdf-pages");
          const extracted = await extractPdfContent(file, {
            maxTextPages: 10,
            maxImagePages: 3,
            scale: 1.25,
          });
          documentText = extracted.text;
          imageDataUrls = extracted.imageDataUrls;
        } else if (file.type.startsWith("image/")) {
          imageDataUrls = [await fileToBoundedDataUrl(file, 1600)];
        } else {
          documentText = await file.text();
        }
      }

      if (!documentText && !imageDataUrls.length) {
        throw new Error("Upload a price-sheet PDF/image or paste unit rows first.");
      }

      const response = await runOpenRouterTask({
        task: "extract_units",
        ...(settings.aiModel ? { model: settings.aiModel } : {}),
        ...(documentText ? { documentText } : {}),
        ...(imageDataUrls.length ? { imageDataUrls } : {}),
        context: {
          projectName: project.name,
          currency: project.currency,
          buildings: projectBuildings.map((b) => b.code),
          buildingTypes: projectBuildingTypes.map((t) => t.name),
        },
      });
      if (response.task !== "extract_units" || !response.data.length) {
        throw new Error("AI could not find structured unit rows in that source.");
      }

      const csvDoc = objectsToCsvDocument(response.data as Array<Record<string, unknown>>);
      setCsvName(options.file ? `AI: ${options.file.name}` : "AI Extracted Price Sheet");
      setHeaders(csvDoc.headers);
      setRows(csvDoc.rows);
      setMapping(mappingForHeaders(rememberedImportMapping, csvDoc.headers));
      setCsvOpen(true);
      setNotice(
        `AI extracted ${csvDoc.rows.length} unit row${csvDoc.rows.length === 1 ? "" : "s"}. Review column mapping below before importing.`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "AI extraction failed.";
      setError(message);
      setAiPanelError(message);
    } finally {
      setAiImportBusy(false);
    }
  }

  async function saveNewUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const buildingId = String(form.get("building_id") ?? projectBuildings[0]?.id ?? "");
      if (!buildingId) {
        throw new Error("Select a building before saving the unit.");
      }
      const code = String(form.get("code") ?? "").trim();
      const area = Number(form.get("area"));
      const listPrice = Number(form.get("list_price"));
      if (
        !code ||
        !Number.isFinite(area) ||
        area <= 0 ||
        !Number.isFinite(listPrice) ||
        listPrice <= 0
      ) {
        throw new Error("Unit code, positive area, and positive list price are required.");
      }
      const rawTypeOverride = String(form.get("building_type_id") ?? "__building_default");
      const created = await saveNewUnits([
        {
          project_id: project.id,
          building_id: buildingId,
          building_type_id: rawTypeOverride === "__building_default" ? null : rawTypeOverride,
          ...(newFloorPlanPath ? { floor_plan_path: newFloorPlanPath } : {}),
          code,
          floor: String(form.get("floor") ?? "").trim(),
          unit_number: String(form.get("unit_number") ?? "").trim(),
          area,
          bedrooms: Math.max(0, Number(form.get("bedrooms") ?? 0)),
          finishing: String(form.get("finishing") ?? "").trim(),
          delivery_period: String(form.get("delivery_period") ?? "").trim(),
          status: parseUnitStatus(String(form.get("status") ?? "available")),
          list_price: listPrice,
          garage_price: Math.max(0, Number(form.get("garage_price") ?? 0)),
          price_valid_until: String(form.get("price_valid_until") ?? "") || null,
          maintenance_percent: Math.max(0, Number(form.get("maintenance_percent") ?? 0)),
          maintenance_base: parseMaintenanceBase(
            String(form.get("maintenance_base") ?? "list_plus_garage"),
          ),
          ...parseUnitPriceFields(form),
        },
      ]);
      setNewFloorPlanPath(null);
      setFormOpen(false);
      setNotice(`Added unit ${created[0]?.code ?? code}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save unit.");
    } finally {
      setBusy(false);
    }
  }

  async function saveHold(unit: Unit) {
    if (!holdEdit) return;
    setError("");
    setNotice("");
    setHoldBusy(true);
    try {
      await saveUnitHold(unit.id, {
        heldFor: holdEdit.heldFor.trim(),
        offerNumber: holdEdit.offerNumber.trim(),
        until: holdEdit.until,
        reservedBy: null,
      });
      setHoldEdit(null);
      setNotice(
        `Unit ${unit.code} is held for ${holdEdit.heldFor.trim() || "a client"}${
          holdEdit.until ? ` until ${formatDate(holdEdit.until)}` : ""
        }.`,
      );
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That hold was not saved.");
    } finally {
      setHoldBusy(false);
    }
  }

  async function clearHold(unit: Unit) {
    setError("");
    setNotice("");
    setHoldBusy(true);
    try {
      await saveUnitHold(unit.id, null);
      setHoldEdit(null);
      setNotice(`Hold cleared on unit ${unit.code}. The unit is not held by anyone.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That hold was not cleared.");
    } finally {
      setHoldBusy(false);
    }
  }

  async function saveEditedUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingUnit) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const code = String(form.get("code") ?? "").trim();
      const area = Number(form.get("area"));
      const listPrice = Number(form.get("list_price"));
      if (
        !code ||
        !Number.isFinite(area) ||
        area <= 0 ||
        !Number.isFinite(listPrice) ||
        listPrice <= 0
      ) {
        throw new Error("Unit code, positive area, and positive list price are required.");
      }
      const rawTypeOverride = String(form.get("building_type_id") ?? "__building_default");
      await saveUnitPatch(editingUnit.id, {
        building_id: String(form.get("building_id") ?? editingUnit.building_id),
        building_type_id: rawTypeOverride === "__building_default" ? null : rawTypeOverride,
        floor_plan_path: editFloorPlanPath,
        code,
        floor: String(form.get("floor") ?? "").trim(),
        unit_number: String(form.get("unit_number") ?? "").trim(),
        area,
        bedrooms: Math.max(0, Number(form.get("bedrooms") ?? 0)),
        finishing: String(form.get("finishing") ?? "").trim(),
        delivery_period: String(form.get("delivery_period") ?? "").trim(),
        status: parseUnitStatus(String(form.get("status") ?? editingUnit.status)),
        list_price: listPrice,
        garage_price: Math.max(0, Number(form.get("garage_price") ?? 0)),
        price_valid_until: String(form.get("price_valid_until") ?? "") || null,
        maintenance_percent: Math.max(0, Number(form.get("maintenance_percent") ?? 0)),
        maintenance_base: parseMaintenanceBase(
          String(form.get("maintenance_base") ?? editingUnit.maintenance_base),
        ),
        ...parseUnitPriceFields(form),
      });
      setEditingUnit(null);
      setEditFloorPlanPath(null);
      setNotice(`Updated unit ${code}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update unit.");
    } finally {
      setBusy(false);
    }
  }

  async function importUnits() {
    if (!project) return;
    const hasWork = plan.added.length || plan.changed.length || (removeMissing && plan.missing.length);
    if (!hasWork) return;
    setError("");
    setNotice("");
    setBusy(true);

    // A signed-in import is the server's job. The browser held every row of a
    // 1,393-unit sheet and died doing it; the file goes up instead and only the
    // summary comes back.
    if (importFile && (await hasServerSession())) {
      try {
        const summary = await importUnitsFromSheet(importFile, {
          projectId: project.id,
          mapping,
          removeMissing,
        });
        setCsvOpen(false);
        setCsvName("");
        setImportFile(null);
        setHeaders([]);
        setRows([]);
        setRemoveMissing(false);
        // The columns this import used are the developer's own vocabulary: keep them
        // so the next sheet of the same price list opens already mapped.
        try {
          await saveProjectPatch(project.id, {
            proposal_dossier: withRememberedImportMapping(project.proposal_dossier, mapping),
          });
        } catch {
          // The units landed. A mapping that did not save must not fail the import.
        }
        setNotice(
          [
            `${summary.added} added`,
            summary.changed ? `${summary.changed} updated` : null,
            summary.removed ? `${summary.removed} removed` : null,
            summary.projectsCreated ? `${summary.projectsCreated} project(s) created` : null,
            summary.buildingsCreated ? `${summary.buildingsCreated} building(s) created` : null,
            summary.issueCount ? `${summary.issueCount} row(s) skipped` : null,
          ]
            .filter(Boolean)
            .join(", ") + ".",
        );
        await router.invalidate();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "The sheet was not imported. Nothing was saved to the database.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    try {
      // Projects and buildings the sheet names are created first, so the units
      // have somewhere real to live.
      const projectIdMap = new Map<string, string>();
      for (const name of plan.projectsToCreate) {
        const created = await saveNewProject({
          name,
          developer_name: "",
          location: "",
          // The sheet decides, and an Egyptian developer sheet means EGP. USD was
          // never a real default for these files.
          currency: plan.currency,
          developer_email: "",
          developer_phone: "",
          disclaimer: "",
          brand_color: project?.brand_color ?? "#1A3C34",
        });
        projectIdMap.set(`new-project:${name}`, created.id);
      }
      const buildingIdMap = new Map<string, string>();
      for (const pending of plan.buildingsToCreate) {
        const resolvedProject = projectIdMap.get(pending.project) ?? pending.project;
        const created = await saveNewBuilding(resolvedProject, pending.code);
        buildingIdMap.set(pending.key, created.id);
      }
      const typeIdMap = new Map<string, string>();
      for (const pending of plan.buildingTypesToCreate) {
        const resolvedProject = projectIdMap.get(pending.project) ?? pending.project;
        const created = await saveNewBuildingType({
          project_id: resolvedProject,
          name: pending.name,
          specifications: [],
        });
        typeIdMap.set(pending.key, created.id);
      }
      const resolve = (id: string) =>
        projectIdMap.get(id) ?? buildingIdMap.get(id) ?? typeIdMap.get(id) ?? id;
      const resolvedUnits = plan.added.map((unit) => ({
        ...unit,
        project_id: resolve(unit.project_id),
        building_id: resolve(unit.building_id),
        building_type_id: unit.building_type_id ? resolve(unit.building_type_id) : null,
      }));
      const inserted = resolvedUnits.length ? createUnits(resolvedUnits) : [];
      for (const change of plan.changed) {
        updateUnit(change.unitId, change.patch);
      }
      const removed = removeMissing ? plan.missing : [];
      for (const unit of removed) deleteUnit(unit.id);

      // The database is the record: nothing here counts as imported until it is
      // written there, and a failure is shown rather than reported as success.
      if (await hasServerSession()) {
        const writtenIds: string[] = [];
        try {
          if (inserted.length) {
            const saved = await persistRows(
              "units",
              inserted as unknown as Array<Record<string, unknown>>,
            );
            writtenIds.push(...saved.map((row) => String(row["id"] ?? "")).filter(Boolean));
          }
          for (const change of plan.changed) {
            await updateRow("units", change.unitId, change.patch as Record<string, unknown>);
          }
          for (const unit of removed) {
            await deleteRow("units", unit.id);
          }
        } catch (cause) {
          // A batch that failed halfway leaves the rows it already wrote behind.
          // Undo them here so a failed import leaves nothing to clean up by hand.
          for (const unit of inserted) deleteUnit(unit.id);
          if (writtenIds.length) {
            try {
              await deleteRows("units", writtenIds, { missingIsFine: true });
            } catch {
              throw new Error(
                `The import failed and ${writtenIds.length} units it had already written could not be removed. Check the units list before importing again.`,
              );
            }
          }
          throw cause;
        }
      }

      setCsvOpen(false);
      setCsvName("");
      setImportFile(null);
      setHeaders([]);
      setRows([]);
      setRemoveMissing(false);
      setNotice(
        [
          inserted.length ? `${inserted.length} added` : null,
          plan.changed.length ? `${plan.changed.length} updated` : null,
          removed.length ? `${removed.length} removed` : null,
        ]
          .filter(Boolean)
          .join(", ") + ".",
      );
      await router.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The sheet was not applied. Nothing was saved to the database.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function changeUnitStatus(unit: Unit, status: string) {
    setError("");
    setNotice("");
    try {
      await saveUnitPatch(unit.id, { status: parseUnitStatus(status) });
      setNotice(`Updated ${unit.code} availability to ${status}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update unit status.");
    }
  }

  async function confirmRemoveUnit(unit: Unit) {
    setError("");
    setNotice("");
    try {
      const { prune } = await saveUnitDelete(unit.id);
      setConfirmDeleteId(null);
      setSelectedIds((curr) => curr.filter((id) => id !== unit.id));
      if (editingUnit?.id === unit.id) setEditingUnit(null);
      // The delete is done. Undo writes the same row back, id and all, for the next
      // fifteen seconds; the floor-plan file waits for the window to close.
      rememberDelete({
        key: unit.id,
        label: `unit ${unit.code}`,
        restore: async () => {
          await saveUnitRestore(unit);
          await router.invalidate();
        },
        prune,
      });
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete unit.");
    }
  }

  async function applyBulkActions() {
    if (!selectedIds.length) return;
    const pctText = bulkPricePercent.trim();
    const priceText = bulkListPrice.trim();
    const pct = pctText ? Number(pctText) : 0;
    const price = priceText ? Number(priceText) : 0;
    if (pctText && (!Number.isFinite(pct) || pct <= -100 || pct > 500)) {
      setError("Enter a valid percentage adjustment between -99% and +500%.");
      return;
    }
    if (priceText && (!Number.isFinite(price) || price <= 0)) {
      setError("Enter a list price above zero.");
      return;
    }
    if (pctText && priceText) {
      setError("Use either a percentage or a fixed list price, not both.");
      return;
    }
    if (bulkStatus === "keep" && !pctText && !priceText) {
      setError("Choose a new availability status, a price percentage or a list price.");
      return;
    }
    setError("");
    setNotice("");
    try {
      // The database first: a bulk edit that only repainted the table said "Updated
      // 12 units" and was gone on the next read.
      const count = await saveBulkUnitEdit(selectedIds, {
        ...(bulkStatus !== "keep" ? { status: bulkStatus } : {}),
        ...(pctText ? { priceAdjustmentPercent: pct } : {}),
        ...(priceText ? { listPrice: price } : {}),
      });
      setSelectedIds([]);
      setBulkStatus("keep");
      setBulkPricePercent("");
      setBulkListPrice("");
      setNotice(`Updated ${count} selected unit${count === 1 ? "" : "s"}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the selected units.");
    }
  }

  const pageCount = Math.max(1, Math.ceil(visibleUnits.length / UNIT_PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, pageCount - 1);
  const pageRows = useMemo(
    () =>
      visibleUnits.slice(
        safePageIndex * UNIT_PAGE_SIZE,
        safePageIndex * UNIT_PAGE_SIZE + UNIT_PAGE_SIZE,
      ),
    [visibleUnits, safePageIndex],
  );

  const allVisibleSelected =
    visibleUnits.length > 0 && visibleUnits.every((unit) => selectedIds.includes(unit.id));

  function toggleSelectAllVisible(checked: boolean) {
    if (checked) {
      setSelectedIds(visibleUnits.map((u) => u.id));
    } else {
      const visibleSet = new Set(visibleUnits.map((u) => u.id));
      setSelectedIds((curr) => curr.filter((id) => !visibleSet.has(id)));
    }
  }

  function toggleUnitSelection(id: string) {
    setSelectedIds((curr) =>
      curr.includes(id) ? curr.filter((item) => item !== id) : [...curr, id],
    );
  }

  if (!projects.length) {
    return (
      <div className="border-y border-border py-16 text-center">
        <Warehouse aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
        <h1 className="mt-4 font-display text-4xl">Units</h1>
        <p className="mt-2 text-sm text-muted-foreground">Add a project before entering units.</p>
        <Button asChild className="mt-6 whitespace-nowrap" variant="outline">
          <Link to="/app/projects">Open projects</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">Inventory</p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl">Units</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Manage availability, specifications, and verified unit pricing for client proposals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {projectUnits.length > 0 ? (
            <>
              <Button
                className="whitespace-nowrap"
                disabled={pdfBusy}
                onClick={() => void handleExportInventoryPdf()}
                type="button"
                variant="outline"
              >
                <Download aria-hidden="true" /> {pdfBusy ? "Exporting PDF…" : "Export PDF"}
              </Button>
              <Button
                className="whitespace-nowrap"
                onClick={exportInventoryCsv}
                type="button"
                variant="outline"
              >
                <Download aria-hidden="true" /> Export CSV
              </Button>
            </>
          ) : null}
          {isAdmin ? (
            <>
              <Button
                className="whitespace-nowrap"
                onClick={() => {
                  setCsvOpen((open) => !open);
                  setFormOpen(false);
                }}
                type="button"
                variant="outline"
              >
                <FileSpreadsheet aria-hidden="true" /> Import Sheet / AI PDF
              </Button>
              <Button
                className="whitespace-nowrap"
                onClick={() => {
                  setFormOpen((open) => !open);
                  setCsvOpen(false);
                  setEditingUnit(null);
                  setNewFloorPlanPath(null);
                }}
                type="button"
              >
                <Plus aria-hidden="true" /> Add unit
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <Toasts
        error={error}
        notice={notice}
        onClearError={() => setError("")}
        onClearNotice={() => setNotice("")}
      />

      <UndoDeleteNotice />

      {project || showingAllProjects ? (
        <section
          aria-label="Project unit summary"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <SummaryCell
            detail={
              showingAllProjects
                ? `All ${projects.length} project${projects.length === 1 ? "" : "s"}`
                : (project?.name ?? "")
            }
            icon={<Warehouse aria-hidden="true" className="size-4" />}
            label="Total units"
            value={projectUnits.length.toLocaleString()}
          />
          <SummaryCell
            detail={
              summaryMixedCurrencies
                ? `${formatCurrency(availableValue, summaryCurrency)} · mixed currencies`
                : formatCurrency(availableValue, summaryCurrency)
            }
            icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
            label="Available"
            value={availableUnits.length.toLocaleString()}
          />
          <SummaryCell
            detail="Pending contract"
            icon={<Clock aria-hidden="true" className="size-4" />}
            label="Reserved"
            value={reservedCount.toLocaleString()}
          />
          <SummaryCell
            detail="Closed inventory"
            icon={<Building2 aria-hidden="true" className="size-4" />}
            label="Sold"
            value={soldCount.toLocaleString()}
          />
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-card p-3.5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
        <Select
          onValueChange={(value) => {
            setProjectId(value);
            setPageIndex(0);
            setBuildingFilter("all");
            setEditingUnit(null);
            setSelectedIds([]);
          }}
          value={showingAllProjects ? ALL_PROJECTS : (project?.id ?? "")}
        >
          <SelectTrigger aria-label="Choose project" className="w-full sm:w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_PROJECTS}>
              All projects ({units.length.toLocaleString()} units)
            </SelectItem>
            {projects.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search units"
            className="pl-9"
            onChange={(event) => {
              setSearch(event.target.value);
              setPageIndex(0);
            }}
            placeholder="Search unit code, floor, finishing"
            value={search}
          />
        </div>

        <Select
          onValueChange={(value) => {
            setBuildingFilter(value);
            setPageIndex(0);
          }}
          value={buildingFilter}
        >
          <SelectTrigger aria-label="Filter by building" className="w-40">
            <SelectValue placeholder="All buildings" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All buildings</SelectItem>
            {projectBuildings.map((bldg) => (
              <SelectItem key={bldg.id} value={bldg.id}>
                Building {bldg.code}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          onValueChange={(value) => {
            setStatusFilter(value);
            setPageIndex(0);
          }}
          value={statusFilter}
        >
          <SelectTrigger aria-label="Filter by availability" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All availability</SelectItem>
            <SelectItem value="available">Available</SelectItem>
            <SelectItem value="reserved">Reserved</SelectItem>
            <SelectItem value="sold">Sold</SelectItem>
          </SelectContent>
        </Select>

        {search || buildingFilter !== "all" || statusFilter !== "all" ? (
          <Button
            className="h-9 text-xs whitespace-nowrap"
            onClick={() => {
              setSearch("");
              setBuildingFilter("all");
              setStatusFilter("all");
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {formOpen && isAdmin ? (
        <form
          className="grid gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:grid-cols-3 sm:p-6 xl:grid-cols-4"
          onSubmit={(event) => void saveNewUnit(event)}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border/80 pb-4 sm:col-span-3 xl:col-span-4">
            <div>
              <h2 className="text-base font-semibold">Add unit</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter the specifications and pricing agents use to prepare offers.
              </p>
            </div>
            <Button onClick={() => setFormOpen(false)} size="icon" type="button" variant="ghost">
              <X aria-hidden="true" />
            </Button>
          </div>
          <Field label="Unit code">
            <Input autoFocus name="code" placeholder="A-09-01" required />
          </Field>
          <Field label="Building">
            <Select defaultValue={projectBuildings[0]?.id} name="building_id">
              <SelectTrigger aria-label="Building">
                <SelectValue placeholder="Choose building" />
              </SelectTrigger>
              <SelectContent>
                {projectBuildings.map((building) => (
                  <SelectItem key={building.id} value={building.id}>
                    Building {building.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Floor">
            <Input name="floor" placeholder="9" />
          </Field>
          <Field label="Unit number">
            <Input name="unit_number" placeholder="01" />
          </Field>
          <Field label="Area (m²)">
            <Input min="1" name="area" placeholder="84" required step="0.01" type="number" />
          </Field>
          <Field label="Bedrooms">
            <Input defaultValue="2" min="0" name="bedrooms" type="number" />
          </Field>
          <Field label="Finishing">
            <Input defaultValue="Turnkey" name="finishing" placeholder="Turnkey" />
          </Field>
          <Field label="Delivery period">
            <Input defaultValue="Q4 2027" name="delivery_period" placeholder="Q4 2027" />
          </Field>
          <Field label="Availability">
            <Select defaultValue="available" name="status">
              <SelectTrigger aria-label="Availability">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="available">Available</SelectItem>
                <SelectItem value="reserved">Reserved</SelectItem>
                <SelectItem value="sold">Sold</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="List price">
            <Input
              min="1"
              name="list_price"
              placeholder="250000"
              required
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Garage price">
            <Input defaultValue="0" min="0" name="garage_price" step="0.01" type="number" />
          </Field>
          <Field label="Price valid through">
            <Input name="price_valid_until" type="date" />
          </Field>
          <Field label="Maintenance (%)">
            <Input defaultValue="5" min="0" name="maintenance_percent" step="0.001" type="number" />
          </Field>
          <Field label="Floor-plan type">
            <Select defaultValue="__building_default" name="building_type_id">
              <SelectTrigger aria-label="Floor-plan type override">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__building_default">Inherit from building</SelectItem>
                {projectBuildingTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Maintenance base">
            <Select defaultValue="list_plus_garage" name="maintenance_base">
              <SelectTrigger aria-label="Maintenance base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="list_plus_garage">List price + garage</SelectItem>
                <SelectItem value="list_price">List price only</SelectItem>
                <SelectItem value="plan_price">Discounted unit price</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <UnitPriceFields />
          <div className="space-y-2 sm:col-span-3 xl:col-span-4">
            <Label>Custom unit floor plan (optional)</Label>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-muted/20 p-3">
              <label className="cursor-pointer">
                <input
                  accept="image/*,application/pdf"
                  className="sr-only"
                  disabled={busy}
                  onChange={(event) => {
                    void uploadUnitFloorPlanFile(event.target.files?.[0], "new");
                    event.target.value = "";
                  }}
                  type="file"
                />
                <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted">
                  Upload image or PDF
                </span>
              </label>
              <span className="text-xs text-muted-foreground">
                {newFloorPlanPath
                  ? "Custom unit floor plan attached (overrides building type drawing)."
                  : "Leave blank to inherit the floor-plan type drawing."}
              </span>
              {newFloorPlanPath ? (
                <Button
                  className="h-7 px-2 text-xs"
                  onClick={() => setNewFloorPlanPath(null)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-3 xl:col-span-4">
            <Button onClick={() => setFormOpen(false)} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={busy || !projectBuildings.length} type="submit">
              {busy ? "Saving…" : "Save unit"}
            </Button>
          </div>
          {!projectBuildings.length ? (
            <p className="text-sm text-destructive sm:col-span-3 xl:col-span-4">
              Add at least one building in Projects before creating units.
            </p>
          ) : null}
        </form>
      ) : null}

      {editingUnit && isAdmin ? (
        <form
          className="grid gap-4 rounded-xl border border-primary/40 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:grid-cols-3 sm:p-6 xl:grid-cols-4"
          key={editingUnit.id}
          onSubmit={(event) => void saveEditedUnit(event)}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border/80 pb-4 sm:col-span-3 xl:col-span-4">
            <div>
              <h2 className="text-base font-semibold">Edit unit · {editingUnit.code}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Changes apply to future offers; previously saved offers preserve their original
                snapshot.
              </p>
            </div>
            <Button onClick={() => setEditingUnit(null)} size="icon" type="button" variant="ghost">
              <X aria-hidden="true" />
            </Button>
          </div>
          <Field label="Unit code">
            <Input defaultValue={editingUnit.code} name="code" required />
          </Field>
          <Field label="Building">
            <Select defaultValue={editingUnit.building_id} name="building_id">
              <SelectTrigger aria-label="Edit building">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projectBuildings.map((building) => (
                  <SelectItem key={building.id} value={building.id}>
                    Building {building.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Floor">
            <Input defaultValue={editingUnit.floor} name="floor" />
          </Field>
          <Field label="Unit number">
            <Input defaultValue={editingUnit.unit_number} name="unit_number" />
          </Field>
          {editingUnit.source_label ? (
            <Field label="Label in the sheet">
              <p className="rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-sm">
                {editingUnit.source_label}
              </p>
            </Field>
          ) : null}
          <Field label="Area (m²)">
            <Input
              defaultValue={editingUnit.area}
              min="1"
              name="area"
              required
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Bedrooms">
            <Input defaultValue={editingUnit.bedrooms} min="0" name="bedrooms" type="number" />
          </Field>
          <Field label="Finishing">
            <Input defaultValue={editingUnit.finishing} name="finishing" />
          </Field>
          <Field label="Delivery period">
            <Input defaultValue={editingUnit.delivery_period} name="delivery_period" />
          </Field>
          <Field label="Availability">
            <Select defaultValue={editingUnit.status} name="status">
              <SelectTrigger aria-label="Edit availability">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="available">Available</SelectItem>
                <SelectItem value="reserved">Reserved</SelectItem>
                <SelectItem value="sold">Sold</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="List price">
            <Input
              defaultValue={editingUnit.list_price}
              min="1"
              name="list_price"
              required
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Garage price">
            <Input
              defaultValue={editingUnit.garage_price}
              min="0"
              name="garage_price"
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Price valid through">
            <Input
              defaultValue={editingUnit.price_valid_until ?? ""}
              name="price_valid_until"
              type="date"
            />
          </Field>
          <Field label="Maintenance (%)">
            <Input
              defaultValue={editingUnit.maintenance_percent}
              min="0"
              name="maintenance_percent"
              step="0.001"
              type="number"
            />
          </Field>
          <Field label="Floor-plan type">
            <Select
              defaultValue={editingUnit.building_type_id ?? "__building_default"}
              name="building_type_id"
            >
              <SelectTrigger aria-label="Edit floor-plan type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__building_default">Inherit from building</SelectItem>
                {projectBuildingTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Maintenance base">
            <Select defaultValue={editingUnit.maintenance_base} name="maintenance_base">
              <SelectTrigger aria-label="Edit maintenance base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="list_plus_garage">List price + garage</SelectItem>
                <SelectItem value="list_price">List price only</SelectItem>
                <SelectItem value="plan_price">Discounted unit price</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <UnitPriceFields defaults={editingUnit} />
          <div className="space-y-2 sm:col-span-3 xl:col-span-4">
            <Label>Custom unit floor plan (optional)</Label>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-muted/20 p-3">
              <label className="cursor-pointer">
                <input
                  accept="image/*,application/pdf"
                  className="sr-only"
                  disabled={busy}
                  onChange={(event) => {
                    void uploadUnitFloorPlanFile(event.target.files?.[0], "edit");
                    event.target.value = "";
                  }}
                  type="file"
                />
                <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted">
                  Upload image or PDF
                </span>
              </label>
              <span className="text-xs text-muted-foreground">
                {editFloorPlanPath
                  ? "Custom floor plan active for this unit."
                  : "Inheriting floor plan from building/type."}
              </span>
              {editFloorPlanPath ? (
                <Button
                  className="h-7 px-2 text-xs"
                  onClick={() => setEditFloorPlanPath(null)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Clear custom plan
                </Button>
              ) : null}
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-3 xl:col-span-4">
            <Button onClick={() => setEditingUnit(null)} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={busy} type="submit">
              {busy ? "Saving…" : "Update unit"}
            </Button>
          </div>
        </form>
      ) : null}

      {csvOpen && isAdmin ? (
        <section className="space-y-5 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 pb-4">
            <div>
              <h2 className="text-base font-semibold">Import availability sheet</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Drop a spreadsheet (.xlsx, .csv, .tsv, .json) or use OpenRouter AI to extract unit
                tables from a PDF price list, photo, or pasted sheet.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={downloadTemplate} size="sm" type="button" variant="outline">
                <Download aria-hidden="true" /> Download template
              </Button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <UploadDropzone
              accept=".csv,.tsv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy || aiImportBusy}
              hint="Supports Excel (.xlsx), CSV, TSV, and JSON arrays"
              onFiles={(files) => void handleSpreadsheet(files[0])}
              title="Drop availability spreadsheet here"
            />
            <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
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
                <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Sparkles aria-hidden="true" className="size-4 text-primary" /> AI Price-Sheet
                  Extractor
                </p>
                <label className="cursor-pointer">
                  <input
                    accept="application/pdf,image/*,text/plain,.txt"
                    className="sr-only"
                    disabled={aiImportBusy || busy || aiConfigured === false}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleAiExtractUnits({ file });
                      event.target.value = "";
                    }}
                    type="file"
                  />
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted whitespace-nowrap">
                    {aiImportBusy ? "Extracting…" : "Upload PDF / Image"}
                  </span>
                </label>
              </div>
              <Textarea
                className="min-h-16 bg-card text-xs"
                onChange={(event) => setAiImportText(event.target.value)}
                placeholder="Or paste raw unit rows from an email, WhatsApp list, or PDF table..."
                value={aiImportText}
              />
              <div className="flex justify-end">
                <Button
                  className="h-8 text-xs whitespace-nowrap"
                  disabled={aiImportBusy || !aiImportText.trim() || aiConfigured === false}
                  onClick={() => void handleAiExtractUnits({ text: aiImportText })}
                  size="sm"
                  type="button"
                >
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  {aiImportBusy ? "Parsing units…" : "Extract Units with AI"}
                </Button>
              </div>
            </div>
          </div>

          {csvName ? (
            <p className="text-sm font-medium tabular-nums">
              {csvName} · {rows.length} rows
            </p>
          ) : null}
          {headers.length ? (
            <>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
                {importFields.map((field) => (
                  <div className="space-y-1.5" key={field.key}>
                    <Label>
                      {field.label}
                      {field.required ? " *" : ""}
                    </Label>
                    <Select
                      onValueChange={(value) =>
                        setMapping((current) => ({
                          ...current,
                          [field.key]: value === "__none" ? "" : value,
                        }))
                      }
                      value={mapping[field.key] || "__none"}
                    >
                      <SelectTrigger aria-label={`Map ${field.label}`} className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">Not mapped</SelectItem>
                        {headers.map((header) => (
                          <SelectItem key={header} value={header}>
                            {header}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-5 border-y border-border py-3 text-sm tabular-nums">
                <span>
                  <strong>{plan.added.length}</strong> new
                </span>
                <span>
                  <strong>{plan.changed.length}</strong> changed
                </span>
                <span className={plan.missing.length ? "text-amber-700" : "text-muted-foreground"}>
                  <strong>{plan.missing.length}</strong> not in sheet
                </span>
                <span className="text-muted-foreground">
                  <strong>{plan.unchanged}</strong> unchanged
                </span>
                <span
                  className={plan.issues.length ? "text-destructive" : "text-muted-foreground"}
                >
                  <strong>{plan.issues.length}</strong> need attention
                </span>
              </div>

              {plan.projectsToCreate.length ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                  <strong>{plan.projectsToCreate.length}</strong> project
                  {plan.projectsToCreate.length === 1 ? "" : "s"} will be created:{" "}
                  <span className="text-muted-foreground">
                    {plan.projectsToCreate.join(", ")}
                  </span>
                </p>
              ) : null}

              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                {plan.buildingStrategyNote}
              </p>

              {plan.buildingTypesToCreate.length ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                  <strong>{plan.buildingTypesToCreate.length}</strong> floor-plan type
                  {plan.buildingTypesToCreate.length === 1 ? "" : "s"} will be created:{" "}
                  <span className="text-muted-foreground">
                    {plan.buildingTypesToCreate
                      .slice(0, 20)
                      .map((item) => item.name)
                      .join(", ")}
                  </span>
                </p>
              ) : null}

              {plan.buildingsToCreate.length ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                  <strong>{plan.buildingsToCreate.length}</strong> building
                  {plan.buildingsToCreate.length === 1 ? "" : "s"} will be created:{" "}
                  <span className="text-muted-foreground">
                    {plan.buildingsToCreate
                      .slice(0, 40)
                      .map((item) => item.code)
                      .join(", ")}
                    {plan.buildingsToCreate.length > 40
                      ? ` and ${plan.buildingsToCreate.length - 40} more`
                      : ""}
                  </span>
                </p>
              ) : null}

              {plan.issues.length ? (
                <ul className="max-h-36 space-y-1 overflow-y-auto text-sm text-destructive">
                  {plan.issues.slice(0, 12).map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                  {plan.issues.length > 12 ? (
                    <li>And {plan.issues.length - 12} more rows need attention.</li>
                  ) : null}
                </ul>
              ) : null}

              {plan.changed.length ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Changes to existing units</h3>
                  <div className="max-h-56 divide-y divide-border/80 overflow-y-auto rounded-lg border border-border/80">
                    {plan.changed.map((change) => (
                      <div className="px-3 py-2 text-sm" key={change.unitId}>
                        <p className="font-medium">{change.code}</p>
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {change.changes.map((field) => (
                            <li key={String(field.key)} className="tabular-nums">
                              {field.label}: <span className="line-through">{field.from}</span>{" "}
                              → <span className="text-foreground">{field.to}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {plan.added.length ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">New units</h3>
                  <p className="max-h-32 overflow-y-auto text-xs text-muted-foreground">
                    {plan.added
                      .slice(0, 60)
                      .map((unit) => unit.code)
                      .join(", ")}
                    {plan.added.length > 60 ? ` and ${plan.added.length - 60} more` : ""}
                  </p>
                </div>
              ) : null}

              {plan.missing.length ? (
                <div className="space-y-2 rounded-lg border border-amber-400/50 bg-amber-50/60 px-3 py-2.5">
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      checked={removeMissing}
                      className="mt-0.5"
                      onChange={(event) => setRemoveMissing(event.target.checked)}
                      type="checkbox"
                    />
                    <span>
                      Remove the {plan.missing.length} unit
                      {plan.missing.length === 1 ? "" : "s"} this sheet no longer lists
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {plan.missing
                          .slice(0, 12)
                          .map((unit) => unit.code)
                          .join(", ")}
                        {plan.missing.length > 12 ? ` and ${plan.missing.length - 12} more` : ""}
                      </span>
                    </span>
                  </label>
                </div>
              ) : null}

              {missingRequired.length ? (
                <p className="text-sm text-destructive" role="alert">
                  Map {missingRequired.join(" and ")} before applying. Nothing has been written.
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button onClick={() => setCsvOpen(false)} type="button" variant="outline">
                  Cancel
                </Button>
                <Button
                  disabled={
                    busy ||
                    missingRequired.length > 0 ||
                    (!plan.added.length &&
                      !plan.changed.length &&
                      !(removeMissing && plan.missing.length))
                  }
                  onClick={() => void importUnits()}
                  type="button"
                >
                  {busy ? "Applying…" : "Apply to units"}
                </Button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {isAdmin && selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 px-4 py-3 text-sm">
          <div className="flex items-center gap-3">
            <span className="font-semibold tabular-nums">
              {selectedIds.length} unit{selectedIds.length === 1 ? "" : "s"} selected
            </span>
            <Button
              className="h-7 px-2 text-xs"
              onClick={() => setSelectedIds([])}
              size="sm"
              type="button"
              variant="ghost"
            >
              Clear selection
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              onValueChange={(value) => setBulkStatus(value as Unit["status"] | "keep")}
              value={bulkStatus}
            >
              <SelectTrigger
                aria-label="Bulk availability action"
                className="h-8 w-44 bg-card text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">Keep availability</SelectItem>
                <SelectItem value="available">Mark available</SelectItem>
                <SelectItem value="reserved">Mark reserved</SelectItem>
                <SelectItem value="sold">Mark sold</SelectItem>
              </SelectContent>
            </Select>
            <Input
              aria-label="Bulk list price adjustment percent"
              className="h-8 w-36 bg-card text-xs tabular-nums"
              onChange={(event) => setBulkPricePercent(event.target.value)}
              placeholder="Price % (e.g. +5)"
              step="0.5"
              type="number"
              value={bulkPricePercent}
            />
            <Input
              aria-label="Bulk list price"
              className="h-8 w-40 bg-card text-xs tabular-nums"
              onChange={(event) => setBulkListPrice(event.target.value)}
              placeholder="Or a list price"
              step="1000"
              type="number"
              value={bulkListPrice}
            />
            <Button
              className="h-8 whitespace-nowrap"
              onClick={() => void applyBulkActions()}
              size="sm"
              type="button"
            >
              Apply to {selectedIds.length}
            </Button>
          </div>
        </div>
      ) : null}

      {/* The table follows the same scope as the summary above it: with All
          projects chosen it lists every unit, so a total and an empty list can
          never appear together. */}
      {project || showingAllProjects ? (
        <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-border/80 bg-muted/50 text-xs font-medium text-muted-foreground">
              <tr>
                {isAdmin ? (
                  <th className="w-10 px-4 py-3">
                    <input
                      aria-label="Select all visible units"
                      checked={allVisibleSelected}
                      onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                      type="checkbox"
                    />
                  </th>
                ) : null}
                <th className="px-4 py-3">
                  <SortableHeader
                    active={sortKey === "code"}
                    dir={sortDir}
                    label="Unit"
                    onClick={() => toggleSort("code")}
                  />
                </th>
                <th className="px-4 py-3">Building</th>
                <th className="px-4 py-3">
                  <SortableHeader
                    active={sortKey === "area"}
                    dir={sortDir}
                    label="Specifications (m²)"
                    onClick={() => toggleSort("area")}
                  />
                </th>
                <th className="px-4 py-3">
                  <SortableHeader
                    active={sortKey === "list_price"}
                    dir={sortDir}
                    label="List price"
                    onClick={() => toggleSort("list_price")}
                  />
                </th>
                <th className="px-4 py-3">Garage</th>
                <th className="px-4 py-3">Valid through</th>
                <th className="px-4 py-3">
                  <SortableHeader
                    active={sortKey === "status"}
                    dir={sortDir}
                    label="Availability"
                    onClick={() => toggleSort("status")}
                  />
                </th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/80">
              {pageRows.map((unit) => {
                const building = projectBuildings.find((item) => item.id === unit.building_id);
                const effectiveTypeId = unit.building_type_id ?? building?.building_type_id ?? null;
                const effectiveType = projectBuildingTypes.find(
                  (item) => item.id === effectiveTypeId,
                );
                const confirming = confirmDeleteId === unit.id;
                const selected = selectedIds.includes(unit.id);
                const hold = readUnitHold(unit);
                return (
                  <React.Fragment key={unit.id}>
                  <tr
                    className={`transition-colors hover:bg-muted/30 ${selected ? "bg-primary/5" : ""}`}
                  >
                    {isAdmin ? (
                      <td className="px-4 py-3.5">
                        <input
                          aria-label={`Select unit ${unit.code}`}
                          checked={selected}
                          onChange={() => toggleUnitSelection(unit.id)}
                          type="checkbox"
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3.5 font-semibold">
                      {unit.code}
                      <span className="mt-0.5 block text-xs font-normal text-muted-foreground tabular-nums">
                        Floor {unit.floor || "—"} · Door {unit.unit_number || "—"}
                      </span>
                      {unit.source_label ? (
                        <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                          Sheet label: {unit.source_label}
                        </span>
                      ) : null}
                      {hold ? (
                        <span className="mt-1 block text-[11px] font-medium text-amber-700">
                          {holdSummary(unit, formatDate)}
                        </span>
                      ) : null}
                      {isAdmin ? (
                        <button
                          className="mt-1 block text-[11px] font-medium text-primary underline-offset-2 hover:underline"
                          onClick={() =>
                            setHoldEdit({
                              unitId: unit.id,
                              heldFor: hold?.heldFor ?? "",
                              offerNumber: hold?.offerNumber ?? "",
                              until: (hold?.until ?? "").slice(0, 10),
                            })
                          }
                          type="button"
                        >
                          {hold ? "Change hold" : "Hold this unit"}
                        </button>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5">
                      <span>{building ? `Building ${building.code}` : "—"}</span>
                      {effectiveType ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {effectiveType.name}
                          {unit.building_type_id ? " (unit plan)" : ""}
                        </span>
                      ) : null}
                      {unit.floor_plan_path ? (
                        <span className="mt-0.5 block text-[11px] font-medium text-primary">
                          Custom floor drawing
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      <span>
                        {unit.area} m² · {unit.bedrooms} bd
                      </span>
                      {unit.finishing || unit.delivery_period ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {[unit.finishing, unit.delivery_period].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 font-medium tabular-nums">
                      {formatCurrency(unit.list_price, unitCurrency(unit))}
                    </td>
                    <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                      {unit.garage_price > 0
                        ? formatCurrency(unit.garage_price, unitCurrency(unit))
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-muted-foreground tabular-nums">
                      {unit.price_valid_until ? formatDate(unit.price_valid_until) : "No expiry"}
                    </td>
                    <td className="px-4 py-3.5">
                      {isAdmin ? (
                        <Select
                          onValueChange={(value) => void changeUnitStatus(unit, value)}
                          value={unit.status}
                        >
                          <SelectTrigger
                            aria-label={`Availability for ${unit.code}`}
                            className="h-8 w-32 text-xs capitalize"
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={`size-2 rounded-full ${statusDotClass(unit.status)}`}
                              />
                              <SelectValue />
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="available">Available</SelectItem>
                            <SelectItem value="reserved">Reserved</SelectItem>
                            <SelectItem value="sold">Sold</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-xs font-medium capitalize">
                          <span className={`size-2 rounded-full ${statusDotClass(unit.status)}`} />
                          {unit.status}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {unit.status === "available" ? (
                          <Button
                            asChild
                            className="h-8 whitespace-nowrap"
                            size="sm"
                            variant="outline"
                          >
                            <Link
                              search={{ projectId: unit.project_id, unitId: unit.id }}
                              to="/app/offers"
                            >
                              Create offer
                            </Link>
                          </Button>
                        ) : null}
                        {isAdmin ? (
                          <>
                            <Button
                              aria-label={`Edit ${unit.code}`}
                              className="size-8"
                              onClick={() => {
                                setEditingUnit(unit);
                                setEditFloorPlanPath(unit.floor_plan_path ?? null);
                                setFormOpen(false);
                                setCsvOpen(false);
                              }}
                              size="icon"
                              type="button"
                              variant="ghost"
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                            </Button>
                            {confirming ? (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  className="h-8 px-2 text-xs"
                                  onClick={() => void confirmRemoveUnit(unit)}
                                  size="sm"
                                  type="button"
                                  variant="destructive"
                                >
                                  Confirm
                                </Button>
                                <Button
                                  className="h-8 px-2 text-xs"
                                  onClick={() => setConfirmDeleteId(null)}
                                  size="sm"
                                  type="button"
                                  variant="ghost"
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                aria-label={`Delete ${unit.code}`}
                                className="size-8 text-muted-foreground hover:text-destructive"
                                onClick={() => setConfirmDeleteId(unit.id)}
                                size="icon"
                                type="button"
                                variant="ghost"
                              >
                                <Trash2 aria-hidden="true" className="size-3.5" />
                              </Button>
                            )}
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {holdEdit?.unitId === unit.id ? (
                    <tr className="bg-muted/20">
                      <td className="px-4 py-3" colSpan={isAdmin ? 9 : 8}>
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="text-xs font-medium">
                            Held for
                            <Input
                              className="mt-1 h-8 w-48"
                              onChange={(event) =>
                                setHoldEdit((current) =>
                                  current ? { ...current, heldFor: event.target.value } : current,
                                )
                              }
                              placeholder="Client name"
                              value={holdEdit.heldFor}
                            />
                          </label>
                          <label className="text-xs font-medium">
                            Offer number (optional)
                            <Input
                              className="mt-1 h-8 w-44"
                              onChange={(event) =>
                                setHoldEdit((current) =>
                                  current
                                    ? { ...current, offerNumber: event.target.value }
                                    : current,
                                )
                              }
                              placeholder="BADY-2026-0012"
                              value={holdEdit.offerNumber}
                            />
                          </label>
                          <label className="text-xs font-medium">
                            Held until
                            <Input
                              className="mt-1 h-8 w-40"
                              onChange={(event) =>
                                setHoldEdit((current) =>
                                  current ? { ...current, until: event.target.value } : current,
                                )
                              }
                              type="date"
                              value={holdEdit.until}
                            />
                          </label>
                          <Button
                            className="h-8"
                            disabled={holdBusy || !holdEdit.heldFor.trim()}
                            onClick={() => void saveHold(unit)}
                            size="sm"
                            type="button"
                          >
                            Save hold
                          </Button>
                          <Button
                            className="h-8"
                            disabled={holdBusy}
                            onClick={() => void clearHold(unit)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            Clear hold
                          </Button>
                          <Button
                            className="h-8"
                            onClick={() => setHoldEdit(null)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Cancel
                          </Button>
                          <p className="text-xs text-muted-foreground">
                            A hold is your decision. Creating an offer never sets or clears one.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {visibleUnits.length > UNIT_PAGE_SIZE ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 px-4 py-3 text-xs text-muted-foreground">
              <span>
                Showing {(safePageIndex * UNIT_PAGE_SIZE + 1).toLocaleString()}–
                {Math.min(
                  (safePageIndex + 1) * UNIT_PAGE_SIZE,
                  visibleUnits.length,
                ).toLocaleString()}{" "}
                of {visibleUnits.length.toLocaleString()} units
              </span>
              <div className="flex items-center gap-2">
                <Button
                  disabled={safePageIndex === 0}
                  onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Previous
                </Button>
                <span>
                  Page {(safePageIndex + 1).toLocaleString()} of {pageCount.toLocaleString()}
                </span>
                <Button
                  disabled={safePageIndex >= pageCount - 1}
                  onClick={() => setPageIndex((index) => Math.min(pageCount - 1, index + 1))}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
          {!visibleUnits.length ? (
            <div className="py-14 text-center">
              <Warehouse aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">No units match the current filters</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Try clearing the search query or switching building and availability filters.
              </p>
              {search || buildingFilter !== "all" || statusFilter !== "all" ? (
                <Button
                  className="mt-4 whitespace-nowrap"
                  onClick={() => {
                    setSearch("");
                    setBuildingFilter("all");
                    setStatusFilter("all");
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Reset filters
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SummaryCell({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{label}</p>
        {icon ? (
          <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="mt-3.5 font-display text-3xl leading-none tabular-nums">{value}</p>
      <p className="mt-2 text-xs text-muted-foreground tabular-nums">{detail}</p>
    </div>
  );
}

function statusDotClass(status: string): string {
  if (status === "available") return "bg-emerald-500";
  if (status === "reserved") return "bg-amber-500";
  return "bg-rose-500";
}

function parseUnitStatus(raw: string): Unit["status"] {
  if (raw === "reserved" || raw === "sold") return raw;
  return "available";
}

function parseMaintenanceBase(raw: string): Unit["maintenance_base"] {
  if (raw === "list_price") return "list_price";
  if (raw === "plan_price") return "plan_price";
  return "list_plus_garage";
}


function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function SortableHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  return (
    <button
      className={`inline-flex items-center gap-1 font-medium transition-colors hover:text-foreground ${
        active ? "text-foreground" : "text-muted-foreground"
      }`}
      onClick={onClick}
      type="button"
    >
      <span>{label}</span>
      {active ? (
        dir === "asc" ? (
          <ArrowUp aria-hidden="true" className="size-3.5" />
        ) : (
          <ArrowDown aria-hidden="true" className="size-3.5" />
        )
      ) : (
        <ArrowUpDown aria-hidden="true" className="size-3 opacity-50" />
      )}
    </button>
  );
}



function escapeCsvCell(value: string): string {
  if (/[,"\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function triggerCsvDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const id = `unit-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}
    </div>
  );
}
