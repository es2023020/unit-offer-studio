import * as React from "react";
import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { persistIfSignedIn } from "@/lib/workspace-write";
import { savePlanDelete, savePlanDuplicate, savePlanPatch } from "@/lib/workspace-actions";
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
import { Toasts } from "@/components/ui/toasts";
import { useCurrentRole } from "@/hooks/use-current-role";
import {
  formatCurrency,
  formatDate,
  signedAssetUrl,
  todayIsoDate,
  type PlanRecord,
  type Unit,
} from "@/lib/app-data";
import {
  buildPaymentSchedule,
  validatePaymentPlan,
  type OfferUnit,
  type PaymentPlan,
  type PaymentScheduleRow,
  type PaymentTimingMode,
} from "@/lib/offer-engine";
import {
  CADENCE_LABEL,
  derivePlanTerms,
  derivedPlanName,
  entryFromExtraction,
  importedPlanLabel,
  roundingNote,
  type PlanCadence,
} from "@/lib/payment-plan-terms";
import { handoverWords } from "@/lib/schedule-labels";
import type { AiExtractedPlan } from "@/lib/openrouter-models";
import { downloadPaymentPlansPdf } from "@/lib/offer-pdf";
import { fileToBoundedDataUrl, runOpenRouterTask } from "@/lib/openrouter-client";
import { extractPdfContent } from "@/lib/pdf-pages";
import {
  createPaymentPlan,
  deletePaymentPlan,
  duplicatePaymentPlan,
  getWorkspaceSettings,
  listPaymentPlans,
  listProjects,
  listUnits,
  updatePaymentPlan,
} from "@/lib/workspace-store";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";

const defaultScheduleRows: PaymentScheduleRow[] = [
  {
    label: "Down payment",
    percentage: 15,
    installments: 1,
    remainder: false,
    deliveryMilestone: false,
  },
  {
    label: "Quarterly installment",
    percentage: null,
    installments: 6,
    remainder: true,
    deliveryMilestone: false,
  },
  {
    label: "Handover milestone",
    percentage: 25,
    installments: 1,
    remainder: false,
    deliveryMilestone: true,
  },
];

