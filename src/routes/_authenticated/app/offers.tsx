import * as React from "react";
import { recalculateSnapshot } from "@/lib/offer-engine";
import { offerBuilderHoldLine } from "@/lib/unit-hold";
import { collectSnapshotAssetPaths } from "@/lib/asset-paths";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { printableDossier } from "@/lib/dossier-sources";
import {
  approveOfferOnServer,
  createOfferOnServer,
  recordWhatsappDraftOnServer,
  updateOfferOnServer,
} from "@/lib/offers-write";
import { UndoDeleteNotice } from "@/components/undo-delete-notice";
import { rememberDelete } from "@/lib/undoable-delete";
import { resolveSupabaseSignedUrlFor, uploadOfferPdfAsset } from "@/lib/supabase";
import {
  normaliseWhatsappNumber,
  offerLinkLifetimeSeconds,
  whatsappLink,
  whatsappOfferMessage,
} from "@/lib/whatsapp-offer";
import { hasServerSession, ServerWriteError } from "@/lib/workspace-write";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileText,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

import { ExtraCostsEditor } from "@/components/extra-costs-editor";
import { WhatsappSend, type WhatsappSendRequest } from "@/components/whatsapp-send";
import { OfferStatusControl } from "@/components/offer-status-control";
import { normaliseExtraCosts, type ExtraCost } from "@/lib/offer-extra-costs";
import { saveOfferEdit } from "@/lib/offer-edit";
import { matchPlanIds } from "@/lib/offer-plan-match";
import { planAvailability } from "@/lib/plan-availability";
import { offerFinancials, readFinancialPolicy } from "@/lib/offer-financial-policy";
import {
  clientChoicesAcrossProjects,
  matchedClientChoice,
  withClientRecord,
} from "@/lib/client-records";
import { saveProjectPatch } from "@/lib/workspace-actions";
import { offerValidUntilDefault, offerValidityHint } from "@/lib/offer-validity";
import { reviseSeed } from "@/lib/offer-revise";
import { saveNewOffer } from "@/lib/offer-create";
import { offerStartExtraCosts } from "@/lib/standard-extra-costs";
import { extraCostsCaption } from "@/lib/offer-extra-costs";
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
import { Toasts } from "@/components/ui/toasts";
import { useCurrentRole } from "@/hooks/use-current-role";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";
import {
  addDaysIso,
  formatCurrency,
  formatDate,
  signedAssetUrl,
  todayIsoDate,
  type Building,
  type BuildingType,
  type OfferRecord,
  type OfferStatus,
  type PlanRecord,
  type ProposalDossier,
  type RoomDimension,
  type Unit,
} from "@/lib/app-data";
import {
  buildPaymentSchedule,
  createOfferSnapshot,
  offerSetupIssues,
  validatePaymentPlan,
  validateUnitForOffer,
  type OfferSnapshotInput,
  type OfferUnit,
  type PaymentPlan,
} from "@/lib/offer-engine";
import { buildOfferPdfFile, clientCopyDroppedSpreads, downloadOfferPdf } from "@/lib/offer-pdf";
import { fetchOpenRouterStatus, runOpenRouterTask } from "@/lib/openrouter-client";
import { OPENROUTER_LANGUAGES } from "@/lib/openrouter-models";
import {
  offerIsHeldForApproval,
  offerStatusDotClassFor,
  offerStatusLabel,
} from "@/lib/offer-status";
import {
  buildOfferPagePlan,
  PROPOSAL_SLOTS,
  type StaticSlotKey,
} from "@/lib/proposal-sequence";
import {
  buildOffer,
  commitOffer,
  refreshWorkspace,
  deleteOffer,
  getCurrentUser,
  getWorkspaceSettings,
  listBrochurePages,
  listBuildingTypes,
  listBuildings,
  listOffers,
  listPaymentPlans,
  listProjects,
  listUnits,
  reviewOfferApproval,
  updateOfferFields,
  updateOfferStatus,
} from "@/lib/workspace-store";

/**
 * The dossier fields the preview prints. Read through the same strip the PDF uses, so a
 * seeded value cannot show on screen and be absent from the document - or the other way
 * round. The fallbacks that used to stand in here ("19840", "www.developer.example",
 * "Signature Hospitality Partner") were the template's own inventions, and they printed
 * on a real developer's cover.
 */
const NEW_CLIENT_OPTION = "__new_client__";

export function previewDossierFields(project: Record<string, unknown>): {
  dossier: Partial<ProposalDossier>;
  hotline: string;
  website: string;
  hotelBrand: string;
} {
  const dossier = printableDossier(project) as Partial<ProposalDossier>;
  return {
    dossier,
    hotline: dossier.hotline?.trim() || readText(project, "developer_phone") || "",
    website: dossier.website?.trim() || "",
    hotelBrand: dossier.hotel_brand?.trim() || "",
  };
}

/**
 * The offer's snapshot, recomputed from the plan it already holds, memoised on the offer
 * record. Returning a fresh object on every render gave the asset effect a new dependency
 * each time, so it re-ran, set state, and rendered again until React threw "Maximum update
 * depth exceeded" - the export never came back and printed nothing.
 */
export function usePreviewSnapshot(preview: OfferRecord | null): OfferSnapshotInput | null {
  return useMemo(() => (preview ? recalculateSnapshot(preview.snapshot) : null), [preview]);
}

export const Route = createFileRoute("/_authenticated/app/offers")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { projectId?: string; unitId?: string; offerId?: string } => ({
    ...(typeof search["projectId"] === "string" ? { projectId: search["projectId"] } : {}),
    ...(typeof search["unitId"] === "string" ? { unitId: search["unitId"] } : {}),
    ...(typeof search["offerId"] === "string" ? { offerId: search["offerId"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Offers · Unit Offer Studio" },
      {
        name: "description",
        content: "Prepare, save, and export client-ready PDF property offers.",
      },
      { property: "og:title", content: "Client offers · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Prepare, save, and export client-ready PDF property offers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () =>
    await loadWorkspaceSlice(() => ({
      projects: listProjects(),
      units: listUnits(),
      buildings: listBuildings(),
      buildingTypes: listBuildingTypes(),
      pages: listBrochurePages(),
      plans: listPaymentPlans(),
      offers: listOffers(),
    })),
  component: OffersPage,
});

/** The buyer's name, or a stand-in when the offer was built before they were known. */
function clientNameLabel(name: string | null | undefined, fallback = "No client yet") {
  return (name ?? "").trim() || fallback;
}

function OffersPage() {
  const { projects, units, buildings, buildingTypes, pages, plans, offers } = Route.useLoaderData();
  const searchParams = Route.useSearch();
  const router = useRouter();
  const role = useCurrentRole();
  const isAdmin = role === "admin";
  const currentUser = getCurrentUser();
  const settings = getWorkspaceSettings();

  const [projectId, setProjectId] = useState(searchParams.projectId ?? projects[0]?.id ?? "");
  const [unitId, setUnitId] = useState(searchParams.unitId ?? "");
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  // The advisor is who the client calls. Prefilling it with the signed-in account
  // put the admin's own name on a client's document as their sales contact, which
  // is exactly what a real export printed.
  const [agentName, setAgentName] = useState("");
  const [agentContact, setAgentContact] = useState("");
  const [offerNote, setOfferNote] = useState("");
  // The offer being edited in place, if any. Editing saves over that row: a
  // correction must not become a second offer with a second number.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [extraCosts, setExtraCosts] = useState<ExtraCost[]>([]);
  const [offerDate, setOfferDate] = useState(todayIsoDate());
  const [validUntil, setValidUntil] = useState(
    addDaysIso(todayIsoDate(), settings.defaultOfferValidityDays),
  );
  const [offerSearch, setOfferSearch] = useState("");
  const [preview, setPreview] = useState<OfferRecord | null>(() => {
    if (searchParams.offerId) {
      return offers.find((item) => item.id === searchParams.offerId) ?? null;
    }
    return null;
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [aiLanguage, setAiLanguage] = useState(settings.aiLanguage ?? "English");
  const [aiNoteBusy, setAiNoteBusy] = useState(false);
  const [aiMessageBusy, setAiMessageBusy] = useState(false);
  const [aiMessagePreview, setAiMessagePreview] = useState("");
  const [offerPdfBusyId, setOfferPdfBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [waBusyId, setWaBusyId] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiNoteError, setAiNoteError] = useState("");
  const [exportBlocked, setExportBlocked] = useState(false);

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
    if (searchParams.offerId) {
      const matched = offers.find((item) => item.id === searchParams.offerId);
      if (matched) setPreview(matched);
    }
  }, [searchParams.offerId, offers]);

  useEffect(() => {
    if (searchParams.projectId) {
      setProjectId(searchParams.projectId);
    }
    if (searchParams.unitId) {
      setUnitId(searchParams.unitId);
      setPreview(null);
    }
  }, [searchParams.projectId, searchParams.unitId]);

  const project = projects.find((item) => item.id === projectId) ?? projects[0] ?? null;
  const projectUnits = useMemo(
    () => units.filter((unit) => unit.project_id === project?.id && unit.status === "available"),
    [units, project?.id],
  );
  const projectPlans = useMemo(
    () => plans.filter((plan) => plan.project_id === project?.id),
    [plans, project?.id],
  );
  const selectedUnit = projectUnits.find((unit) => unit.id === unitId) ?? projectUnits[0] ?? null;

  // Plans the picker may offer for this unit on this date. A plan that does not
  // apply is not offered, and a plan already chosen stops being chosen when the
  // unit or the date moves out of its window - so the refusal never waits for submit.
  const planChoices = projectPlans.map((plan) => ({
    plan,
    ...planAvailability(plan, selectedUnit, offerDate),
  }));
  const selectablePlans = planChoices.filter((choice) => choice.selectable);
  const unavailablePlans = planChoices.filter((choice) => !choice.selectable);

  useEffect(() => {
    const keep = planIds.filter((id) => selectablePlans.some((choice) => choice.plan.id === id));
    if (keep.length !== planIds.length) setPlanIds(keep);
  }, [planIds, selectablePlans]);
  const selectedBuilding = buildings.find((item) => item.id === selectedUnit?.building_id) ?? null;
  const setupIssues = project
    ? offerSetupIssues({
        disclaimer: project.disclaimer,
        masterPlanPath: project.master_plan_path,
        building: selectedBuilding
          ? {
              code: selectedBuilding.code,
              master_plan_x: selectedBuilding.master_plan_x,
              master_plan_y: selectedBuilding.master_plan_y,
            }
          : null,
      })
    : [];

  // An offer must never outlive the price it quotes, so its validity starts from the
  // unit's own price validity (30 days when the unit has none) and cannot run past it.
  const unitPriceValidUntil = selectedUnit?.price_valid_until ?? null;
  // The validity follows the offer date, uses the workspace default rather than a
  // hard-coded 30, and stops at the unit's own price validity.
  useEffect(() => {
    setValidUntil(
      offerValidUntilDefault({
        offerDate,
        unitPriceValidUntil,
        defaultDays: settings.defaultOfferValidityDays,
      }),
    );
  }, [selectedUnit?.id, offerDate, unitPriceValidUntil, settings.defaultOfferValidityDays]);

  useEffect(() => {
    setUnitId((current) =>
      projectUnits.some((unit) => unit.id === current) ? current : (projectUnits[0]?.id ?? ""),
    );
    setPlanIds((current) => {
      const valid = current.filter((id) => projectPlans.some((plan) => plan.id === id));
      if (valid.length > 0) return valid;
      // Default to up to 2 plans (longest = Plan A, shortest = Plan B) to populate Spreads 20-21.
      const sorted = [...projectPlans].sort(
        (a, b) =>
          b.schedule_rows.reduce((sum, r) => sum + r.installments, 0) -
          a.schedule_rows.reduce((sum, r) => sum + r.installments, 0),
      );
      if (sorted.length >= 2) return [sorted[0]!.id, sorted[sorted.length - 1]!.id];
      return sorted[0] ? [sorted[0].id] : [];
    });
  }, [project?.id, projectUnits, projectPlans]);

  // An offer stores the schedule it was created with. Recomputing from the plan it
  // already holds means an old offer renders the corrected model rather than the
  // wrong answer it was saved with.
  //
  // The recompute is memoised on the offer record, not run on every render. A fresh
  // snapshot object on every render gave previewPaths a new identity, which re-ran the asset
  // effect below, which set state, which rendered again: React stopped it with
  // "Maximum update depth exceeded" and the export never returned.
  const previewSnapshot = usePreviewSnapshot(preview);
  // What the client copy will not contain, named, so nobody has to count pages to
  // find out that a spread they expected is missing.
  const droppedSpreads = React.useMemo(
    () => (previewSnapshot ? clientCopyDroppedSpreads(previewSnapshot) : []),
    [previewSnapshot],
  );
  const previewPaths = useMemo(
    () => (previewSnapshot ? collectSnapshotAssetPaths(previewSnapshot) : []),
    [previewSnapshot],
  );

  useEffect(() => {
    let active = true;
    setAssetUrls({});
    if (!previewPaths.length) return;
    void Promise.all(previewPaths.map(async (path) => [path, await signedAssetUrl(path)] as const))
      .then((items) => {
        if (!active) return;
        setAssetUrls(
          Object.fromEntries(items.flatMap(([path, url]) => (url ? [[path, url]] : []))),
        );
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Some offer images could not be loaded.",
          );
      });
    return () => {
      active = false;
    };
  }, [preview?.id, previewPaths]);

  const liveComparison = useMemo(() => {
    if (!selectedUnit || !planIds.length) return [];
    const chosen = projectPlans.filter((plan) => planIds.includes(plan.id));
    const result: Array<{
      planName: string;
      planPrice: number;
      installments: number;
      maintenanceAmount: number;
    }> = [];
    for (const record of chosen) {
      try {
        const calc = buildPaymentSchedule(toOfferUnit(selectedUnit), fromPlanRecord(record));
        result.push({
          planName: record.name,
          planPrice: calc.planPrice,
          installments: calc.installments.length,
          maintenanceAmount: calc.maintenanceAmount,
        });
      } catch {
        // validation errors surfaced on submit
      }
    }
    return result;
  }, [selectedUnit, planIds, projectPlans]);

  const pendingApprovals = useMemo(
    () => offers.filter((offer) => offer.approval_status === "pending_approval"),
    [offers],
  );

  const filteredOffers = useMemo(() => {
    const query = offerSearch.trim().toLowerCase();
    if (!query) return offers;
    return offers.filter(
      (offer) =>
        offer.client_name.toLowerCase().includes(query) ||
        offer.snapshot.unit.code.toLowerCase().includes(query),
    );
  }, [offers, offerSearch]);

  function togglePlan(id: string) {
    setPlanIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    // The "choose a payment plan" refusal is about the state before this click,
    // so it must not stay on screen once a plan is chosen.
    setError("");
  }

  async function handleCreateOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !selectedUnit) {
      setError("Choose a project and an available unit first.");
      return;
    }
    if (!planIds.length) {
      setError("Choose at least one payment plan.");
      return;
    }
    if (!offerDate || validUntil < offerDate) {
      setError("The offer expiry date must be on or after the offer date.");
      return;
    }
    if (unitPriceValidUntil && validUntil > unitPriceValidUntil) {
      setError(
        `This unit's price is only held until ${formatDate(unitPriceValidUntil)}. Set Valid through to that date or earlier.`,
      );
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
    const issues = offerSetupIssues({
      disclaimer: project.disclaimer,
      masterPlanPath: project.master_plan_path,
      building: {
        code: building.code,
        master_plan_x: building.master_plan_x,
        master_plan_y: building.master_plan_y,
      },
    });
    // Warnings, not gates, unless the admin has said this project is ready to
    // send: then an unfinished disclaimer or a missing pin has to be fixed first.
    if (project.ready_to_send && issues.length) {
      setError(
        `${issues.map((issue) => issue.text).join(" ")} ${project.name} is marked ready to send, so these have to be finished first.`,
      );
      return;
    }

    const chosenPlans = projectPlans.filter((plan) => planIds.includes(plan.id));
    const schedules: OfferSnapshotInput["plans"] = [];
    for (const record of chosenPlans) {
      if (
        record.applies_to_unit_ids.length &&
        !record.applies_to_unit_ids.includes(selectedUnit.id)
      ) {
        setError(`${record.name} does not apply to ${selectedUnit.code}.`);
        return;
      }
      if (record.validity_start && offerDate < record.validity_start) {
        setError(`${record.name} is not valid yet on ${formatDate(offerDate)}.`);
        return;
      }
      if (record.validity_end && offerDate > record.validity_end) {
        setError(`${record.name} has expired for ${formatDate(offerDate)}.`);
        return;
      }
      const plan = fromPlanRecord(record);
      const planErrors = validatePaymentPlan(plan);
      if (planErrors.length) {
        setError(`${record.name}: ${planErrors.join(" ")}`);
        return;
      }
      try {
        schedules.push({
          // The id travels with the plan, so a revised offer can find the same
          // plan after someone renames it.
          plan: { ...plan, id: record.id } as typeof plan,
          calculation: buildPaymentSchedule(toOfferUnit(selectedUnit), plan),
        });
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "The payment plan could not be calculated.",
        );
        return;
      }
    }

    // The buyer may not be known yet: an offer can be built first and named later.
    const cleanClientName = clientName.trim();
    if (!currentUser) {
      setError("Sign in again before creating an offer.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const buildingType = buildingTypeFor(selectedUnit, building, buildingTypes);
      const snapshot = createOfferSnapshot({
        fullProposal: true,
        setupWarnings: issues.map((issue) => issue.text),
        project,
        unit: toOfferUnit(selectedUnit),
        building: {
          id: building.id,
          code: building.code,
          master_plan_x: building.master_plan_x,
          master_plan_y: building.master_plan_y,
        },
        buildingType,
        includedBrochurePages: pages.filter(
          (page) => page.project_id === project.id && page.include_in_offer,
        ),
        plans: schedules,
        planIds: [...planIds],
        extraCosts: normaliseExtraCosts(extraCosts),
      });

      if (editingId) {
        const existing = offers.find((item) => item.id === editingId);
        if (!existing) {
          setError("That offer is no longer in the list. Reload the page and try again.");
          return;
        }
        const updated = await saveOfferEdit(
          existing,
          {
            project_id: project.id,
            unit_id: selectedUnit.id,
            client_name: cleanClientName,
            client_email: clientEmail,
            client_phone: clientPhone,
            agent_name: agentName,
            agent_contact: agentContact,
            offer_date: offerDate,
            valid_until: validUntil,
            note: offerNote,
            snapshot,
          },
          {
            patch: (id, fields) => updateOfferOnServer(id, fields),
            apply: (id, fields) => updateOfferFields(id, fields as never),
            refresh: () => refreshWorkspace(0),
          },
        );
        setPreview(updated);
        setEditingId(null);
        setNotice(`Offer ${updated.offer_number ?? "this offer"} updated. Its number is unchanged.`);
        await router.invalidate();
        return;
      }

      const draft = buildOffer({
        project_id: project.id,
        unit_id: selectedUnit.id,
        created_by: currentUser.id,
        client_name: cleanClientName,
        client_email: clientEmail.trim(),
        client_phone: clientPhone.trim(),
        agent_name: agentName.trim(),
        agent_contact: agentContact.trim(),
        offer_date: offerDate,
        valid_until: validUntil,
        note: offerNote.trim(),
        snapshot,
      });
      // Nothing is written until the server has the row. A refused insert used to
      // leave the offer on screen marked Sent, with a PDF button, while the table
      // held nothing; and with no session at all it was kept in the browser and
      // still reported as created. Both are refusals with a reason now.
      const saved = await saveNewOffer(draft, {
        hasSession: hasServerSession,
        create: async (pending) =>
          (await createOfferOnServer(
            pending as unknown as Record<string, unknown>,
          )) as unknown as typeof draft,
      });
      commitOffer(saved);
      // The client is kept on the project so the next offer for them is a click.
      try {
        await saveProjectPatch(project.id, {
          proposal_dossier: {
            ...(project.proposal_dossier ?? {}),
            ...withClientRecord(project.proposal_dossier, {
              name: saved.client_name,
              email: saved.client_email,
              phone: saved.client_phone,
            }),
          },
        });
      } catch {
        // The offer is saved; the client record is a convenience, not the offer.
      }
      setPreview(saved);
      setNotice(
        issues.length
          ? `Offer created. Note for this project: ${issues.join(" ")}`
          : "Offer created.",
      );
      setClientName("");
      setClientEmail("");
      setClientPhone("");
      setOfferNote("");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The offer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function resetOfferForm() {
    const today = todayIsoDate();
    setClientName("");
    setClientEmail("");
    setClientPhone("");
    setOfferNote("");
    setOfferDate(today);
    setValidUntil(addDaysIso(today, settings.defaultOfferValidityDays));
    setPlanIds([]);
    setError("");
    setNotice("Offer form reset.");
  }

  async function handleStatusChange(offerId: string, nextStatus: OfferStatus) {
    setError("");
    try {
      const updated = updateOfferStatus(offerId, nextStatus);
      if (await hasServerSession()) {
        await updateOfferOnServer(offerId, { status: nextStatus });
      }
      if (preview?.id === offerId) {
        setPreview(updated);
      }
      setNotice(`Offer marked as ${nextStatus}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update offer status.");
    }
  }

  function handleReviseOffer(source: OfferRecord) {
    setError("");
    setProjectId(source.project_id);
    if (source.unit_id) {
      setUnitId(source.unit_id);
    }
    // The plans and the costs are part of the offer: a revised offer that came
    // back without them was cheaper than the one it replaced, and a renamed plan
    // arrived unselected.
    const seed = reviseSeed(source, plans);
    setPlanIds(seed.planIds);
    setExtraCosts(seed.extraCosts);
    setClientName(source.client_name);
    setClientEmail(source.client_email);
    setClientPhone(source.client_phone);
    // The advisor is who the client calls, so it is a field, not the account that
    // happens to be signed in: the document used to print the admin's own name as
    // the client's advisor.
    setAgentName(source.agent_name || "");
    setAgentContact(source.agent_contact || currentUser?.email || "");
    setOfferDate(todayIsoDate());
    setValidUntil(addDaysIso(todayIsoDate(), settings.defaultOfferValidityDays));
    setOfferNote(source.note);
    setPreview(null);
    setNotice(
      source.client_name.trim()
        ? `Loaded ${source.client_name.trim()}’s proposal into the builder for revision.`
        : "Loaded the offer into the builder for revision.",
    );
  }

  /**
   * Load a saved offer into the builder for editing in place.
   *
   * The difference from "revise" is only what happens on save: this keeps the
   * offer's id and number and patches it, where revise creates the next offer.
   */
  function handleEditOffer(source: OfferRecord) {
    setError("");
    setProjectId(source.project_id);
    if (source.unit_id) {
      setUnitId(source.unit_id);
    }
    setPlanIds(matchPlanIds(source.snapshot, plans, source.project_id));
    setClientName(source.client_name);
    setClientEmail(source.client_email);
    setClientPhone(source.client_phone);
    setAgentName(source.agent_name || "");
    setAgentContact(source.agent_contact || currentUser?.email || "");
    setOfferDate(source.offer_date);
    setValidUntil(source.valid_until);
    setOfferNote(source.note);
    setExtraCosts(normaliseExtraCosts(source.snapshot.extraCosts));
    setEditingId(source.id);
    setPreview(null);
    setNotice(
      `Editing ${source.offer_number ?? "this offer"} in place. Saving changes this offer; its number stays the same.`,
    );
  }

  function cancelEdit() {
    setEditingId(null);
    setError("");
    setNotice("Edit cancelled. The offer is unchanged.");
  }

  async function handleCopySummary(offerRecord: OfferRecord, snap: OfferSnapshotInput) {
    const projectName = readText(snap.project, "name") || "Property Offer";
    const currency = readText(snap.project, "currency") || "USD";
    const lines = [
      `*${projectName}* — Unit Proposal`,
      `Client: ${clientNameLabel(offerRecord.client_name, "not named yet")}`,
      `Unit: ${snap.unit.code} (Building ${snap.building.code}) · ${snap.unit.area} m² · ${snap.unit.bedrooms} bd`,
      `List Price: ${formatCurrency(snap.unit.listPrice, currency)}${snap.unit.garagePrice > 0 ? ` (+ ${formatCurrency(snap.unit.garagePrice, currency)} garage)` : ""}`,
      `Valid through: ${formatDate(offerRecord.valid_until)}`,
      "",
      ...snap.plans.map(({ plan, calculation }) => {
        const downPayment = calculation.installments[0]?.totalAmount ?? 0;
        const delivery =
          calculation.installments.find((i) => i.deliveryMilestone)?.totalAmount ?? 0;
        const totalPackage = calculation.planPrice + calculation.garagePrice;
        return `• ${plan.name} (${plan.discountPercent}% off): Unit+Garage ${formatCurrency(totalPackage, currency)} | Down ${formatCurrency(downPayment, currency)} | Delivery ${formatCurrency(delivery, currency)} | Maint. ${formatCurrency(calculation.maintenanceAmount, currency)}`;
      }),
    ];
    if (offerRecord.agent_name || offerRecord.agent_contact) {
      lines.push(
        "",
        `Advisor: ${[offerRecord.agent_name, offerRecord.agent_contact].filter(Boolean).join(" · ")}`,
      );
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lines.join("\n"));
        setNotice("Proposal summary copied for WhatsApp or email.");
      } else {
        setError("Clipboard access is unavailable in this browser.");
      }
    } catch {
      setError("Could not copy proposal summary to the clipboard.");
    }
  }

  async function handleDeleteOffer(offerId: string) {
    setError("");
    setNotice("");
    setConfirmDeleteId(null);
    const deleted = listOffers().find((offer) => offer.id === offerId);
    try {
      // The store sends the delete to the database before it drops the local copy,
      // so a refusal leaves the offer where it was instead of hiding it until reload.
      const { prune } = await deleteOffer(offerId, { deferPrune: true });
      if (preview?.id === offerId) setPreview(null);
      // The list is drawn from the database's rows, so a local delete is not what
      // the screen shows: without this read the row stayed put until a reload, and
      // the button looked like it had done nothing.
      await refreshWorkspace(0);
      // Deleted, and undoable for fifteen seconds. The write back goes through the
      // same route that created the offer, with its own id, so the approval rule
      // applies to an undo exactly as it applies to a new offer.
      if (deleted) {
        rememberDelete({
          key: offerId,
          label: `the offer for ${deleted.client_name.trim() || "this client"}`,
          restore: async () => {
            await createOfferOnServer({ ...deleted, restored: true } as unknown as Record<
              string,
              unknown
            >);
            await refreshWorkspace(0);
            await router.invalidate();
          },
          prune,
        });
      }
      await router.invalidate();
    } catch (cause) {
      // A delete that removed nothing now answers 404. In a salesperson's words
      // that means the offer is already gone, not that something went wrong.
      const alreadyGone = cause instanceof ServerWriteError && cause.status === 404;
      setError(
        alreadyGone
          ? "That offer was already deleted. The list is refreshing."
          : cause instanceof Error
            ? cause.message
            : "The offer could not be deleted.",
      );
      await refreshWorkspace(0).catch(() => undefined);
      await router.invalidate();
    }
  }

  async function decideApproval(
    offerId: string,
    decision: "approved" | "rejected",
    reason?: string,
  ) {
    setError("");
    setNotice("");
    const held = offers.find((offer) => offer.id === offerId) ?? preview;
    // An approval is a write, not a repaint. It used to change the badge locally
    // and send nothing: the screen said Sent, a reload said Pending Approval, and
    // the database had never heard of the decision.
    if (await hasServerSession()) {
      try {
        await approveOfferOnServer(offerId, decision, reason);
        await refreshWorkspace(0);
        await router.invalidate();
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "That decision was not saved.",
        );
        return;
      }
    } else {
      const updated = reviewOfferApproval(offerId, decision, reason);
      if (preview?.id === updated.id) setPreview(updated);
    }
    setNotice(
      decision === "approved"
        ? `Offer for ${held?.client_name ?? "the client"} approved.`
        : `Offer for ${held?.client_name ?? "the client"} rejected.`,
    );
  }

  async function handleDownloadPdf() {
    if (!preview || !previewSnapshot) return;
    setError("");
    setNotice("");
    setExportBlocked(false);
    setPdfBusy(true);
    try {
      const filename = await downloadOfferPdf(
        preview,
        { ...previewSnapshot, fullProposal: true },
        assetUrls,
        { preparedBy: currentUser?.name },
      );
      setNotice(`Downloaded ${filename}.`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not generate the PDF offer.";
      setError(message);
      setExportBlocked(message.startsWith(EXPORT_BLOCK_PREFIX));
    } finally {
      setPdfBusy(false);
    }
  }

  async function handleQuickOfferPdf(offerRecord: OfferRecord) {
    setError("");
    setNotice("");
    setExportBlocked(false);
    setOfferPdfBusyId(offerRecord.id);
    try {
      const paths = collectSnapshotAssetPaths(offerRecord.snapshot);
      const resolvedEntries = await Promise.all(
        paths.map(async (path) => [path, await signedAssetUrl(path)] as const),
      );
      const urls = Object.fromEntries(
        resolvedEntries.flatMap(([path, url]) => (url ? [[path, url]] : [])),
      );
      const filename = await downloadOfferPdf(
        offerRecord,
        { ...recalculateSnapshot(offerRecord.snapshot), fullProposal: true },
        urls,
        { preparedBy: currentUser?.name },
      );
      setNotice(`Downloaded ${filename}.`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not generate the PDF offer.";
      setError(message);
      setExportBlocked(message.startsWith(EXPORT_BLOCK_PREFIX));
    } finally {
      setOfferPdfBusyId(null);
    }
  }

  /**
   * Send the offer to the client on WhatsApp.
   *
   * WhatsApp cannot carry a file, so the client gets a short message and a link
   * to the PDF. The PDF is built by the same builder as Download PDF, stored once
   * per offer, and the link lives until the offer stops being valid (30 days at
   * most). Nothing opens and nothing is marked Sent until all of that worked: a
   * dead link must never reach a client.
   */
  async function handleSendWhatsapp(offerRecord: OfferRecord, request: WhatsappSendRequest) {
    setError("");
    setNotice("");
    const number = normaliseWhatsappNumber(request.number);
    if (!number) {
      setError("That is not a number WhatsApp can open. Nothing was sent.");
      return;
    }
    // The field on the offer is where the number is typed; a number that was not
    // on the offer before is kept on it, so the next send does not ask again.
    const typed = request.typed.trim();
    if (typed && typed !== (offerRecord.client_phone ?? "").trim()) {
      try {
        await updateOfferOnServer(offerRecord.id, { client_phone: typed });
      } catch {
        // The number still works for this send; it just was not saved on the offer.
      }
    }
    const seconds = offerLinkLifetimeSeconds(offerRecord.valid_until);
    if (!seconds) {
      setError(
        "This offer's validity date has passed, so there is nothing to link to. Change the date and send again.",
      );
      return;
    }
    setWaBusyId(offerRecord.id);
    try {
      const snap = { ...recalculateSnapshot(offerRecord.snapshot), fullProposal: true };
      const paths = collectSnapshotAssetPaths(offerRecord.snapshot);
      const resolved = await Promise.all(
        paths.map(async (path) => [path, await signedAssetUrl(path)] as const),
      );
      const urls = Object.fromEntries(
        resolved.flatMap(([path, url]) => (url ? [[path, url]] : [])),
      );
      const { blob, filename } = await buildOfferPdfFile(offerRecord, snap, urls, {
        preparedBy: currentUser?.name,
      });
      const storedPath = await uploadOfferPdfAsset(
        offerRecord.project_id,
        offerRecord.id,
        blob,
        filename,
      );
      const link = await resolveSupabaseSignedUrlFor(storedPath, seconds);
      if (!link) throw new Error("The link to the PDF could not be made, so nothing was sent.");
      const currency = readText(snap.project, "currency") || "USD";
      const extras = normaliseExtraCosts(snap.extraCosts).reduce((sum, row) => sum + row.amount, 0);
      const total = snap.unit.listPrice + (snap.unit.garagePrice ?? 0) + extras;
      const text = whatsappOfferMessage({
        clientName: offerRecord.client_name,
        projectName: readText(snap.project, "name") || "the project",
        unitCode: snap.unit.code,
        area: snap.unit.area,
        totalPrice: formatCurrency(total, currency),
        validUntil: formatDate(offerRecord.valid_until),
        link,
      });
      window.open(whatsappLink(number, text), "_blank", "noopener,noreferrer");
      await recordWhatsappDraftOnServer(offerRecord.id, `+${number}`);
      setNotice(
        `Opened WhatsApp for ${clientNameLabel(offerRecord.client_name, "the buyer")} at +${number}. Nothing is marked sent: opening the composer is not a send.`,
      );
      await router.invalidate();
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "The offer could not be prepared for WhatsApp.";
      setError(`${message} Nothing was opened.`);
    } finally {
      setWaBusyId(null);
    }
  }

  async function handleAiDraftNote() {
    if (!project || !selectedUnit) {
      setError("Choose a project and available unit before drafting an AI note.");
      return;
    }
    setError("");
    setNotice("");
    setAiNoteError("");
    setAiNoteBusy(true);
    try {
      const response = await runOpenRouterTask({
        task: "draft_offer_note",
        ...(settings.aiModel ? { model: settings.aiModel } : {}),
        language: aiLanguage,
        context: {
          projectName: project.name,
          developerName: project.developer_name,
          location: project.location,
          currency: project.currency,
          clientName: clientName.trim() || "Valued Client",
          agentName: agentName.trim() || "Senior Real-Estate Sales Advisor",
          agentContact: agentContact.trim(),
          unitCode: selectedUnit.code,
          area: selectedUnit.area,
          bedrooms: selectedUnit.bedrooms,
          floor: selectedUnit.floor,
          finishing: selectedUnit.finishing,
          deliveryPeriod: selectedUnit.delivery_period,
          listPrice: selectedUnit.list_price,
          garagePrice: selectedUnit.garage_price,
          validUntil,
          selectedPlans: liveComparison,
        },
      });
      if (response.task !== "draft_offer_note") {
        throw new Error("Unexpected AI response type.");
      }
      setOfferNote(response.text);
      setNotice(`AI drafted a cover note in ${aiLanguage}.`);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not draft cover note with AI.";
      setError(message);
      setAiNoteError(message);
    } finally {
      setAiNoteBusy(false);
    }
  }

  async function handleAiClientMessage(offerRecord: OfferRecord, snap: OfferSnapshotInput) {
    setError("");
    setNotice("");
    setAiMessageBusy(true);
    try {
      const response = await runOpenRouterTask({
        task: "draft_client_message",
        ...(settings.aiModel ? { model: settings.aiModel } : {}),
        language: aiLanguage,
        context: {
          projectName: readText(snap.project, "name") || "Property Offer",
          currency: readText(snap.project, "currency") || "USD",
          clientName: offerRecord.client_name,
          unitCode: snap.unit.code,
          buildingCode: snap.building.code,
          area: snap.unit.area,
          bedrooms: snap.unit.bedrooms,
          listPrice: snap.unit.listPrice,
          garagePrice: snap.unit.garagePrice,
          validUntil: offerRecord.valid_until,
          agentName: offerRecord.agent_name,
          plans: snap.plans.map(({ plan, calculation }) => ({
            name: plan.name,
            discountPercent: plan.discountPercent,
            planPrice: calculation.planPrice,
            downPayment: calculation.installments[0]?.totalAmount ?? 0,
            maintenanceAmount: calculation.maintenanceAmount,
          })),
        },
      });
      if (response.task !== "draft_client_message") {
        throw new Error("Unexpected AI response type.");
      }
      setAiMessagePreview(response.text);
      setNotice(`AI drafted follow-up message in ${aiLanguage}.`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not draft follow-up message with AI.",
      );
    } finally {
      setAiMessageBusy(false);
    }
  }

  if (!projects.length) {
    return (
      <div className="rounded-xl border border-border bg-card py-16 text-center">
        <FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
        <h1 className="mt-4 font-display text-4xl">Create an offer</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Add a development before preparing a client offer.
        </p>
        <Button asChild className="mt-6 whitespace-nowrap" variant="outline">
          <Link to="/app/projects">Open projects</Link>
        </Button>
      </div>
    );
  }

  // A new offer starts with the project's standard extra costs, read from the
  // project record rather than the browser list, and applied whether or not the
  // project was picked by hand. An offer being edited keeps the costs it carries.
  const projectStandardCosts = offerStartExtraCosts(project);
  const projectStandardCostsKey = JSON.stringify(projectStandardCosts);
  useEffect(() => {
    if (editingId) return;
    setExtraCosts(projectStandardCosts);
  }, [project?.id, projectStandardCostsKey, editingId]);

  // Every client the workspace knows, not only this project's: a buyer introduced in
  // one project is the same person in the next, and appears once. Saving still writes
  // the record to the project this offer is being made in.
  const savedClients = clientChoicesAcrossProjects(listProjects(), offers);
  // The picker's control reads the client it filled in, and falls back to its
  // placeholder as soon as the fields below stop being that person.
  const pickedClient = matchedClientChoice(savedClients, {
    name: clientName,
    email: clientEmail,
    phone: clientPhone,
  });

  return (
    <div className="space-y-8">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">Client proposals</p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl">Offers</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Prepare accurate proposals with frozen unit pricing, drawings, and instant PDF export.
          </p>
        </div>
        {preview ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              className="rounded-lg whitespace-nowrap"
              disabled={pdfBusy || preview.approval_status === "pending_approval"}
              onClick={() => void handleDownloadPdf()}
              title={
                preview.approval_status === "pending_approval"
                  ? "Locked until a manager approves the discount."
                  : undefined
              }
              type="button"
            >
              <Download aria-hidden="true" />{" "}
              {pdfBusy
                ? "Generating PDF…"
                : preview.approval_status === "pending_approval"
                  ? "PDF locked until approved"
                  : "Download PDF"}
            </Button>
            <Button
              className="rounded-lg whitespace-nowrap"
              onClick={() => window.print()}
              type="button"
              variant="outline"
            >
              <Printer aria-hidden="true" /> Print
            </Button>
          </div>
        ) : null}
      </div>

      <Toasts
        error={error}
        notice={notice}
        onClearError={() => setError("")}
        onClearNotice={() => setNotice("")}
      />

      <UndoDeleteNotice />

      {exportBlocked && project ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <p className="text-xs text-muted-foreground">
            The brochure pages and the {PROPOSAL_SLOTS.length}-page spread images for {project.name} live in Projects.
          </p>
          <Button asChild className="h-8 text-xs whitespace-nowrap" size="sm" variant="outline">
            <Link search={{ projectId: project.id }} to="/app/projects">
              Open {project.name} in Projects
            </Link>
          </Button>
        </div>
      ) : null}

      {previewSnapshot && droppedSpreads.length ? (
        <div className="no-print rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="text-xs font-medium">
            The client copy leaves out {droppedSpreads.length}{" "}
            {droppedSpreads.length === 1 ? "spread" : "spreads"} with nothing sourced to print.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {droppedSpreads.map((spread) => `${spread.slot} \u00b7 ${spread.title}`).join(", ")}.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            They are not in the PDF. Fill them in Projects if the document needs them.
          </p>
        </div>
      ) : null}

      {previewSnapshot && preview ? (
        <OfferDocument
          aiLanguage={aiLanguage}
          aiMessageBusy={aiMessageBusy}
          aiMessagePreview={aiMessagePreview}
          assetUrls={assetUrls}
          isAdmin={isAdmin}
          offer={preview}
          onAiLanguageChange={setAiLanguage}
          onApproveDecision={(decision, reason) =>
            void decideApproval(preview.id, decision, reason)
          }
          onClose={() => {
            setPreview(null);
            setAiMessagePreview("");
            setNotice("");
          }}
          onCopyAiMessage={async () => {
            if (!aiMessagePreview) return;
            try {
              if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(aiMessagePreview);
                setNotice("AI follow-up message copied to clipboard.");
              }
            } catch {
              setError("Could not copy AI message to clipboard.");
            }
          }}
          onCopySummary={() => void handleCopySummary(preview, previewSnapshot)}
          onSendWhatsapp={(request) => void handleSendWhatsapp(preview, request)}
          waBusy={waBusyId === preview.id}
          onDraftClientMessage={() => void handleAiClientMessage(preview, previewSnapshot)}
          onDownloadPdf={() => void handleDownloadPdf()}
          onRevise={() => handleReviseOffer(preview)}
          onEdit={() => handleEditOffer(preview)}
          onStatusChange={(status) => void handleStatusChange(preview.id, status)}
          pdfBusy={pdfBusy}
          snapshot={previewSnapshot}
        />
      ) : (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
          <form
            className="space-y-7 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-7"
            noValidate
            onSubmit={(event) => void handleCreateOffer(event)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border/80 pb-5">
              <div>
                <p className="text-xs font-medium text-primary">Step 01 · Property & Pricing</p>
                <h2 className="mt-1 text-lg font-semibold">Select unit and payment plans</h2>
              </div>
              <Button
                className="h-8 text-xs whitespace-nowrap"
                onClick={resetOfferForm}
                size="sm"
                type="button"
                variant="ghost"
              >
                Clear form
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Project">
                <Select
                  onValueChange={(value) => {
                    setProjectId(value);
                  }}
                  value={project?.id ?? ""}
                >
                  <SelectTrigger aria-label="Project">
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
              </Field>
              <Field label="Available unit">
                <Select onValueChange={setUnitId} value={selectedUnit?.id ?? ""}>
                  <SelectTrigger aria-label="Available unit">
                    <SelectValue placeholder="Choose available unit" />
                  </SelectTrigger>
                  <SelectContent>
                    {projectUnits.map((unit) => (
                      <SelectItem key={unit.id} value={unit.id}>
                        {unit.code} · {unit.area} m² ·{" "}
                        {formatCurrency(unit.list_price, project?.currency)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {selectedUnit && project ? (
              // A container query, not a viewport one: the card sits beside the saved-offer
              // list, so at 1280px wide the four columns were ~125px each and the price ran
              // into the garage figure. Four across only when the card itself has the room.
              <div className="@container rounded-xl border border-border/80 bg-muted/35 p-4">
                <div className="grid grid-cols-2 gap-4 text-sm @[38rem]:grid-cols-4">
                  <UnitDatum
                    label="List price"
                    value={formatCurrency(selectedUnit.list_price, project.currency)}
                  />
                  <UnitDatum
                    label="Garage"
                    value={formatCurrency(selectedUnit.garage_price, project.currency)}
                  />
                  <UnitDatum
                    label="Dimensions"
                    value={`${selectedUnit.area} m² · ${selectedUnit.bedrooms} bd`}
                  />
                  <UnitDatum
                    label="Price valid through"
                    value={
                      selectedUnit.price_valid_until
                        ? formatDate(selectedUnit.price_valid_until)
                        : "No expiry"
                    }
                  />
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-border/80 bg-muted/30 px-4 py-3.5 text-sm text-muted-foreground">
                No available units in this project yet. Mark a unit as available in Inventory first.
              </p>
            )}

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Payment plans</legend>
              {projectPlans.length ? (
                <>
                  {unavailablePlans.length ? (
                    <p className="text-xs text-muted-foreground">
                      {unavailablePlans.length} plan
                      {unavailablePlans.length === 1 ? "" : "s"} not offered for{" "}
                      {selectedUnit ? selectedUnit.code : "this unit"} on {formatDate(offerDate)}:{" "}
                      {unavailablePlans
                        .map(({ plan, reason }) => `${plan.name} (${reason})`)
                        .join("; ")}
                      .
                    </p>
                  ) : null}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {selectablePlans.map(({ plan }) => {
                    const checked = planIds.includes(plan.id);
                    const discounted =
                      selectedUnit && project
                        ? formatCurrency(
                            selectedUnit.list_price * (1 - plan.discount_percent / 100),
                            project.currency,
                          )
                        : null;
                    return (
                      <label
                        className={`flex items-start gap-3 rounded-xl border p-3.5 transition-all ${
                          checked
                            ? "border-primary bg-primary/5 shadow-xs cursor-pointer"
                            : "border-border/80 hover:border-primary/40 hover:bg-muted/30 cursor-pointer"
                        }`}
                        key={plan.id}
                      >
                        <input
                          checked={checked}
                          className="sr-only"
                          onChange={() => togglePlan(plan.id)}
                          type="checkbox"
                        />
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded border ${
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background"
                          }`}
                        >
                          {checked ? <Check className="size-3" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug">
                            {plan.name}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                            {plan.discount_percent}% off
                            {discounted ? ` · ${discounted}` : ""}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                            Starts {formatDate(plan.start_date)} · {plan.schedule_rows.length} rules
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                </>
              ) : (
                <p className="rounded-lg border border-border/80 px-4 py-3.5 text-sm text-muted-foreground">
                  Add a valid payment plan in Payment plans first.
                </p>
              )}
            </fieldset>

            {liveComparison.length && project ? (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-4">
                <p className="text-xs font-semibold text-primary">Selected schedule preview</p>
                <div className="mt-2.5 divide-y divide-border/70 text-sm tabular-nums">
                  {liveComparison.map((item) => (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                      key={item.planName}
                    >
                      <span className="font-medium">{item.planName}</span>
                      <span className="text-muted-foreground">
                        <strong className="text-foreground">
                          {formatCurrency(item.planPrice, project.currency)}
                        </strong>{" "}
                        · {item.installments} installments ·{" "}
                        {formatCurrency(item.maintenanceAmount, project.currency)} maint.
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="border-t border-border/80 pt-5">
              <p className="text-xs font-medium text-primary">Step 02 · Client & Proposal Dates</p>
              <h2 className="mt-1 text-lg font-semibold">Recipient & advisor details</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="client-record">Saved client</Label>
                <Select
                  onValueChange={(value) => {
                    if (value === NEW_CLIENT_OPTION) {
                      setClientName("");
                      setClientEmail("");
                      setClientPhone("");
                      return;
                    }
                    const record = savedClients.find((item) => item.id === value);
                    if (!record) return;
                    setClientName(record.name);
                    setClientEmail(record.email);
                    setClientPhone(record.phone);
                  }}
                  value={pickedClient?.id ?? ""}
                >
                  <SelectTrigger aria-label="Saved client" className="w-full" id="client-record">
                    <SelectValue
                      placeholder={
                        savedClients.length
                          ? "Choose a client, or type a new one below"
                          : "No clients on this project yet, type one below"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NEW_CLIENT_OPTION}>New client (type below)</SelectItem>
                    {savedClients.map((record) => (
                      <SelectItem key={record.id} value={record.id}>
                        {record.name || record.email || record.phone}
                        {record.email && record.name ? ` · ${record.email}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Saving an offer keeps this client on the project, so the next offer for them is
                  one click. You can always type a client who is not in the list.
                </p>
              </div>
              <Field label="Client name">
                <Input
                  autoComplete="name"
                  name="client_name"
                  onChange={(event) => setClientName(event.target.value)}
                  placeholder="Client’s full name (optional)"
                  value={clientName}
                />
              </Field>
              <Field label="Client email">
                <Input
                  autoComplete="email"
                  name="client_email"
                  onChange={(event) => setClientEmail(event.target.value)}
                  placeholder="client@example.com (optional)"
                  type="email"
                  value={clientEmail}
                />
              </Field>
              <Field label="Client phone">
                <Input
                  autoComplete="tel"
                  name="client_phone"
                  onChange={(event) => setClientPhone(event.target.value)}
                  placeholder="+1 555 0100"
                  type="tel"
                  value={clientPhone}
                />
              </Field>
              <Field label="Agent name">
                <Input
                  autoComplete="name"
                  name="agent_name"
                  onChange={(event) => setAgentName(event.target.value)}
                  placeholder="Your name"
                  value={agentName}
                />
              </Field>
              <Field label="Agent contact">
                <Input
                  name="agent_contact"
                  onChange={(event) => setAgentContact(event.target.value)}
                  placeholder="Email or phone"
                  value={agentContact}
                />
              </Field>
              <Field label="Offer date">
                <Input
                  name="offer_date"
                  onChange={(event) => setOfferDate(event.target.value)}
                  required
                  type="date"
                  value={offerDate}
                />
              </Field>
              <div className="space-y-2">
                <Label htmlFor="offer-valid-until">Valid through</Label>
                <Input
                  id="offer-valid-until"
                  max={unitPriceValidUntil ?? undefined}
                  name="valid_until"
                  onChange={(event) => setValidUntil(event.target.value)}
                  required
                  type="date"
                  value={validUntil}
                />
                <p className="text-xs text-muted-foreground">
                  {offerValidityHint({
                    offerDate,
                    unitPriceValidUntil,
                    defaultDays: settings.defaultOfferValidityDays,
                  })}
                </p>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="offer-proposal-note">Proposal note</Label>
                  <div className="flex items-center gap-2">
                    <Select onValueChange={setAiLanguage} value={aiLanguage}>
                      <SelectTrigger
                        aria-label="Proposal AI language"
                        className="h-7 w-28 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {OPENROUTER_LANGUAGES.map((lang) => (
                          <SelectItem key={lang} value={lang}>
                            {lang}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      className="h-7 px-2.5 text-xs whitespace-nowrap"
                      disabled={aiNoteBusy || !selectedUnit || aiConfigured === false}
                      onClick={() => void handleAiDraftNote()}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
                      {aiNoteBusy ? "Drafting…" : "AI Draft Note"}
                    </Button>
                  </div>
                </div>
                {aiConfigured === false ? (
                  <p className="text-xs text-amber-800">
                    AI drafting is off until a server key is added in{" "}
                    <Link className="underline underline-offset-2" to="/app/settings">
                      Settings → AI
                    </Link>
                    . You can still write the note yourself.
                  </p>
                ) : null}
                {aiNoteError ? (
                  <p className="text-xs text-destructive" role="alert">
                    {aiNoteError}
                  </p>
                ) : null}
                <Textarea
                  className="min-h-20"
                  id="offer-proposal-note"
                  name="note"
                  onChange={(event) => setOfferNote(event.target.value)}
                  placeholder="Optional note for this client proposal — or use AI Draft Note above"
                  value={offerNote}
                />
              </div>
            </div>

            <ExtraCostsEditor
              currency={project ? readText(project as unknown as Record<string, unknown>, "currency") || "EGP" : "EGP"}
              onChange={setExtraCosts}
              // The offer prints the club membership and the maintenance reserve from the
              // unit record, so a typed row under either name would be the same charge
              // twice. The editor says so instead of letting it happen quietly.
              ownedLines={{
                club: selectedUnit?.club_fee ?? 0,
                maintenance: liveComparison[0]?.maintenanceAmount ?? 0,
              }}
              value={extraCosts}
            />

            {selectedUnit && offerBuilderHoldLine(selectedUnit, formatDate) ? (
              <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm text-amber-900">
                {offerBuilderHoldLine(selectedUnit, formatDate)}
              </p>
            ) : null}

            {project && setupIssues.length ? (
              <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
                <p className="text-sm font-medium text-amber-900">
                  {project.ready_to_send
                    ? `${project.name} is marked ready to send, so these have to be finished first:`
                    : "This offer can be created now. In the PDF:"}
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
                  {setupIssues.map((issue) => (
                    <li key={issue.key}>{issue.text}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-amber-800">
                  {project.ready_to_send ? null : "Nothing here stops you. "}
                  The disclaimer and the site plan are set on the project, and a pin is placed by
                  hand on the plan:{" "}
                  <Link
                    className="underline underline-offset-2"
                    search={{ projectId: project.id }}
                    to="/app/projects"
                  >
                    open {project.name} in Projects
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 border-t border-border/80 pt-5">
              {editingId ? (
                <>
                  <span className="mr-auto text-xs text-muted-foreground">
                    Editing a saved offer. Saving overwrites it; its number stays the same.
                  </span>
                  <Button onClick={cancelEdit} type="button" variant="ghost">
                    Cancel edit
                  </Button>
                </>
              ) : null}
              <Button
                className="h-10 rounded-lg whitespace-nowrap"
                disabled={busy || !projectUnits.length || !projectPlans.length}
                type="submit"
              >
                <Plus aria-hidden="true" />{" "}
                {busy ? "Preparing…" : editingId ? "Save changes" : "Create & preview offer"}
              </Button>
            </div>
          </form>

          {isAdmin && pendingApprovals.length ? (
            <section className="no-print space-y-3 rounded-xl border border-amber-400/50 bg-amber-50/70 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Approvals waiting</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Offers held for a manager decision before they can go to a client.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-900">
                  {pendingApprovals.length}
                </span>
              </div>
              <div className="divide-y divide-amber-400/30 border-t border-amber-400/30">
                {pendingApprovals.map((offer) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0"
                    key={offer.id}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{clientNameLabel(offer.client_name)}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {offer.snapshot.unit.code} · {offer.agent_name || "Unassigned"} ·{" "}
                        {offer.approval_reason || "Discount above the standard policy"}
                      </p>
                    </div>
                    <ApprovalDecisionControls
                      offer={offer}
                      onDecision={(decision, reason) =>
                        void decideApproval(offer.id, decision, reason)
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="space-y-4 self-start rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Saved offers</h2>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {offers.length} total saved
                </p>
              </div>
            </div>

            {offers.length > 0 ? (
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label="Search saved offers"
                  className="pl-9"
                  onChange={(e) => setOfferSearch(e.target.value)}
                  placeholder="Search client or unit code"
                  value={offerSearch}
                />
              </div>
            ) : null}

            {filteredOffers.length ? (
              <div className="divide-y divide-border/80 border-t border-border/80">
                {filteredOffers.map((offer) => {
                  const currency = readText(offer.snapshot.project, "currency") || "USD";
                  const confirming = confirmDeleteId === offer.id;
                  const held = offerIsHeldForApproval(offer);
                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-3 last:pb-0"
                      key={offer.id}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-medium">
                            {offer.client_name.trim() || "No client yet"}
                          </p>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs capitalize text-muted-foreground">
                            <span
                              className={`size-1.5 rounded-full ${offerStatusDotClassFor(offer)}`}
                            />
                            {offerStatusLabel(offer)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {offer.snapshot.unit.code} ·{" "}
                          {formatCurrency(offer.snapshot.unit.listPrice, currency)} ·{" "}
                          {formatDate(offer.created_at)}
                        </p>
                        {normaliseExtraCosts(offer.snapshot.extraCosts).length ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Charged separately:{" "}
                            {normaliseExtraCosts(offer.snapshot.extraCosts)
                              .map(
                                (cost) =>
                                  `${cost.label} ${formatCurrency(cost.amount, currency)}`,
                              )
                              .join(" · ")}{" "}
                            (not part of the unit price)
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          className="h-8 rounded-md"
                          onClick={() => {
                            setAiMessagePreview("");
                            setPreview(offer);
                          }}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Open
                        </Button>
                        <Button
                          aria-label={
                            held
                              ? `PDF locked for ${clientNameLabel(offer.client_name, "the buyer")} until the discount is approved`
                              : `Download PDF for ${clientNameLabel(offer.client_name, "the buyer")}`
                          }
                          className="h-8 rounded-md px-2.5 text-xs whitespace-nowrap"
                          disabled={offerPdfBusyId === offer.id || held}
                          onClick={() => void handleQuickOfferPdf(offer)}
                          size="sm"
                          title={held ? "Locked until a manager approves the discount." : undefined}
                          type="button"
                          variant="outline"
                        >
                          <Download aria-hidden="true" className="size-3.5" />
                          {offerPdfBusyId === offer.id ? "…" : held ? "Locked" : "PDF"}
                        </Button>
                        {isAdmin ? (
                          confirming ? (
                            <div className="inline-flex items-center gap-1">
                              <Button
                                className="h-8 px-2 text-xs"
                                onClick={() => void handleDeleteOffer(offer.id)}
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
                              aria-label={`Delete offer for ${clientNameLabel(offer.client_name, "the buyer")}`}
                              className="size-8 text-muted-foreground hover:text-destructive"
                              onClick={() => setConfirmDeleteId(offer.id)}
                              size="icon"
                              type="button"
                              variant="ghost"
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                            </Button>
                          )
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="border-t border-border/80 py-10 text-center">
                <FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                <p className="mt-3 font-medium">
                  {offers.length ? "No matching offers" : "No offers yet"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {offers.length
                    ? "Try another client name or unit code."
                    : "Prepared offers will appear here."}
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/**
 * The spread groups a reader can jump between.
 *
 * The pages of each group are named by key and their numbers are read from the
 * sequence, so a spread that moves or is dropped cannot leave a chip pointing at
 * a page that is not in the document.
 */
const SPREAD_GROUPS = {
  cover: ["cover", "about_developer", "tagline"],
  project: ["overview", "location"],
  surroundings: [
    "facilities",
    "access",
    "business_dining",
    "entertainment",
    "clubhouse",
    "pools_gym",
    "lounges_coworking",
    "restaurants_cafes",
  ],
  homes: ["apartments_render", "building_render", "interior_intro", "interior_features"],
  personalized: ["unit_master_plan", "floor_plan", "payment_plan_a", "payment_plan_b"],
  closing: ["branded_apartments"],
} as const;

const SPREAD_GROUP_LABELS = {
  cover: "Cover, Developer & Tagline",
  project: "Overview & Location",
  surroundings: "Surroundings & Clubhouse",
  homes: "The Homes",
  personalized: "Unit & Payments",
  closing: "Closing",
} as const;

function sequenceSlot(key: string): number {
  return PROPOSAL_SLOTS.find((slot) => slot.key === key)?.slot ?? 0;
}

function spreadGroupRange(group: keyof typeof SPREAD_GROUPS): [number, number] {
  const numbers = SPREAD_GROUPS[group].map(sequenceSlot).filter((n) => n > 0);
  if (!numbers.length) return [1, 0];
  return [Math.min(...numbers), Math.max(...numbers)];
}

function spreadGroupLabel(group: keyof typeof SPREAD_GROUPS): string {
  const [min, max] = spreadGroupRange(group);
  const pad = (n: number) => String(n).padStart(2, "0");
  const range = min === max ? pad(min) : `${pad(min)}–${pad(max)}`;
  return `${range} ${SPREAD_GROUP_LABELS[group]}`;
}

function OfferDocument({
  offer,
  snapshot,
  assetUrls,
  isAdmin,
  aiLanguage,
  aiMessageBusy,
  aiMessagePreview,
  onAiLanguageChange,
  onApproveDecision,
  onClose,
  onCopyAiMessage,
  onDownloadPdf,
  onDraftClientMessage,
  onRevise,
  onEdit,
  onCopySummary,
  onSendWhatsapp,
  onStatusChange,
  pdfBusy,
  waBusy,
}: {
  offer: OfferRecord;
  snapshot: OfferSnapshotInput;
  assetUrls: Record<string, string>;
  isAdmin: boolean;
  aiLanguage: string;
  aiMessageBusy: boolean;
  aiMessagePreview: string;
  onAiLanguageChange: (language: string) => void;
  onApproveDecision: (decision: "approved" | "rejected", reason?: string) => void;
  onClose: () => void;
  onCopyAiMessage: () => void;
  onDownloadPdf: () => void;
  onDraftClientMessage: () => void;
  onRevise: () => void;
  onEdit: () => void;
  onCopySummary: () => void;
  onSendWhatsapp: (request: WhatsappSendRequest) => void;
  onStatusChange: (status: OfferStatus) => void;
  pdfBusy: boolean;
  waBusy: boolean;
}) {
  const projectName = readText(snapshot.project, "name") || "Property offer";
  const developerName = readText(snapshot.project, "developer_name") || projectName;
  const projectLocation = readText(snapshot.project, "location");
  const currency = readText(snapshot.project, "currency") || "USD";
  const brandColor = readText(snapshot.project, "brand_color") || "#1A3C34";
  const logoPath = readText(snapshot.project, "logo_path");
  const projectLogoPath = readText(snapshot.project, "project_logo_path");
  const logoSrc = logoPath ? assetUrls[logoPath] : undefined;
  const projectLogoSrc = (projectLogoPath ? assetUrls[projectLogoPath] : undefined) ?? logoSrc;
  const masterPath = readText(snapshot.project, "master_plan_path");
  const unnumberedMasterPath =
    readText(snapshot.project, "unnumbered_master_plan_path") || masterPath;
  const floorPath = readText(snapshot.buildingType, "floor_plan_path");
  const heldForApproval = offer.approval_status === "pending_approval";
  const { dossier, hotline, website, hotelBrand } = previewDossierFields(snapshot.project);
  const [spreadGroup, setSpreadGroup] = useState<
    "all" | "cover" | "project" | "surroundings" | "homes" | "personalized" | "closing"
  >("all");

  const pagePlan = useMemo(
    () => buildOfferPagePlan(snapshot.includedBrochurePages, snapshot.plans, { fullProposal: true }),
    [snapshot.includedBrochurePages, snapshot.plans],
  );

  const visibleEntries = useMemo(() => {
    if (spreadGroup === "all") return pagePlan;
    const [min, max] = spreadGroupRange(spreadGroup);
    return pagePlan.filter((e) => e.slot >= min && e.slot <= max);
  }, [pagePlan, spreadGroup]);

  const resolveSlotSrc = (path: string | null | undefined): string | undefined => {
    if (!path) return undefined;
    return assetUrls[path] ?? (path.startsWith("/") ? path : undefined);
  };

  return (
    <div className="mx-auto max-w-[880px] space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <Button onClick={onClose} size="sm" type="button" variant="ghost">
            <ArrowLeft aria-hidden="true" /> Back
          </Button>
          <div className="h-5 w-px bg-border" />
          <div>
            <p className="text-sm font-semibold">
              Proposal for {clientNameLabel(offer.client_name, "the buyer")}
              {offer.offer_number ? (
                <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground">
                  {offer.offer_number}
                </span>
              ) : null}
            </p>
            {snapshot.setupWarnings?.length ? (
              <p className="mt-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-xs text-amber-900">
                Created before the project was finished: {snapshot.setupWarnings.join(" ")}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground tabular-nums">
              {snapshot.unit.code} · Valid through {formatDate(offer.valid_until)}
              {offer.approval_status === "pending_approval"
                ? " · Pending discount approval"
                : offer.approval_status === "rejected"
                  ? " · Approval rejected"
                  : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OfferStatusControl isAdmin={isAdmin} offer={offer} onStatusChange={onStatusChange} />
          <Button
            className="whitespace-nowrap"
            onClick={onEdit}
            size="sm"
            type="button"
            variant="outline"
          >
            <Pencil aria-hidden="true" className="size-3.5" /> Edit
          </Button>
          <Button
            className="whitespace-nowrap"
            onClick={onRevise}
            size="sm"
            type="button"
            variant="outline"
            title="Start the next offer for this client, keeping this one as it was"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" /> Revise
          </Button>
          <Button
            className="whitespace-nowrap"
            disabled={aiMessageBusy}
            onClick={onDraftClientMessage}
            size="sm"
            type="button"
            variant="outline"
          >
            <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
            {aiMessageBusy ? "Drafting…" : "AI Message"}
          </Button>
          <Button
            className="whitespace-nowrap"
            onClick={onCopySummary}
            size="sm"
            type="button"
            variant="outline"
          >
            <Copy aria-hidden="true" className="size-3.5" /> Copy summary
          </Button>
          <WhatsappSend
            busy={waBusy}
            clientName={offer.client_name}
            disabled={!isAdmin}
            onSend={onSendWhatsapp}
            phone={offer.client_phone}
          />
          <Button
            disabled={pdfBusy || heldForApproval}
            onClick={onDownloadPdf}
            size="sm"
            title={heldForApproval ? "Locked until a manager approves the discount." : undefined}
            type="button"
          >
            <Download aria-hidden="true" />{" "}
            {pdfBusy
              ? "Generating PDF…"
              : heldForApproval
                ? "PDF locked until approved"
                : "Download PDF"}
          </Button>
          <Button onClick={() => window.print()} size="sm" type="button" variant="outline">
            <Printer aria-hidden="true" /> Print
          </Button>
        </div>
      </div>

      {offer.approval_status === "pending_approval" ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <div>
            <p className="font-semibold text-foreground">Discount exception pending approval</p>
            <p className="text-xs text-muted-foreground">
              {offer.approval_reason || "This offer exceeds the standard discount policy."}
            </p>
          </div>
          {isAdmin ? (
            <ApprovalDecisionControls offer={offer} onDecision={onApproveDecision} />
          ) : null}
        </div>
      ) : null}

      {aiMessagePreview ? (
        <div className="no-print space-y-2.5 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Sparkles aria-hidden="true" className="size-3.5" />
              AI Client Follow-up ({aiLanguage})
            </p>
            <div className="flex items-center gap-2">
              <Select onValueChange={onAiLanguageChange} value={aiLanguage}>
                <SelectTrigger aria-label="Message language" className="h-7 w-28 bg-card text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPENROUTER_LANGUAGES.map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {lang}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                className="h-7 px-2.5 text-xs"
                disabled={aiMessageBusy}
                onClick={onDraftClientMessage}
                size="sm"
                type="button"
                variant="outline"
              >
                Regenerate
              </Button>
              <Button
                className="h-7 px-2.5 text-xs"
                onClick={onCopyAiMessage}
                size="sm"
                type="button"
              >
                <Copy aria-hidden="true" className="size-3" /> Copy
              </Button>
            </div>
          </div>
          <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">
            {aiMessagePreview}
          </p>
        </div>
      ) : null}

      <div className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-card p-2">
        {(
          [
            ["all", `All ${pagePlan.length} spreads`],
            ["cover", spreadGroupLabel("cover")],
            ["project", spreadGroupLabel("project")],
            ["surroundings", spreadGroupLabel("surroundings")],
            ["homes", spreadGroupLabel("homes")],
            ["personalized", spreadGroupLabel("personalized")],
            ["closing", spreadGroupLabel("closing")],
          ] as const
        ).map(([key, label]) => (
          <button
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              spreadGroup === key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            key={key}
            onClick={() => setSpreadGroup(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {visibleEntries.map((entry, idx) => {
        const slotMeta = PROPOSAL_SLOTS.find((s) => s.slot === entry.slot);
        const spreadNum = String(entry.slot).padStart(2, "0");

        if (entry.kind === "brochure") {
          const page = snapshot.includedBrochurePages[entry.pageIndex];
          const path = page ? readText(page, "image_path") : "";
          const source = resolveSlotSrc(path);
          return (
            <section
              className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
              key={`brochure-${entry.slot}-${idx}`}
            >
              <SpreadBar badge={`Spread ${spreadNum} / ${PROPOSAL_SLOTS.length}`} title={slotMeta?.title ?? "Brochure"} />
              <div className="grid min-h-[420px] place-items-center bg-muted/20 p-4">
                {source ? (
                  <img
                    alt={`${projectName} ${slotMeta?.title ?? ""}`}
                    className="max-h-[75vh] w-full object-contain"
                    referrerPolicy="no-referrer"
                    src={source}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">Brochure spread {spreadNum}</p>
                )}
              </div>
            </section>
          );
        }

        if (entry.kind === "unit_master_plan") {
          const numberedSrc = resolveSlotSrc(masterPath);
          return (
            <section
              className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
              key={`unit-master-${idx}`}
            >
              <SpreadBar
                badge={`Spread ${spreadNum} / ${PROPOSAL_SLOTS.length} · Per unit`}
                title="Unit on the numbered master plan"
              />
              <div className="grid divide-y divide-border/70 md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="p-6">
                  <div className="relative overflow-hidden rounded-lg border border-border/80 bg-muted">
                    {numberedSrc ? (
                      <img
                        alt={`${projectName} numbered master plan`}
                        className="block h-auto w-full"
                        referrerPolicy="no-referrer"
                        src={numberedSrc}
                      />
                    ) : (
                      <div className="grid aspect-[4/3] place-items-center text-sm text-muted-foreground">
                        Numbered master plan image unavailable
                      </div>
                    )}
                    {snapshot.building.master_plan_x !== null &&
                    snapshot.building.master_plan_y !== null &&
                    numberedSrc ? (
                      <span
                        className="absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-xs font-bold text-white shadow"
                        style={{
                          left: `${snapshot.building.master_plan_x}%`,
                          top: `${snapshot.building.master_plan_y}%`,
                          backgroundColor: brandColor,
                        }}
                      >
                        {snapshot.building.code}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-col justify-between p-6">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: brandColor }}>
                      Unit callout
                    </p>
                    <h2 className="mt-1 font-display text-3xl">{snapshot.unit.code}</h2>
                    <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-border/80 bg-muted/30 p-4 text-sm">
                      <UnitDatum label="Building" value={`Building ${snapshot.building.code}`} />
                      <UnitDatum label="Floor" value={snapshot.unit.floor || "—"} />
                      <UnitDatum label="Door number" value={snapshot.unit.unitNumber || "—"} />
                      <UnitDatum label="Area" value={`${snapshot.unit.area} m²`} />
                      <UnitDatum label="Bedrooms" value={String(snapshot.unit.bedrooms)} />
                      <UnitDatum label="Finishing" value={snapshot.unit.finishing || "—"} />
                      <UnitDatum
                        label="Delivery"
                        value={snapshot.unit.deliveryPeriod || "To be confirmed"}
                      />
                      <UnitDatum
                        label="List price"
                        value={formatCurrency(snapshot.unit.listPrice, currency)}
                      />
                    </div>
                  </div>
                  {offer.note ? (
                    <div className="mt-4 rounded-lg border border-border/80 bg-muted/25 p-3.5 text-xs leading-5">
                      <p className="font-semibold" style={{ color: brandColor }}>
                        Advisor note
                      </p>
                      <p className="mt-1 text-muted-foreground">{offer.note}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          );
        }

        if (entry.kind === "floor_plan") {
          const floorSrc = resolveSlotSrc(floorPath);
          const rawUnit = snapshot.unit as unknown as Record<string, unknown>;
          const terraceVal = rawUnit["terrace_area"] ?? snapshot.buildingType?.["terrace_area"];
          const dressingVal =
            (typeof rawUnit["dressing_room"] === "string" && rawUnit["dressing_room"]) ||
            readText(snapshot.buildingType, "dressing_room") ||
            "Master dressing suite";
          const bathroomsVal = rawUnit["bathrooms"] ?? snapshot.buildingType?.["bathrooms"];
          const rooms = (
            (Array.isArray(rawUnit["room_dimensions"]) ? rawUnit["room_dimensions"] : null) ??
            (Array.isArray(snapshot.buildingType?.["room_dimensions"])
              ? snapshot.buildingType?.["room_dimensions"]
              : [])
          ) as RoomDimension[];
          const specs = Array.isArray(snapshot.buildingType?.["specifications"])
            ? (snapshot.buildingType["specifications"] as Array<Record<string, unknown>>)
            : [];
          return (
            <section
              className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
              key={`floor-plan-${idx}`}
            >
              <SpreadBar
                badge={`Spread ${spreadNum} / ${PROPOSAL_SLOTS.length} · Per unit`}
                title={`Floor plan · ${readText(snapshot.buildingType, "name") || snapshot.unit.code}`}
              />
              <div className="grid divide-y divide-border/70 md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="grid min-h-[340px] place-items-center bg-muted/30 p-6">
                  {floorSrc ? (
                    <img
                      alt={`${snapshot.unit.code} floor plan`}
                      className="max-h-[420px] w-full object-contain"
                      referrerPolicy="no-referrer"
                      src={floorSrc}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">Floor plan drawing not attached.</p>
                  )}
                </div>
                <div className="space-y-5 p-6">
                  <div className="grid grid-cols-3 gap-3 rounded-lg border border-border/80 bg-muted/25 p-3 text-xs">
                    <UnitDatum
                      label="Terrace"
                      value={typeof terraceVal === "number" ? `${terraceVal} m²` : "Included"}
                    />
                    <UnitDatum label="Dressing room" value={dressingVal} />
                    <UnitDatum
                      label="Bathrooms"
                      value={
                        typeof bathroomsVal === "number"
                          ? String(bathroomsVal)
                          : `${Math.max(1, snapshot.unit.bedrooms)} bath`
                      }
                    />
                  </div>
                  {rooms.length ? (
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: brandColor }}>
                        Room dimensions
                      </p>
                      <div className="divide-y divide-border/70 rounded-lg border border-border/80 text-xs">
                        {rooms.map((r) => (
                          <div className="flex items-center justify-between px-3 py-1.5" key={r.room}>
                            <span className="text-muted-foreground">{r.room}</span>
                            <span className="font-medium tabular-nums">{r.dimensions}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: brandColor }}>
                      Specifications
                    </p>
                    <table className="w-full overflow-hidden rounded-lg border border-border/80 text-left text-xs tabular-nums">
                      <thead className="text-white" style={{ backgroundColor: brandColor }}>
                        <tr>
                          <th className="px-3 py-1.5">Floor</th>
                          <th className="px-3 py-1.5">Area</th>
                          <th className="px-3 py-1.5">Beds</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {(specs.length
                          ? specs
                          : [{ floor: snapshot.unit.floor || "Typical", area: snapshot.unit.area, bedrooms: snapshot.unit.bedrooms }]
                        ).map((s, si) => (
                          <tr key={si}>
                            <td className="px-3 py-1.5">{String(s["floor"] ?? "—")}</td>
                            <td className="px-3 py-1.5">{String(s["area"] ?? snapshot.unit.area)} m²</td>
                            <td className="px-3 py-1.5">{String(s["bedrooms"] ?? snapshot.unit.bedrooms)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>
          );
        }

        if (entry.kind === "payment_plan") {
          const item = snapshot.plans[entry.planIndex];
          if (!item) return null;
          const { plan, calculation } = item;
          const totalPrincipal = calculation.installments.reduce((s, r) => s + r.amount, 0);
          const totalGarage = calculation.installments.reduce((s, r) => s + r.garageAmount, 0);
          const grandTotal = calculation.installments.reduce((s, r) => s + r.totalAmount, 0);
          return (
            <section
              className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
              key={`plan-${entry.label}-${idx}`}
            >
              <SpreadBar
                badge={`Spread ${spreadNum} / ${PROPOSAL_SLOTS.length} · Per offer`}
                title={`Payment Plan ${entry.label} · ${plan.name}`}
              />
              <div className="p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-border/80 bg-muted/25 px-4 py-3 text-sm tabular-nums">
                  <span className="font-semibold">
                    {entry.label === "A" ? "Longer payment schedule" : entry.label === "B" ? "Shorter payment schedule" : "Additional schedule"}
                  </span>
                  <span className="text-muted-foreground">
                    {plan.discountPercent}% discount · Unit price{" "}
                    <strong className="text-foreground">
                      {formatCurrency(calculation.planPrice, currency)}
                    </strong>{" "}
                    · {calculation.installments.length} installments
                  </span>
                </div>
                <div className="mt-4 overflow-x-auto rounded-lg border border-border/80">
                  <table className="w-full min-w-[600px] text-left text-xs tabular-nums">
                    <thead className="text-white" style={{ backgroundColor: brandColor }}>
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Payment</th>
                        <th className="px-3 py-2">Due date</th>
                        <th className="px-3 py-2 text-right">Share</th>
                        <th className="px-3 py-2 text-right">Unit payment</th>
                        <th className="px-3 py-2 text-right">Garage</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {calculation.installments.map((inst) => (
                        <tr
                          className={inst.deliveryMilestone ? "bg-primary/5 font-semibold" : ""}
                          key={`${plan.name}-${inst.number}`}
                        >
                          <td className="px-3 py-2">{inst.number}</td>
                          <td className="px-3 py-2">
                            {inst.label}
                            {inst.deliveryMilestone ? " · Delivery" : ""}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{formatDate(inst.date)}</td>
                          <td className="px-3 py-2 text-right">{inst.percentage.toFixed(2)}%</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(inst.amount, currency)}</td>
                          <td className="px-3 py-2 text-right">
                            {inst.garageAmount > 0 ? formatCurrency(inst.garageAmount, currency) : "—"}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatCurrency(inst.totalAmount, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-border bg-muted/40 font-semibold">
                      <tr>
                        <td className="px-3 py-2" colSpan={4}>
                          Schedule total
                        </td>
                        <td className="px-3 py-2 text-right">{formatCurrency(totalPrincipal, currency)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(totalGarage, currency)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(grandTotal, currency)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="mt-3 text-xs tabular-nums text-muted-foreground">
                  Maintenance reserve (separate lump sum):{" "}
                  <strong className="text-foreground">
                    {formatCurrency(calculation.maintenanceAmount, currency)}
                  </strong>
                </p>
                {/* What the developer charges on top, and what the schedule is worth
                    today. A rate the project never set has no line here at all. */}
                <div className="mt-3 space-y-1 border-t border-border/70 pt-2 text-xs tabular-nums text-muted-foreground">
                  {offerFinancials(calculation, readFinancialPolicy(snapshot.project)).lines.map(
                    (line) => (
                      <p className="flex items-center justify-between gap-3" key={line.key}>
                        <span>{line.label}</span>
                        <strong className="text-foreground">
                          {formatCurrency(line.amount, currency)}
                        </strong>
                      </p>
                    ),
                  )}
                </div>
              </div>
            </section>
          );
        }

        if (entry.kind === "payment_plan_comparison") {
          const first = snapshot.plans[0];
          return (
            <section
              className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm"
              key={`plan-comp-${idx}`}
            >
              <SpreadBar
                badge={`Spread ${spreadNum} / ${PROPOSAL_SLOTS.length} · Per offer`}
                title="Payment Plan B · Standard List Reference"
              />
              <div className="grid divide-y divide-border/70 p-6 md:grid-cols-2 md:divide-x md:divide-y-0 md:gap-6">
                <div className="space-y-2 text-sm">
                  <p className="text-xs font-semibold uppercase" style={{ color: brandColor }}>
                    Selected schedule
                  </p>
                  {first ? (
                    <p className="text-muted-foreground">
                      {first.plan.name}: {formatCurrency(first.calculation.planPrice, currency)} (
                      {first.plan.discountPercent}% discount, {first.calculation.installments.length}{" "}
                      installments).
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2 pt-4 text-sm md:pl-6 md:pt-0">
                  <p className="text-xs font-semibold uppercase" style={{ color: brandColor }}>
                    Standard list price reference
                  </p>
                  <p className="text-muted-foreground">
                    List price {formatCurrency(snapshot.unit.listPrice, currency)} + Garage{" "}
                    {formatCurrency(snapshot.unit.garagePrice, currency)}.
                  </p>
                </div>
              </div>
              {normaliseExtraCosts(snapshot.extraCosts).length ? (
                <div className="border-t border-border/70 px-6 pb-6 pt-4 text-sm">
                  <p className="text-xs font-semibold uppercase" style={{ color: brandColor }}>
                    Charged separately
                  </p>
                  <ul className="mt-1 space-y-1 tabular-nums">
                    {normaliseExtraCosts(snapshot.extraCosts).map((cost, index) => (
                      <li className="flex justify-between gap-3" key={`${cost.label}-${index}`}>
                        <span>{cost.label}</span>
                        <span>{formatCurrency(cost.amount, currency)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs italic text-muted-foreground">{extraCostsCaption()}</p>
                </div>
              ) : null}
            </section>
          );
        }

        // Studio static two-page spread (Spreads 01-17, 22, 23)
        const resolvedSlotKey: StaticSlotKey =
          entry.kind === "studio_spread" ? entry.slotKey : "cover";
        return (
          <StudioSpreadPreviewCard
            brandColor={brandColor}
            currency={currency}
            developerName={developerName}
            dossier={dossier}
            hotelBrand={hotelBrand}
            hotline={hotline}
            key={`studio-${resolvedSlotKey}-${idx}`}
            logoSrc={logoSrc}
            offer={offer}
            projectLocation={projectLocation}
            projectLogoSrc={projectLogoSrc}
            projectName={projectName}
            resolveSlotSrc={resolveSlotSrc}
            slotKey={resolvedSlotKey}
            slotNumber={entry.slot}
            slotTitle={slotMeta?.title ?? resolvedSlotKey}
            snapshot={snapshot}
            unnumberedMasterSrc={resolveSlotSrc(unnumberedMasterPath)}
            website={website}
          />
        );
      })}
    </div>
  );
}

function SpreadBar({ title, badge }: { title: string; badge: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/35 px-5 py-2.5 text-xs">
      <span className="font-semibold text-foreground">{title}</span>
      <span className="rounded-md bg-background px-2 py-0.5 font-medium text-muted-foreground tabular-nums">
        {badge}
      </span>
    </div>
  );
}

/** A developer's contact line, or nothing at all: the template's own numbers are not a fact. */
function contactLine(hotline: string, website: string): string {
  const parts = [hotline ? `Hotline: ${hotline}` : "", website].filter(Boolean);
  return parts.join(" · ");
}

export function StudioSpreadPreviewCard({
  slotKey,
  slotNumber,
  slotTitle,
  brandColor,
  projectName,
  developerName,
  projectLocation,
  currency,
  logoSrc,
  projectLogoSrc,
  unnumberedMasterSrc,
  hotline,
  website,
  hotelBrand,
  dossier,
  offer,
  snapshot,
  resolveSlotSrc,
}: {
  slotKey: StaticSlotKey;
  slotNumber: number;
  slotTitle: string;
  brandColor: string;
  projectName: string;
  developerName: string;
  projectLocation: string;
  currency: string;
  logoSrc: string | undefined;
  projectLogoSrc: string | undefined;
  unnumberedMasterSrc: string | undefined;
  hotline: string;
  website: string;
  hotelBrand: string;
  dossier: Partial<ProposalDossier>;
  offer: OfferRecord;
  snapshot: OfferSnapshotInput;
  resolveSlotSrc: (path: string | null | undefined) => string | undefined;
}) {
  const badge = `Spread ${String(slotNumber).padStart(2, "0")} / ${PROPOSAL_SLOTS.length} · Static`;

  if (slotKey === "cover") {
    return (
      <section className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
        <SpreadBar badge={badge} title="Cover" />
        <div className="grid md:grid-cols-2">
          <div className="flex flex-col justify-between bg-muted/30 p-7">
            <div className="space-y-3">
              {logoSrc ? (
                <img alt={developerName} className="h-12 w-auto object-contain" src={logoSrc} />
              ) : (
                <span
                  className="inline-grid size-12 place-items-center rounded-lg text-sm font-bold text-white"
                  style={{ backgroundColor: brandColor }}
                >
                  {developerName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: brandColor }}>
                  Developer
                </p>
                <p className="font-display text-2xl">{developerName}</p>
                {contactLine(hotline, website) ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {contactLine(hotline, website)}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-8 rounded-xl border border-border/80 bg-card p-4 text-xs">
              <p className="font-semibold" style={{ color: brandColor }}>
                Prepared exclusively for {offer.client_name}
              </p>
              <p className="mt-1 text-muted-foreground tabular-nums">
                Unit {snapshot.unit.code} · {formatCurrency(snapshot.unit.listPrice, currency)} · Valid
                until {formatDate(offer.valid_until)}
              </p>
            </div>
          </div>
          <div
            className="flex flex-col justify-center p-8 text-white"
            style={{ backgroundColor: brandColor }}
          >
            {projectLogoSrc ? (
              <img
                alt={projectName}
                className="mb-6 h-14 w-fit rounded-lg bg-white p-2 object-contain"
                src={projectLogoSrc}
              />
            ) : null}
            <p className="text-xs uppercase tracking-widest text-white/75">Official Residence Dossier</p>
            <h2 className="mt-2 font-display text-4xl">{projectName}</h2>
            <p className="mt-2 text-sm text-white/80">{projectLocation}</p>
          </div>
        </div>
      </section>
    );
  }

  if (slotKey === "tagline") {
    return (
      <section className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 shadow-sm">
        <SpreadBar badge={badge} title="Tagline" />
        <div
          className="grid min-h-[260px] place-items-center px-8 py-14 text-center text-white"
          style={{ backgroundColor: brandColor }}
        >
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl">
              {dossier.tagline || `Elevated Living at ${projectName}`}
            </h2>
            <p className="mt-3 text-sm text-white/80">
              {dossier.tagline_subtitle || `${projectName} · ${projectLocation}`}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const spreadVisual = (src: string | undefined, placeholder: string) =>
    src ? (
      <img alt={placeholder} className="h-56 w-full rounded-lg border border-border/80 object-cover" src={src} />
    ) : (
      <div
        className="grid h-56 place-items-center rounded-lg border border-border/80 p-4 text-center text-xs font-medium text-white"
        style={{ backgroundColor: brandColor }}
      >
        {placeholder}
      </div>
    );

  let leftContent: React.ReactNode = null;
  let rightContent: React.ReactNode = null;

  switch (slotKey) {
    case "overview":
      leftContent = spreadVisual(
        resolveSlotSrc(dossier.overview_image_path) ?? unnumberedMasterSrc,
        `${projectName} · Illustration`,
      );
      rightContent = (
        <div className="space-y-3 text-sm">
          <h3 className="font-display text-2xl">{dossier.overview_title || projectName}</h3>
          <p className="leading-6 text-muted-foreground">{dossier.overview_text}</p>
          <ul className="space-y-1.5 text-xs">
            {(dossier.overview_highlights ?? []).map((h, i) => (
              <li className="flex items-start gap-2" key={i}>
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      );
      break;
    case "location":
      leftContent = (
        <div className="space-y-3">
          {spreadVisual(resolveSlotSrc(dossier.location_map_path), `${projectLocation} · Location Map`)}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(dossier.landmarks ?? []).map((lm, i) => (
              <div className="rounded-lg border border-border/80 bg-muted/25 p-2.5" key={i}>
                <p className="font-semibold text-primary">{lm.travelTime}</p>
                <p className="text-muted-foreground">{lm.name}</p>
              </div>
            ))}
          </div>
        </div>
      );
      rightContent = (
        <div className="space-y-2 text-sm">
          <h3 className="font-display text-2xl">Location &amp; connectivity</h3>
          <p className="leading-6 text-muted-foreground">{dossier.location_text}</p>
        </div>
      );
      break;
    case "access":
      leftContent = (
        <div className="space-y-2">
          {spreadVisual(unnumberedMasterSrc, "Unnumbered Master Plan (No Building Numbers)")}
          {dossier.neighboring_development ? (
            <p className="text-xs text-muted-foreground">
              Neighboring development: {dossier.neighboring_development}
            </p>
          ) : null}
        </div>
      );
      rightContent = (
        <div className="space-y-3 text-sm">
          <p className="text-lg font-semibold">{dossier.entry_points_count ?? 4} Entry Points</p>
          <ul className="space-y-1.5 text-xs text-muted-foreground">
            {(dossier.access_roads ?? []).map((r, i) => (
              <li key={i}>• {r}</li>
            ))}
          </ul>
          <p className="rounded-lg border border-border/80 bg-muted/25 p-3 text-[11px] text-muted-foreground">
            {dossier.access_disclaimer || readText(snapshot.project, "disclaimer")}
          </p>
        </div>
      );
      break;
    case "branded_apartments":
      leftContent = spreadVisual(
        resolveSlotSrc(dossier.branded_apartments_image_path),
        hotelBrand ? `${hotelBrand} Branded Apartments` : "Branded Residences",
      );
      rightContent = (
        <div className="space-y-3 text-sm">
          <h3 className="font-display text-2xl">
            {dossier.branded_apartments_title || (hotelBrand ? `${hotelBrand} Branded Apartments` : "Branded Residences")}
          </h3>
          <p className="leading-6 text-muted-foreground">{dossier.branded_apartments_text}</p>
          <ul className="space-y-1.5 text-xs">
            {(dossier.branded_apartments_features ?? []).map((f, i) => (
              <li className="flex items-start gap-2" key={i}>
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>
      );
      break;
    case "about_developer":
      leftContent = (
        <div className="space-y-3 text-sm">
          <h3 className="font-display text-2xl">About {developerName}</h3>
          {dossier.developer_history?.trim() ? (
            <p className="leading-6 text-muted-foreground">{dossier.developer_history}</p>
          ) : (
            <p className="text-xs text-muted-foreground">Company history has not been entered yet.</p>
          )}
          {contactLine(hotline, website) ? (
            <p className="text-xs text-muted-foreground">{contactLine(hotline, website)}</p>
          ) : null}
        </div>
      );
      rightContent = (
        <div className="grid grid-cols-2 gap-3">
          {(dossier.developer_track_record ?? []).map((item, i) => (
            <div className="rounded-xl border border-border/80 bg-muted/25 p-3.5" key={i}>
              <p className="font-display text-2xl text-primary">{item.metric}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.label}</p>
            </div>
          ))}
        </div>
      );
      break;
    default: {
      const copyMap: Partial<
        Record<
          StaticSlotKey,
          { body?: string | undefined; extra?: string | undefined; img?: string | null | undefined }
        >
      > = {
        facilities: { body: dossier.facilities_intro, img: dossier.facilities_image_path },
        business_dining: { body: dossier.business_park_text, extra: dossier.fb_outlets, img: dossier.business_dining_image_path },
        entertainment: { body: dossier.entertainment_area_text, extra: dossier.entertainment_outlets, img: dossier.entertainment_image_path },
        clubhouse: { body: dossier.clubhouse_text, img: dossier.clubhouse_image_path },
        pools_gym: { body: dossier.pools_gym_text, extra: (dossier.pools_gym_highlights ?? []).join(" · "), img: dossier.pools_gym_image_path },
        lounges_coworking: { body: dossier.lounges_coworking_text, img: dossier.lounges_coworking_image_path },
        restaurants_cafes: { body: dossier.restaurants_cafes_text, img: dossier.restaurants_cafes_image_path },
        apartments_render: { body: dossier.apartments_render_caption, img: dossier.apartments_render_image_path },
        building_render: { body: dossier.building_render_caption, img: dossier.building_render_image_path },
        interior_intro: { body: dossier.interior_intro_text, img: dossier.interior_intro_image_path },
        interior_features: {
          body: dossier.interior_features_text,
          extra: (dossier.interior_features ?? []).join(" · "),
          img: dossier.interior_features_image_path,
        },
      };
      const entryCopy = copyMap[slotKey];
      leftContent = spreadVisual(resolveSlotSrc(entryCopy?.img), `${projectName} · ${slotTitle}`);
      rightContent = (
        <div className="space-y-3 text-sm">
          <h3 className="font-display text-2xl">{slotTitle}</h3>
          <p className="leading-6 text-muted-foreground">{entryCopy?.body}</p>
          {entryCopy?.extra ? (
            <p className="rounded-lg border border-border/80 bg-muted/25 p-3 text-xs text-muted-foreground">
              {entryCopy.extra}
            </p>
          ) : null}
        </div>
      );
      break;
    }
  }

  return (
    <section className="print-sheet print-page-break overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
      <SpreadBar badge={badge} title={slotTitle} />
      <div className="grid gap-6 divide-y divide-border/70 p-6 md:grid-cols-2 md:divide-x md:divide-y-0">
        <div>{leftContent}</div>
        <div className="pt-4 md:pl-6 md:pt-0">{rightContent}</div>
      </div>
    </section>
  );
}

function fromPlanRecord(record: PlanRecord): PaymentPlan {
  const rows = Array.isArray(record.schedule_rows) ? record.schedule_rows : [];
  return {
    name: record.name,
    discountPercent: Number(record.discount_percent),
    startDate: record.start_date,
    monthsBetweenInstallments: record.months_between_installments,
    scheduleRows: rows,
    garageInstallments: record.garage_installments,
    validityStart: record.validity_start,
    validityEnd: record.validity_end,
    // The source travels with the term into the snapshot, so the page can hedge the
    // frequency without asking the database at export time.
    termsSource: record.terms_source ?? null,
    termsDocument: record.terms_document ?? null,
  } as PaymentPlan & { termsSource?: string | null; termsDocument?: string | null };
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
    maintenanceSource: unit.maintenance_source ?? null,
    maintenanceDocument: unit.maintenance_document ?? null,
    clubFee: unit.club_fee ?? null,
    clubFeeLabel: unit.club_fee_label ?? null,
    basePrice: unit.base_price ?? null,
    finishingPrice: unit.finishing_price ?? null,
    bathrooms: unit.bathrooms ?? null,
    terraceArea: unit.terrace_area ?? null,
    dressingRoom: unit.dressing_room ?? null,
    roomDimensions: unit.room_dimensions ?? null,
  };
}

function buildingTypeFor(
  unit: Unit,
  building: Building,
  types: BuildingType[],
): Record<string, unknown> | null {
  const targetId = unit.building_type_id ?? building.building_type_id;
  const resolved = types.find((item) => item.id === targetId) ?? null;
  if (unit.floor_plan_path) {
    return {
      ...(resolved ?? {
        id: unit.id,
        project_id: unit.project_id,
        name: `Unit ${unit.code} custom floor plan`,
        specifications: [],
      }),
      floor_plan_path: unit.floor_plan_path,
    };
  }
  return resolved;
}

function readText(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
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
  const id = `offer-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className={`space-y-2 ${className}`}>
      <Label htmlFor={id}>{label}</Label>
      {React.cloneElement(children as React.ReactElement<{ id?: string }>, { id })}
    </div>
  );
}

function UnitDatum({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-medium tabular-nums">{value}</p>
    </div>
  );
}

const EXPORT_BLOCK_PREFIX = "Cannot export this offer yet";

/**
 * One control for both places a manager can decide on a discount exception: the
 * Approvals waiting queue and the offer preview. They previously drifted, and
 * the preview rejected without asking why.
 */
function ApprovalDecisionControls({
  offer,
  onDecision,
}: {
  offer: OfferRecord;
  onDecision: (decision: "approved" | "rejected", reason?: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  if (!offerIsHeldForApproval(offer)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        className="h-8 text-xs"
        onClick={() => {
          setRejecting(true);
          setReason("");
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        Reject
      </Button>
      <Button
        className="h-8 text-xs"
        onClick={() => onDecision("approved")}
        size="sm"
        type="button"
      >
        Approve discount
      </Button>
      {rejecting ? (
        <div className="basis-full rounded-lg border border-border/70 bg-background/70 p-3">
          <Label className="text-xs" htmlFor={`reject-reason-${offer.id}`}>
            Why is this being rejected? The agent sees this.
          </Label>
          <Textarea
            className="mt-1.5 min-h-16 text-sm"
            id={`reject-reason-${offer.id}`}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. 8% is too far above the standard 3% discount cap"
            value={reason}
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <Button onClick={() => setRejecting(false)} size="sm" type="button" variant="ghost">
              Cancel
            </Button>
            <Button
              disabled={!reason.trim()}
              onClick={() => {
                onDecision("rejected", reason.trim());
                setRejecting(false);
                setReason("");
              }}
              size="sm"
              type="button"
              variant="destructive"
            >
              Confirm rejection
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