export const Route = createFileRoute("/_authenticated/app/plans")({
  head: () => ({
    meta: [
      { title: "Payment plans · Unit Offer Studio" },
      {
        name: "description",
        content: "Create valid payment schedules with exact installment totals.",
      },
      { property: "og:title", content: "Payment plans · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Create valid payment schedules with exact installment totals.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () =>
    await loadWorkspaceSlice(() => ({
      projects: listProjects(),
      units: listUnits(),
      plans: listPaymentPlans(),
    })),
  component: PlansPage,
});

function PlansPage() {
  const { projects, units, plans } = Route.useLoaderData();
  const router = useRouter();
  const role = useCurrentRole();
  const isAdmin = role === "admin";

  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [planName, setPlanName] = useState("");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [monthsBetween, setMonthsBetween] = useState("3");
  const [garageInstallments, setGarageInstallments] = useState("1");
  const [validityStart, setValidityStart] = useState("");
  const [validityEnd, setValidityEnd] = useState("");
  const [rows, setRows] = useState<PaymentScheduleRow[]>(defaultScheduleRows);
  // The terms as he states them, before anything is saved: down payment, years,
  // cadence, the optional handover year and any other term in his own words.
  const [quickDownPercent, setQuickDownPercent] = useState("");
  const [quickDownAmount, setQuickDownAmount] = useState("");
  const [quickYears, setQuickYears] = useState("");
  const [quickCadence, setQuickCadence] = useState<PlanCadence | "">("");
  const [quickHandoverYear, setQuickHandoverYear] = useState("");
  const [quickExtra, setQuickExtra] = useState("");
  const [appliesTo, setAppliesTo] = useState<string[]>([]);
  const [previewUnitId, setPreviewUnitId] = useState("");
  const [aiPlanText, setAiPlanText] = useState("");
  // A document can state more than one plan. The first fills the form; the rest wait
  // here until he picks one, and only the plan in the form is ever saved.
  const [planAlternatives, setPlanAlternatives] = useState<AiExtractedPlan[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  // What the importer read, held apart from the form so he can see it before saving
  // and correct one row rather than pasting the whole document again.
  const [dropActive, setDropActive] = useState(false);
  const [lastExtraction, setLastExtraction] = useState<{
    name: string;
    downPaymentPercent: number | null;
    years: number | null;
    handoverYear: number | null;
    extraTerm: string;
    rows: PaymentScheduleRow[];
  } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const project = projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const projectUnits = useMemo(
    () => units.filter((unit) => unit.project_id === project?.id),
    [units, project?.id],
  );
  const availableProjectUnits = useMemo(
    () => projectUnits.filter((unit) => unit.status === "available"),
    [projectUnits],
  );
  const projectPlans = useMemo(
    () => plans.filter((plan) => plan.project_id === project?.id),
    [plans, project?.id],
  );

  const sampleUnit =
    availableProjectUnits.find((unit) => unit.id === previewUnitId) ??
    availableProjectUnits[0] ??
    null;

  const fixedPercentSum = rows
    .filter((row) => !row.remainder)
    .reduce((sum, row) => sum + (row.percentage ?? 0), 0);
  const remainderExists = rows.some((row) => row.remainder);
  const remainderPercent = Math.max(0, Math.round((100 - fixedPercentSum) * 100) / 100);
  const deliveryCount = rows.filter((row) => row.deliveryMilestone).length;

  const draftPlan: PaymentPlan = useMemo(
    () => ({
      name: planName,
      discountPercent: Number(discountPercent || 0),
      startDate,
      monthsBetweenInstallments: Number(monthsBetween || 1),
      scheduleRows: rows,
      garageInstallments: Number(garageInstallments || 1),
      validityStart: validityStart || null,
      validityEnd: validityEnd || null,
    }),
    [
      planName,
      discountPercent,
      startDate,
      monthsBetween,
      rows,
      garageInstallments,
      validityStart,
      validityEnd,
    ],
  );
  const draftValidationErrors = validatePaymentPlan(draftPlan);
  const livePreviewSchedule = useMemo(() => {
    if (!sampleUnit || draftValidationErrors.length > 0) return null;
    try {
      return buildPaymentSchedule(toOfferUnit(sampleUnit), draftPlan);
    } catch {
      return null;
    }
  }, [sampleUnit, draftPlan, draftValidationErrors.length]);

  // What his terms come to. The preview below is built by the offer engine from the
  // same rows the plan saves, so the schedule on screen is the schedule the offer prints.
  const quickTerms = useMemo(
    () =>
      derivePlanTerms(
        {
          downPaymentPercent: quickDownPercent,
          downPaymentAmount: quickDownAmount,
          years: quickYears,
          cadence: quickCadence,
          handoverYear: quickHandoverYear,
          startDate,
          extra: quickExtra,
        },
        sampleUnit?.list_price ?? null,
      ),
    [
      quickDownPercent,
      quickDownAmount,
      quickYears,
      quickCadence,
      quickHandoverYear,
      startDate,
      quickExtra,
      sampleUnit?.list_price,
    ],
  );
  const quickStarted = Boolean(
    quickDownPercent.trim() ||
      quickDownAmount.trim() ||
      quickYears.trim() ||
      quickCadence ||
      quickHandoverYear.trim(),
  );
  const quickPreview = useMemo(() => {
    if (!quickTerms.ok || !sampleUnit) return null;
    try {
      return buildPaymentSchedule(toOfferUnit(sampleUnit), {
        name: derivedPlanName(quickTerms.terms),
        discountPercent: Number(discountPercent || 0),
        startDate,
        monthsBetweenInstallments: quickTerms.terms.monthsBetween,
        scheduleRows: quickTerms.terms.rows,
        garageInstallments: Number(garageInstallments || 1),
        validityStart: null,
        validityEnd: null,
      });
    } catch {
      return null;
    }
  }, [quickTerms, sampleUnit, discountPercent, startDate, garageInstallments]);

  function openNewForm() {
    setEditingPlanId(null);
    setPlanName("");
    setDiscountPercent("0");
    setStartDate(todayIsoDate());
    setMonthsBetween("3");
    setGarageInstallments("1");
    setValidityStart("");
    setValidityEnd("");
    setRows(defaultScheduleRows.map((row) => ({ ...row })));
    setQuickDownPercent("");
    setQuickDownAmount("");
    setQuickYears("");
    setQuickCadence("");
    setQuickHandoverYear("");
    setQuickExtra("");
    setPlanAlternatives([]);
    setAppliesTo([]);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEditForm(plan: PlanRecord) {
    setEditingPlanId(plan.id);
    setPlanName(plan.name);
    setDiscountPercent(String(plan.discount_percent));
    setStartDate(plan.start_date);
    setMonthsBetween(String(plan.months_between_installments));
    setGarageInstallments(String(plan.garage_installments));
    setValidityStart(plan.validity_start ?? "");
    setValidityEnd(plan.validity_end ?? "");
    setRows(
      Array.isArray(plan.schedule_rows) && plan.schedule_rows.length
        ? plan.schedule_rows.map((row) => ({ ...row }))
        : defaultScheduleRows.map((row) => ({ ...row })),
    );
    setQuickDownPercent("");
    setQuickDownAmount("");
    setQuickYears("");
    setQuickCadence("");
    setQuickHandoverYear("");
    setQuickExtra(plan.terms_note ?? "");
    setPlanAlternatives([]);
    setAppliesTo([...plan.applies_to_unit_ids]);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function updateRow(index: number, update: Partial<PaymentScheduleRow>) {
    setRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...update } : row)),
    );
  }

  function moveRow(index: number, direction: -1 | 1) {
    setRows((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.length) return current;
      const copy = [...current];
      const moved = copy[index];
      const swap = copy[targetIndex];
      if (!moved || !swap) return current;
      copy[index] = swap;
      copy[targetIndex] = moved;
      return copy;
    });
  }

  function applyQuickTerms() {
    if (!quickTerms.ok) {
      setError(quickTerms.problem);
      return;
    }
    const terms = quickTerms.terms;
    setRows(terms.rows.map((row) => ({ ...row })));
    setMonthsBetween(String(terms.monthsBetween));
    if (!planName.trim()) setPlanName(derivedPlanName(terms));
    setError("");
    setNotice("Schedule filled from your terms. Check the rows below, then save the plan.");
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    if (rows.some((row) => !row.label.trim())) {
      setError("Every payment row needs a label.");
      return;
    }
    const validationErrors = validatePaymentPlan(draftPlan);
    if (validationErrors.length) {
      setError(validationErrors.join(" "));
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const payload = {
        name: draftPlan.name.trim(),
        discount_percent: draftPlan.discountPercent,
        start_date: draftPlan.startDate,
        months_between_installments: draftPlan.monthsBetweenInstallments,
        schedule_rows: rows.map((row) => ({
          label: row.label.trim(),
          percentage: row.percentage,
          installments: row.installments,
          remainder: row.remainder,
          deliveryMilestone: row.deliveryMilestone,
          ...(row.timingMode ? { timingMode: row.timingMode } : {}),
          ...(row.timingMode === "months_after_start" && typeof row.offsetMonths === "number"
            ? { offsetMonths: row.offsetMonths }
            : {}),
          ...(row.timingMode === "custom_date" && row.customDate
            ? { customDate: row.customDate }
            : {}),
        })),
        delivery_milestone: rows.find((row) => row.deliveryMilestone)?.label.trim() ?? "Handover",
        garage_installments: draftPlan.garageInstallments,
        // His own wording for any other term, word for word, or nothing at all.
        terms_note: quickExtra.trim() ? quickExtra.trim() : null,
        validity_start: draftPlan.validityStart,
        validity_end: draftPlan.validityEnd,
        applies_to_unit_ids: appliesTo,
      };
      if (editingPlanId) {
        await savePlanPatch(editingPlanId, payload as unknown as Record<string, unknown>);
        setNotice(`Updated payment plan “${payload.name}”.`);
      } else {
        const createdPlan = createPaymentPlan({
          project_id: project.id,
          ...payload,
        });
        await persistIfSignedIn(
          "payment_plans",
          createdPlan as unknown as Record<string, unknown>,
        );
        setNotice(`Saved payment plan “${payload.name}”.`);
      }
      setFormOpen(false);
      setEditingPlanId(null);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save payment plan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate(plan: PlanRecord) {
    setError("");
    setNotice("");
    try {
      const copy = await savePlanDuplicate(plan.id);
      setNotice(`Duplicated “${copy.name}”.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not duplicate plan.");
    }
  }

  async function handleDelete(plan: PlanRecord) {
    setError("");
    setNotice("");
    try {
      await savePlanDelete(plan.id);
      setConfirmDeleteId(null);
      if (editingPlanId === plan.id) {
        setFormOpen(false);
        setEditingPlanId(null);
      }
      setNotice(`Deleted payment plan “${plan.name}”.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete plan.");
    }
  }

  async function handleExportPlansPdf() {
    if (!project || !projectPlans.length) return;
    setError("");
    setNotice("");
    setPdfBusy(true);
    try {
      const logoUrl = project.logo_path ? await signedAssetUrl(project.logo_path) : null;
      const filename = await downloadPaymentPlansPdf(project, projectPlans, sampleUnit, logoUrl);
      setNotice(`Exported ${filename}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export payment plans PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  function applyExtractedPlan(extracted: {
    name?: string;
    discountPercent?: number;
    monthsBetweenInstallments?: number;
    garageInstallments?: number;
    startDate?: string;
    validityEnd?: string;
    downPaymentPercent?: number;
    years?: number;
    handoverYear?: number;
    extraTerm?: string;
    scheduleRows: PaymentScheduleRow[];
  }) {
    if (extracted.name) setPlanName(extracted.name);
    if (typeof extracted.discountPercent === "number") {
      setDiscountPercent(String(extracted.discountPercent));
    }
    if (typeof extracted.monthsBetweenInstallments === "number") {
      setMonthsBetween(String(Math.max(1, extracted.monthsBetweenInstallments)));
    }
    if (typeof extracted.garageInstallments === "number") {
      setGarageInstallments(String(Math.max(1, extracted.garageInstallments)));
    }
    if (extracted.startDate) setStartDate(extracted.startDate);
    if (extracted.validityEnd) setValidityEnd(extracted.validityEnd);
    // When the document states the terms plainly, the form is filled the way he
    // would fill it and the schedule comes from the same derivation, so the builder
    // and the rows below never disagree. A document that only gives staged rows is
    // used as it states them, and the builder stays empty rather than guessing.
    const entry = entryFromExtraction(extracted, sampleUnit?.list_price ?? null, startDate);
    setLastExtraction({
      name: extracted.name ?? "",
      downPaymentPercent:
        typeof extracted.downPaymentPercent === "number" ? extracted.downPaymentPercent : null,
      years: typeof extracted.years === "number" ? extracted.years : null,
      handoverYear: typeof extracted.handoverYear === "number" ? extracted.handoverYear : null,
      extraTerm: extracted.extraTerm ?? "",
      rows: (entry ? entry.terms.rows : extracted.scheduleRows).map((row) => ({ ...row })),
    });
    if (entry) {
      setQuickDownPercent(entry.input.downPaymentPercent);
      setQuickDownAmount("");
      setQuickYears(entry.input.years);
      setQuickCadence(entry.input.cadence);
      setQuickHandoverYear(entry.input.handoverYear);
      setMonthsBetween(String(entry.terms.monthsBetween));
      setRows(entry.terms.rows.map((row) => ({ ...row })));
    } else {
      setQuickDownPercent("");
      setQuickDownAmount("");
      setQuickYears("");
      setQuickCadence("");
      setQuickHandoverYear("");
      if (extracted.scheduleRows.length) {
        setRows(extracted.scheduleRows.map((row) => ({ ...row })));
      }
    }
    setQuickExtra(extracted.extraTerm?.trim() ? extracted.extraTerm.trim() : "");
  }

  async function handleAiParsePlan(file?: File) {
    setError("");
    setNotice("");
    setAiBusy(true);
    try {
      if (file && (file.name.toLowerCase().endsWith(".json") || file.type === "application/json")) {
        const parsed = JSON.parse(await file.text()) as {
          name?: string;
          discountPercent?: number;
          discount_percent?: number;
          monthsBetweenInstallments?: number;
          months_between_installments?: number;
          garageInstallments?: number;
          garage_installments?: number;
          startDate?: string;
          start_date?: string;
          validityEnd?: string;
          validity_end?: string;
          scheduleRows?: PaymentScheduleRow[];
          schedule_rows?: PaymentScheduleRow[];
        };
        const rowsList = parsed.scheduleRows ?? parsed.schedule_rows ?? [];
        if (!Array.isArray(rowsList) || !rowsList.length) {
          throw new Error("The uploaded JSON does not include scheduleRows.");
        }
        applyExtractedPlan({
          ...(parsed.name ? { name: parsed.name } : {}),
          discountPercent: parsed.discountPercent ?? parsed.discount_percent ?? 0,
          monthsBetweenInstallments:
            parsed.monthsBetweenInstallments ?? parsed.months_between_installments ?? 3,
          garageInstallments: parsed.garageInstallments ?? parsed.garage_installments ?? 1,
          ...(parsed.startDate || parsed.start_date
            ? { startDate: parsed.startDate ?? parsed.start_date }
            : {}),
          ...(parsed.validityEnd || parsed.validity_end
            ? { validityEnd: parsed.validityEnd ?? parsed.validity_end }
            : {}),
          scheduleRows: rowsList,
        });
        setPlanAlternatives([]);
        setNotice(`Loaded payment plan from ${file.name}. Verify math and save.`);
        return;
      }

      let documentText = aiPlanText.trim();
      let imageDataUrls: string[] = [];

      if (file) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        const isImage = file.type.startsWith("image/");
        if (isPdf) {
          const pdfContent = await extractPdfContent(file, {
            maxTextPages: 6,
            maxImagePages: 2,
            scale: 1.35,
          });
          documentText = [documentText, pdfContent.text].filter(Boolean).join("\n\n");
          imageDataUrls = pdfContent.imageDataUrls;
        } else if (isImage) {
          imageDataUrls = [await fileToBoundedDataUrl(file)];
        } else {
          documentText = [documentText, await file.text()].filter(Boolean).join("\n\n");
        }
      }

      if (!documentText && !imageDataUrls.length) {
        setError("Paste payment terms or upload a PDF, image, text, or JSON file first.");
        return;
      }

      const settings = getWorkspaceSettings();
      const response = await runOpenRouterTask({
        task: "extract_plan",
        ...(settings.aiModel ? { model: settings.aiModel } : {}),
        ...(documentText ? { documentText } : {}),
        ...(imageDataUrls.length ? { imageDataUrls } : {}),
        context: {
          projectName: project?.name,
          defaultStartDate: startDate,
        },
      });
      if (response.task !== "extract_plan") {
        throw new Error("Unexpected response from the AI service.");
      }
      applyExtractedPlan(response.data);
      const alternatives = response.alternatives ?? [];
      setPlanAlternatives(alternatives);
      setNotice(
        alternatives.length
          ? `The document states ${alternatives.length + 1} plans. “${response.data.name}” is in the form; pick another below if you want that one instead.`
          : `AI parsed “${response.data.name}” into verified schedule rules. Review below and save.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not parse payment plan.");
    } finally {
      setAiBusy(false);
    }
  }

  if (!projects.length) {
    return (
      <div className="border-y border-border py-16 text-center">
        <CalendarClock aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
        <h1 className="mt-4 font-display text-4xl">Payment plans</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Add a project before creating a payment plan.
        </p>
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
          <p className="text-sm font-medium text-primary">Pricing rules</p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl">Payment plans</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Validated installment rules calculated reproducibly against each unit’s pricing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {projectPlans.length > 0 ? (
            <Button
              className="whitespace-nowrap"
              disabled={pdfBusy}
              onClick={() => void handleExportPlansPdf()}
              type="button"
              variant="outline"
            >
              <Download aria-hidden="true" /> {pdfBusy ? "Exporting PDF…" : "Export PDF"}
            </Button>
          ) : null}
          {isAdmin ? (
            <Button
              className="whitespace-nowrap"
              onClick={() => (formOpen ? setFormOpen(false) : openNewForm())}
              type="button"
            >
              <Plus aria-hidden="true" /> {formOpen ? "Close builder" : "New plan"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="max-w-sm">
        <Select
          onValueChange={(value) => {
            setProjectId(value);
            setFormOpen(false);
            setEditingPlanId(null);
          }}
          value={project?.id ?? ""}
        >
          <SelectTrigger aria-label="Choose project">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {projects.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Toasts
        error={error}
        notice={notice}
        onClearError={() => setError("")}
        onClearNotice={() => setNotice("")}
      />

      {formOpen && isAdmin ? (
        <form
          className="space-y-6 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6"
          onSubmit={(event) => void savePlan(event)}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border/80 pb-4">
            <div>
              <h2 className="text-lg font-semibold">
                {editingPlanId
                  ? `Edit payment plan · ${planName || "Untitled"}`
                  : "New payment plan"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Percentages must total 100% (either explicitly or via one remainder row) with one
                delivery milestone.
              </p>
            </div>
            <Button onClick={() => setFormOpen(false)} size="icon" type="button" variant="ghost">
              <X aria-hidden="true" />
            </Button>
          </div>

          <div className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
            <div>
              <h3 className="text-sm font-semibold">Build the schedule from your terms</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Give the down payment, the years and how often the instalments fall. The number of
                instalments, their dates and the split are worked out here. Nothing is saved until
                you save the plan.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Field label="Down payment (%)">
                <Input
                  inputMode="decimal"
                  onChange={(e) => {
                    setQuickDownPercent(e.target.value);
                    if (e.target.value.trim()) setQuickDownAmount("");
                  }}
                  placeholder="e.g. 10"
                  value={quickDownPercent}
                />
              </Field>
              <Field label="Down payment amount">
                <Input
                  inputMode="decimal"
                  onChange={(e) => {
                    setQuickDownAmount(e.target.value);
                    if (e.target.value.trim()) setQuickDownPercent("");
                  }}
                  placeholder="e.g. 1,500,000"
                  value={quickDownAmount}
                />
              </Field>
              <Field label="Years">
                <Input
                  inputMode="decimal"
                  onChange={(e) => setQuickYears(e.target.value)}
                  placeholder="e.g. 6"
                  value={quickYears}
                />
              </Field>
              <div className="space-y-2">
                <Label htmlFor="plan-quick-cadence">Instalments fall</Label>
                <Select
                  onValueChange={(value) => setQuickCadence(value as PlanCadence)}
                  value={quickCadence || ""}
                >
                  <SelectTrigger id="plan-quick-cadence">
                    <SelectValue placeholder="Monthly, quarterly or yearly" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">{CADENCE_LABEL.monthly}</SelectItem>
                    <SelectItem value="quarterly">{CADENCE_LABEL.quarterly}</SelectItem>
                    <SelectItem value="yearly">{CADENCE_LABEL.yearly}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Field label="Handover year (optional)">
                <Input
                  inputMode="numeric"
                  onChange={(e) => setQuickHandoverYear(e.target.value)}
                  placeholder="e.g. 2029"
                  value={quickHandoverYear}
                />
              </Field>
              <Field label="Any other term (prints as you type it)">
                <Input
                  onChange={(e) => setQuickExtra(e.target.value)}
                  placeholder="e.g. 3% on delivery"
                  value={quickExtra}
                />
              </Field>
            </div>
            {quickStarted && !quickTerms.ok ? (
              <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>{quickTerms.problem}</span>
              </p>
            ) : null}
            {quickTerms.ok ? (
              <div className="space-y-3 rounded-lg border border-border/70 bg-card p-3">
                <div>
                  <p className="text-xs font-medium">{quickTerms.terms.summary}</p>
                  {quickPreview ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {handoverWords(quickPreview.installments)}
                      {quickPreview.installments.find((row) => row.deliveryMilestone)
                        ? ` Handover date ${formatDate(
                            quickPreview.installments.find((row) => row.deliveryMilestone)!.date,
                          )}.`
                        : ""}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Dates and amounts need a unit to price the plan against, and this project has
                      no unit yet. The count above is what can be checked here.
                    </p>
                  )}
                  {quickExtra.trim() ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Other term, word for word: "{quickExtra.trim()}"
                    </p>
                  ) : null}
                </div>
                {quickPreview ? (
                  <p className="text-xs text-muted-foreground">
                    On {sampleUnit?.code}: price{" "}
                    {formatCurrency(quickPreview.planPrice, project?.currency ?? "USD")}
                    {quickPreview.garagePrice > 0
                      ? ` · garage ${formatCurrency(
                          quickPreview.garagePrice,
                          project?.currency ?? "USD",
                        )} paid with the down payment`
                      : ""}
                  </p>
                ) : null}
                {quickPreview ? (
                  <div className="max-h-56 overflow-auto rounded-md border border-border/60">
                    <table className="w-full text-xs tabular-nums">
                      <thead className="sticky top-0 bg-muted/60">
                        <tr>
                          <th className="px-2 py-1.5 text-left font-medium">#</th>
                          <th className="px-2 py-1.5 text-left font-medium">Date</th>
                          <th className="px-2 py-1.5 text-left font-medium">Payment</th>
                          <th className="px-2 py-1.5 text-right font-medium">Share</th>
                          <th className="px-2 py-1.5 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {quickPreview.installments.map((row) => (
                          <tr className="border-t border-border/50" key={`${row.number}-${row.date}`}>
                            <td className="px-2 py-1.5">{row.number}</td>
                            <td className="px-2 py-1.5">{formatDate(row.date)}</td>
                            <td className="px-2 py-1.5">
                              {row.label}
                              {row.deliveryMilestone ? " · handover" : ""}
                            </td>
                            <td className="px-2 py-1.5 text-right">{row.percentage.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right">
                              {formatCurrency(row.totalAmount, project?.currency ?? "USD")}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t border-border/70 font-medium">
                          <td className="px-2 py-1.5" colSpan={4}>
                            Scheduled total
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            {formatCurrency(
                              quickPreview.installments.reduce(
                                (sum, row) => sum + row.totalAmount,
                                0,
                              ),
                              project?.currency ?? "USD",
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {quickPreview ? (
                  <p className="text-xs text-muted-foreground">
                    {roundingNote(project?.currency ?? "USD")}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={applyQuickTerms} size="sm" type="button">
                    Use this schedule
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Fills the rows below. You can still edit them before saving.
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Sparkles aria-hidden="true" className="size-3.5" /> Read a plan from a document
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Two ways in: drop the developer&rsquo;s document, or paste the terms. Either one
                fills the builder below, and nothing is saved until you save it.
              </p>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <label
                className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                  dropActive
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:border-primary/50"
                } ${aiBusy ? "opacity-60" : ""}`}
                onDragLeave={() => setDropActive(false)}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!aiBusy) setDropActive(true);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDropActive(false);
                  if (aiBusy) return;
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) void handleAiParsePlan(dropped);
                }}
              >
                <input
                  accept=".pdf,application/pdf,image/*,.json,application/json,.txt,.csv"
                  className="sr-only"
                  disabled={aiBusy}
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    if (selected) void handleAiParsePlan(selected);
                    event.target.value = "";
                  }}
                  type="file"
                />
                <Upload aria-hidden="true" className="size-4 text-primary" />
                <span className="text-xs font-medium">
                  {aiBusy ? "Reading the document…" : "Drop a PDF or screenshot here, or click to choose"}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  PDF, screenshot (PNG/JPG), Word-free text, CSV, or a JSON plan. Up to 8 MB.
                </span>
              </label>
              <div className="flex flex-col gap-2">
                <Textarea
                  aria-label="Paste developer payment terms for AI parsing"
                  className="min-h-24 flex-1 bg-card text-xs"
                  onChange={(event) => setAiPlanText(event.target.value)}
                  placeholder="Paste the terms as the developer wrote them. Example: 10% down payment on booking, 10% after 3 months, 60% over 12 quarterly installments, 20% at handover with 5% cash discount"
                  value={aiPlanText}
                />
                <Button
                  className="shrink-0 whitespace-nowrap"
                  disabled={aiBusy || !aiPlanText.trim()}
                  onClick={() => void handleAiParsePlan()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Sparkles aria-hidden="true" className="size-3.5" />{" "}
                  {aiBusy ? "Reading the terms…" : "Read the pasted terms"}
                </Button>
              </div>
            </div>
            {planAlternatives.length ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-card px-3 py-2">
                <span className="text-xs font-medium">This document also states:</span>
                {planAlternatives.map((alternative, index) => (
                  <Button
                    key={`${alternative.name}-${index}`}
                    onClick={() => {
                      applyExtractedPlan(alternative);
                      setNotice(
                        `"${alternative.name}" is now in the form. Nothing is saved until you save the plan.`,
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {importedPlanLabel(alternative)}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          {lastExtraction ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 aria-hidden="true" className="size-3.5" /> What the importer read
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Check it here first. Every row below can be corrected by hand, and nothing is
                    saved until you save the plan.
                  </p>
                </div>
                <Button
                  onClick={() => {
                    document
                      .getElementById("plan-schedule-rows")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Pencil aria-hidden="true" className="size-3.5" /> Edit the rows
                </Button>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">Plan</dt>
                  <dd className="font-medium">{lastExtraction.name || planName || "Unnamed"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Down payment</dt>
                  <dd className="font-medium tabular-nums">
                    {lastExtraction.downPaymentPercent !== null
                      ? `${lastExtraction.downPaymentPercent}%`
                      : "Not stated"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Years</dt>
                  <dd className="font-medium tabular-nums">
                    {lastExtraction.years !== null ? lastExtraction.years : "Not stated"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Handover</dt>
                  <dd className="font-medium tabular-nums">
                    {lastExtraction.handoverYear !== null ? lastExtraction.handoverYear : "Not stated"}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 overflow-x-auto rounded-lg border border-border/80 bg-card">
                <table className="w-full min-w-[520px] text-left text-xs tabular-nums">
                  <thead className="border-b border-border/80 bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Row</th>
                      <th className="px-3 py-1.5 font-medium text-right">Share</th>
                      <th className="px-3 py-1.5 font-medium text-right">Installments</th>
                      <th className="px-3 py-1.5 font-medium">Timing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/80">
                    {lastExtraction.rows.map((row, index) => (
                      <tr key={`read-row-${index}`}>
                        <td className="px-3 py-1.5">{row.label || `Row ${index + 1}`}</td>
                        <td className="px-3 py-1.5 text-right">
                          {row.remainder ? "Remainder" : `${(row.percentage ?? 0).toFixed(2)}%`}
                        </td>
                        <td className="px-3 py-1.5 text-right">{row.installments}</td>
                        <td className="px-3 py-1.5">
                          {row.deliveryMilestone
                            ? "At delivery"
                            : row.timingMode === "months_after_start" && row.offsetMonths
                              ? `${row.offsetMonths} months after the first payment`
                              : row.timingMode === "custom_date" && row.customDate
                                ? `On ${row.customDate}`
                                : row.timingMode === "immediate"
                                  ? "On booking"
                                  : "In sequence"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lastExtraction.extraTerm ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Also stated, kept as written: <span className="font-medium">{lastExtraction.extraTerm}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Plan name">
              <Input
                autoFocus
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="Standard Construction Plan"
                required
                value={planName}
              />
            </Field>
            <Field label="Price discount (%)">
              <Input
                max="100"
                min="0"
                onChange={(e) => setDiscountPercent(e.target.value)}
                required
                step="0.01"
                type="number"
                value={discountPercent}
              />
            </Field>
            <Field label="First payment date">
              <Input
                onChange={(e) => setStartDate(e.target.value)}
                required
                type="date"
                value={startDate}
              />
            </Field>
            <Field label="Months between installments">
              <Input
                min="1"
                onChange={(e) => setMonthsBetween(e.target.value)}
                required
                type="number"
                value={monthsBetween}
              />
            </Field>
            <Field label="Garage installments">
              <Input
                min="1"
                onChange={(e) => setGarageInstallments(e.target.value)}
                required
                type="number"
                value={garageInstallments}
              />
            </Field>
            <Field label="Plan starts being valid">
              <Input
                onChange={(e) => setValidityStart(e.target.value)}
                type="date"
                value={validityStart}
              />
            </Field>
            <Field label="Plan valid through">
              <Input
                onChange={(e) => setValidityEnd(e.target.value)}
                type="date"
                value={validityEnd}
              />
            </Field>
          </div>

          <div id="plan-schedule-rows" className="scroll-mt-24">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-medium">Payment schedule rows</h3>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Fixed allocated: {fixedPercentSum}% ·{" "}
                  {remainderExists ? `Remainder row: ${remainderPercent}%` : "No remainder row"} ·
                  Delivery milestones: {deliveryCount}/1
                </p>
              </div>
              <Button
                onClick={() =>
                  setRows((current) => [
                    ...current,
                    {
                      label: "",
                      percentage: 0,
                      installments: 1,
                      remainder: false,
                      deliveryMilestone: false,
                    },
                  ])
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <Plus aria-hidden="true" /> Add row
              </Button>
            </div>

            <div
              className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                draftValidationErrors.length === 0
                  ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
                  : "border-amber-500/40 bg-amber-500/5 text-foreground"
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                {draftValidationErrors.length === 0 ? (
                  <>
                    <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" />
                    Schedule rule valid · 100% allocated · Delivery milestone set
                  </>
                ) : (
                  <>
                    <AlertCircle aria-hidden="true" className="size-4 text-amber-600" />
                    {draftValidationErrors[0]}
                  </>
                )}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {remainderExists
                  ? `${fixedPercentSum}% fixed + ${remainderPercent}% remainder`
                  : `${fixedPercentSum}% of 100% allocated`}
              </span>
            </div>

            <div className="space-y-2.5">
              {rows.map((row, index) => {
                const timingMode: PaymentTimingMode = row.timingMode ?? "sequence";
                return (
                  <div
                    className="space-y-3 rounded-lg border border-border/80 bg-muted/20 p-3.5"
                    key={`row-${index}`}
                  >
                    <div className="grid gap-3 sm:grid-cols-[minmax(140px,1.2fr)_110px_110px_auto_auto_auto] sm:items-end">
                      <Field label="Payment label">
                        <Input
                          onChange={(event) => updateRow(index, { label: event.target.value })}
                          placeholder="Down payment"
                          required
                          value={row.label}
                        />
                      </Field>
                      <Field label="Percent (%)">
                        <Input
                          disabled={row.remainder}
                          max="100"
                          min="0"
                          onChange={(event) =>
                            updateRow(index, { percentage: Number(event.target.value) })
                          }
                          step="0.01"
                          type="number"
                          value={row.remainder ? "" : (row.percentage ?? 0)}
                        />
                      </Field>
                      <Field label="Installments">
                        <Input
                          disabled={row.deliveryMilestone}
                          min="1"
                          onChange={(event) =>
                            updateRow(index, { installments: Number(event.target.value) })
                          }
                          type="number"
                          value={row.installments}
                        />
                      </Field>
                      <label className="flex h-9 items-center gap-2 text-xs text-muted-foreground">
                        <input
                          className="size-4 shrink-0"
                          checked={row.remainder}
                          onChange={(event) =>
                            updateRow(index, {
                              remainder: event.target.checked,
                              percentage: event.target.checked ? null : 0,
                            })
                          }
                          type="checkbox"
                        />
                        Remainder
                      </label>
                      <label className="flex h-9 items-center gap-2 text-xs text-muted-foreground">
                        <input
                          className="size-4 shrink-0"
                          checked={row.deliveryMilestone}
                          onChange={(event) =>
                            updateRow(index, {
                              deliveryMilestone: event.target.checked,
                              installments: event.target.checked ? 1 : row.installments,
                            })
                          }
                          type="checkbox"
                        />
                        At delivery
                      </label>
                      <div className="flex items-center justify-end gap-0.5">
                        <Button
                          aria-label={`Move payment row ${index + 1} up`}
                          className="h-9 w-8"
                          disabled={index === 0}
                          onClick={() => moveRow(index, -1)}
                          size="icon"
                          title="Move rule up"
                          type="button"
                          variant="ghost"
                        >
                          <ArrowUp aria-hidden="true" className="size-3.5" />
                        </Button>
                        <Button
                          aria-label={`Move payment row ${index + 1} down`}
                          className="h-9 w-8"
                          disabled={index === rows.length - 1}
                          onClick={() => moveRow(index, 1)}
                          size="icon"
                          title="Move rule down"
                          type="button"
                          variant="ghost"
                        >
                          <ArrowDown aria-hidden="true" className="size-3.5" />
                        </Button>
                        <Button
                          aria-label={`Remove payment row ${index + 1}`}
                          className="h-9 w-8 text-muted-foreground hover:text-destructive"
                          disabled={rows.length <= 1}
                          onClick={() =>
                            setRows((current) =>
                              current.filter((_, rowIndex) => rowIndex !== index),
                            )
                          }
                          size="icon"
                          title="Remove rule"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-2.5 text-xs">
                      <span className="font-medium text-muted-foreground">Schedule timing:</span>
                      <Select
                        onValueChange={(value) => {
                          const nextMode = value as PaymentTimingMode;
                          updateRow(index, {
                            timingMode: nextMode,
                            ...(nextMode === "months_after_start"
                              ? { offsetMonths: row.offsetMonths ?? 6 }
                              : {}),
                            ...(nextMode === "custom_date"
                              ? { customDate: row.customDate ?? startDate }
                              : {}),
                          });
                        }}
                        value={timingMode}
                      >
                        <SelectTrigger
                          aria-label={`Timing for row ${index + 1}`}
                          className="h-8 w-52 bg-card text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sequence">Sequential (next period)</SelectItem>
                          <SelectItem value="immediate">Immediate (start date)</SelectItem>
                          <SelectItem value="months_after_start">
                            Months after start date
                          </SelectItem>
                          <SelectItem value="custom_date">Fixed calendar date</SelectItem>
                        </SelectContent>
                      </Select>
                      {timingMode === "months_after_start" ? (
                        <div className="flex items-center gap-2">
                          <Label
                            className="text-xs text-muted-foreground"
                            htmlFor={`row-offset-${index}`}
                          >
                            Offset (months)
                          </Label>
                          <Input
                            className="h-8 w-24 bg-card text-xs tabular-nums"
                            id={`row-offset-${index}`}
                            min="0"
                            onChange={(event) =>
                              updateRow(index, {
                                offsetMonths: Math.max(0, Number(event.target.value) || 0),
                              })
                            }
                            type="number"
                            value={row.offsetMonths ?? 0}
                          />
                        </div>
                      ) : null}
                      {timingMode === "custom_date" ? (
                        <div className="flex items-center gap-2">
                          <Label
                            className="text-xs text-muted-foreground"
                            htmlFor={`row-date-${index}`}
                          >
                            Start date
                          </Label>
                          <Input
                            className="h-8 w-40 bg-card text-xs tabular-nums"
                            id={`row-date-${index}`}
                            onChange={(event) =>
                              updateRow(index, { customDate: event.target.value })
                            }
                            type="date"
                            value={row.customDate ?? startDate}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {projectUnits.length ? (
            <fieldset>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <legend className="text-sm font-medium">Unit scope</legend>
                <div className="flex gap-2">
                  <Button
                    className="h-7 text-xs"
                    onClick={() => setAppliesTo(projectUnits.map((u) => u.id))}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Select all
                  </Button>
                  <Button
                    className="h-7 text-xs"
                    onClick={() => setAppliesTo([])}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Apply to all units
                  </Button>
                </div>
              </div>
              <p className="mb-3 text-xs text-muted-foreground">
                Leave all unchecked to make this plan eligible for every unit in {project?.name}.
              </p>
              <div className="grid max-h-40 gap-2 overflow-y-auto border-y border-border py-3 sm:grid-cols-2 xl:grid-cols-4">
                {projectUnits.map((unit) => (
                  <label className="flex items-center gap-2 text-sm" key={unit.id}>
                    <input
                      checked={appliesTo.includes(unit.id)}
                      onChange={(event) =>
                        setAppliesTo((current) =>
                          event.target.checked
                            ? [...current, unit.id]
                            : current.filter((id) => id !== unit.id),
                        )
                      }
                      type="checkbox"
                    />
                    <span className="truncate">{unit.code}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {sampleUnit && project ? (
            <div className="rounded-xl border border-border/80 bg-muted/25 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Live schedule verification</p>
                  <p className="text-xs text-muted-foreground">
                    Preview exact calculated installments on a sample unit before saving.
                  </p>
                </div>
                <Select onValueChange={setPreviewUnitId} value={sampleUnit.id}>
                  <SelectTrigger
                    aria-label="Sample unit for schedule preview"
                    className="h-8 w-52 bg-card text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableProjectUnits.map((unit) => (
                      <SelectItem key={unit.id} value={unit.id}>
                        {unit.code} · {formatCurrency(unit.list_price, project.currency)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {livePreviewSchedule ? (
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap gap-5 text-xs tabular-nums">
                    <span>
                      Discounted price:{" "}
                      <strong>
                        {formatCurrency(livePreviewSchedule.planPrice, project.currency)}
                      </strong>
                    </span>
                    <span>
                      Garage:{" "}
                      <strong>
                        {formatCurrency(livePreviewSchedule.garagePrice, project.currency)}
                      </strong>
                    </span>
                    <span>
                      Maintenance:{" "}
                      <strong>
                        {formatCurrency(livePreviewSchedule.maintenanceAmount, project.currency)}
                      </strong>
                    </span>
                    <span>
                      Installments: <strong>{livePreviewSchedule.installments.length}</strong>
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-border/80 bg-card">
                    <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                      <thead className="border-b border-border/80 bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">#</th>
                          <th className="px-3 py-2 font-medium">Installment</th>
                          <th className="px-3 py-2 font-medium">Date</th>
                          <th className="px-3 py-2 font-medium">Share</th>
                          <th className="px-3 py-2 font-medium text-right">Unit</th>
                          <th className="px-3 py-2 font-medium text-right">Garage</th>
                          <th className="px-3 py-2 font-medium text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/80">
                        {livePreviewSchedule.installments.map((item) => (
                          <tr className="hover:bg-muted/20" key={item.number}>
                            <td className="px-3 py-2 text-muted-foreground">{item.number}</td>
                            <td className="px-3 py-2 font-medium">
                              {item.label}
                              {item.deliveryMilestone ? " (Delivery)" : ""}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {formatDate(item.date)}
                            </td>
                            <td className="px-3 py-2">{item.percentage.toFixed(2)}%</td>
                            <td className="px-3 py-2 text-right">
                              {formatCurrency(item.amount, project.currency)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatCurrency(item.garageAmount, project.currency)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {formatCurrency(item.totalAmount, project.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-border bg-muted/35 font-semibold">
                        <tr>
                          <td className="px-3 py-2" colSpan={4}>
                            Total contract schedule
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatCurrency(livePreviewSchedule.planPrice, project.currency)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatCurrency(livePreviewSchedule.garagePrice, project.currency)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatCurrency(
                              livePreviewSchedule.planPrice + livePreviewSchedule.garagePrice,
                              project.currency,
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-destructive">
                  {draftValidationErrors[0] ??
                    "Complete the schedule fields above to preview calculations."}
                </p>
              )}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button onClick={() => setFormOpen(false)} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={busy} type="submit">
              {busy ? "Saving…" : editingPlanId ? "Update plan" : "Validate & save plan"}
            </Button>
          </div>
        </form>
      ) : null}

      <section className="divide-y divide-border/80 rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
        {projectPlans.length ? (
          projectPlans.map((plan) => (
            <PlanSummary
              confirmDelete={confirmDeleteId === plan.id}
              currency={project?.currency ?? "USD"}
              expanded={expandedPlanId === plan.id}
              isAdmin={isAdmin}
              key={plan.id}
              onCancelDelete={() => setConfirmDeleteId(null)}
              onConfirmDelete={() => void handleDelete(plan)}
              onDuplicate={() => void handleDuplicate(plan)}
              onEdit={() => openEditForm(plan)}
              onRequestDelete={() => setConfirmDeleteId(plan.id)}
              onToggleExpand={() =>
                setExpandedPlanId((curr) => (curr === plan.id ? null : plan.id))
              }
              plan={plan}
              sampleUnit={availableProjectUnits[0] ?? null}
              units={projectUnits}
            />
          ))
        ) : (
          <div className="py-14 text-center">
            <CalendarClock aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
            <p className="mt-3 font-medium">No payment plans</p>
            <p className="mt-1 text-sm text-muted-foreground">
              This project has no payment plan yet. Open the builder and either drop the
              developer&rsquo;s document, paste the terms, or type the rows by hand. A plan is
              needed before any offer can quote an installment schedule.
            </p>
            {isAdmin ? (
              // A page that says "no payment plans" with no way to make one reads
              // as a missing feature, and a plan is required before any offer.
              <Button className="mt-5 whitespace-nowrap" onClick={openNewForm} type="button">
                <Plus aria-hidden="true" /> New plan
              </Button>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

function PlanSummary({
  plan,
  units,
  sampleUnit,
  currency,
  isAdmin,
  expanded,
  confirmDelete,
  onToggleExpand,
  onEdit,
  onDuplicate,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: {
  plan: PlanRecord;
  units: Unit[];
  sampleUnit: Unit | null;
  currency: string;
  isAdmin: boolean;
  expanded: boolean;
  confirmDelete: boolean;
  onToggleExpand: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  const rows = useMemo(
    () => (Array.isArray(plan.schedule_rows) ? plan.schedule_rows : []),
    [plan.schedule_rows],
  );
  const unitCodes = plan.applies_to_unit_ids.length
    ? units.filter((unit) => plan.applies_to_unit_ids.includes(unit.id)).map((unit) => unit.code)
    : [];

  const sampleSchedule = useMemo(() => {
    if (!expanded || !sampleUnit) return null;
    try {
      return buildPaymentSchedule(toOfferUnit(sampleUnit), {
        name: plan.name,
        discountPercent: plan.discount_percent,
        startDate: plan.start_date,
        monthsBetweenInstallments: plan.months_between_installments,
        scheduleRows: rows,
        garageInstallments: plan.garage_installments,
        validityStart: plan.validity_start,
        validityEnd: plan.validity_end,
      });
    } catch {
      return null;
    }
  }, [expanded, sampleUnit, plan, rows]);

  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold">{plan.name}</p>
          <p className="mt-1 text-sm text-muted-foreground tabular-nums">
            {plan.discount_percent}% discount · {rows.length} payment rule
            {rows.length === 1 ? "" : "s"} · every {plan.months_between_installments} month
            {plan.months_between_installments === 1 ? "" : "s"} · {plan.garage_installments} garage
            installment{plan.garage_installments === 1 ? "" : "s"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Applies to: {unitCodes.length ? unitCodes.join(", ") : "All project units"} · Starts{" "}
            {formatDate(plan.start_date)} ·{" "}
            {plan.validity_end ? `Valid through ${formatDate(plan.validity_end)}` : "No end date"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Button
            className="h-8 whitespace-nowrap"
            onClick={onToggleExpand}
            size="sm"
            type="button"
            variant="outline"
          >
            {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
            {expanded ? "Hide schedule" : "Inspect"}
          </Button>
          {isAdmin ? (
            <>
              <Button
                aria-label={`Edit ${plan.name}`}
                className="size-8"
                onClick={onEdit}
                size="icon"
                title="Edit plan"
                type="button"
                variant="ghost"
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </Button>
              <Button
                aria-label={`Duplicate ${plan.name}`}
                className="size-8"
                onClick={onDuplicate}
                size="icon"
                title="Duplicate plan"
                type="button"
                variant="ghost"
              >
                <Copy aria-hidden="true" className="size-3.5" />
              </Button>
              {confirmDelete ? (
                <div className="inline-flex items-center gap-1">
                  <Button
                    className="h-8 px-2 text-xs"
                    onClick={onConfirmDelete}
                    size="sm"
                    type="button"
                    variant="destructive"
                  >
                    Delete
                  </Button>
                  <Button
                    className="h-8 px-2 text-xs"
                    onClick={onCancelDelete}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  aria-label={`Delete ${plan.name}`}
                  className="size-8 text-muted-foreground hover:text-destructive"
                  onClick={onRequestDelete}
                  size="icon"
                  title="Delete plan"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              )}
            </>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="mt-4 space-y-4 border-t border-border/80 pt-4">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {rows.map((row, idx) => (
              <div
                className="rounded-lg border border-border/80 bg-muted/25 p-3 text-xs tabular-nums"
                key={`${plan.id}-r-${idx}`}
              >
                <p className="font-medium text-foreground">{row.label}</p>
                <p className="mt-1 text-muted-foreground">
                  {row.remainder ? "Remainder %" : `${row.percentage ?? 0}%`} · {row.installments}{" "}
                  installment
                  {row.installments === 1 ? "" : "s"} · {formatTimingLabel(row)}
                  {row.deliveryMilestone ? " · Delivery milestone" : ""}
                </p>
              </div>
            ))}
          </div>
          {sampleSchedule && sampleUnit ? (
            <div className="overflow-x-auto rounded-lg border border-border/80">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/50 px-3.5 py-2.5 text-xs">
                <span className="font-medium">Sample schedule on unit {sampleUnit.code}</span>
                <span className="text-muted-foreground tabular-nums">
                  Plan price {formatCurrency(sampleSchedule.planPrice, currency)} · Maintenance{" "}
                  {formatCurrency(sampleSchedule.maintenanceAmount, currency)}
                </span>
              </div>
              <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Installment</th>
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Share</th>
                    <th className="px-3 py-2 font-medium text-right">Unit</th>
                    <th className="px-3 py-2 font-medium text-right">Garage</th>
                    <th className="px-3 py-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sampleSchedule.installments.map((item) => (
                    <tr key={item.number}>
                      <td className="px-3 py-2 text-muted-foreground">{item.number}</td>
                      <td className="px-3 py-2 font-medium">
                        {item.label}
                        {item.deliveryMilestone ? " (Delivery)" : ""}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{formatDate(item.date)}</td>
                      <td className="px-3 py-2">{item.percentage.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right">
                        {formatCurrency(item.amount, currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatCurrency(item.garageAmount, currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatCurrency(item.totalAmount, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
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
    maintenanceBase: unit.maintenance_base,
  };
}

function formatTimingLabel(row: PaymentScheduleRow): string {
  if (row.timingMode === "immediate") return "Immediate";
  if (row.timingMode === "months_after_start") {
    return `Month +${row.offsetMonths ?? 0}`;
  }
  if (row.timingMode === "custom_date" && row.customDate) {
    return `Date ${formatDate(row.customDate)}`;
  }
  return "Sequential";
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const id = `plan-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}
    </div>
  );
}
