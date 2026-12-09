import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { objectsToCsvDocument, parseCsv, parseSpreadsheetFile } from "@/lib/csv";
import { buildPaymentSchedule, createOfferSnapshot } from "@/lib/offer-engine";
import {
  buildInventoryPdfDocument,
  buildOfferPdfDocument,
  buildPaymentPlansPdfDocument,
} from "@/lib/offer-pdf";
import { handleOpenRouterRequest } from "@/lib/openrouter.server";
import {
  bulkUpdateUnits,
  createOffer,
  createPaymentPlan,
  createProject,
  createProjectDocument,
  createUnits,
  deleteOffer,
  deletePaymentPlan,
  deleteProject,
  deleteProjectDocument,
  duplicatePaymentPlan,
  exportWorkspaceBackupAsync,
  getCurrentUser,
  importWorkspaceSnapshot,
  listBuildingTypes,
  listBuildings,
  listOffers,
  listPaymentPlans,
  listProjectDocuments,
  listProjects,
  listUnits,
  resetWorkspaceDemo,
  resolveAssetUrlAsync,
  signInAsDemo,
  signOutWorkspace,
  storeProjectAsset,
  updateOfferStatus,
  updateUnit,
  updateWorkspaceSettings,
} from "@/lib/workspace-store";
import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it.each([
    "/",
    "/app",
    "/app/projects",
    "/app/units",
    "/app/plans",
    "/app/offers",
    "/app/settings",
  ])("matches a route for %s instead of falling back to not found", (pathname) => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes(pathname);
    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Workspace store, PDF generation & backup workflow", () => {
  it("supports demo sign-in, bulk updates, offer statuses, PDF generation, and full-asset backup round-trip", async () => {
    resetWorkspaceDemo();
    const admin = signInAsDemo("admin");
    expect(getCurrentUser()?.id).toBe(admin.id);
    expect(listProjects().length).toBeGreaterThanOrEqual(1);

    const project = createProject({
      name: "Harborline Lofts",
      developer_name: "Harborline Dev",
      location: "East Quay",
      currency: "EUR",
      developer_email: "sales@harborline.example",
      developer_phone: "+33 1 55 00 11 22",
      disclaimer: "Subject to formal reservation agreement.",
      brand_color: "#1E3A5F",
    });
    expect(listProjects().some((p) => p.id === project.id)).toBe(true);
    expect(project.brand_color).toBe("#1E3A5F");

    // Store a synthetic local project logo asset to test full backup round-trip
    const logoFile = new File(["png-mock-bytes"], "logo.png", { type: "image/png" });
    const logoPath = await storeProjectAsset(project.id, "logo", logoFile);
    expect(await resolveAssetUrlAsync(logoPath)).toContain("data:image/png");

    // Seed sample offer & duplicate plan verification
    const existingPlans = listPaymentPlans();
    const firstPlan = existingPlans[0]!;
    const duplicated = duplicatePaymentPlan(firstPlan.id);
    expect(duplicated.name).toContain("(Copy)");
    deletePaymentPlan(duplicated.id);

    const sampleUnit = listUnits()[0]!;
    const originalPrice = sampleUnit.list_price;
    const bulkUpdatedCount = bulkUpdateUnits([sampleUnit.id], {
      status: "reserved",
      priceAdjustmentPercent: 10,
    });
    expect(bulkUpdatedCount).toBe(1);
    const updatedSampleUnit = listUnits().find((u) => u.id === sampleUnit.id)!;
    expect(updatedSampleUnit.status).toBe("reserved");
    expect(updatedSampleUnit.list_price).toBe(Math.round(originalPrice * 1.1));
    bulkUpdateUnits([sampleUnit.id], { status: "available" });

    const sampleBuilding = listBuildings().find((b) => b.id === sampleUnit.building_id)!;
    const sampleProject = {
      ...listProjects().find((p) => p.id === sampleUnit.project_id)!,
      brand_color: "#1E3A5F",
    };

    const calculation = buildPaymentSchedule(
      {
        id: sampleUnit.id,
        code: sampleUnit.code,
        floor: sampleUnit.floor,
        unitNumber: sampleUnit.unit_number,
        area: sampleUnit.area,
        bedrooms: sampleUnit.bedrooms,
        finishing: sampleUnit.finishing,
        deliveryPeriod: sampleUnit.delivery_period,
        status: sampleUnit.status,
        listPrice: sampleUnit.list_price,
        garagePrice: sampleUnit.garage_price,
        priceValidUntil: sampleUnit.price_valid_until,
        maintenancePercent: sampleUnit.maintenance_percent,
        maintenanceBase: sampleUnit.maintenance_base,
      },
      {
        name: firstPlan.name,
        discountPercent: firstPlan.discount_percent,
        startDate: firstPlan.start_date,
        monthsBetweenInstallments: firstPlan.months_between_installments,
        scheduleRows: firstPlan.schedule_rows,
        garageInstallments: firstPlan.garage_installments,
        validityStart: firstPlan.validity_start,
        validityEnd: firstPlan.validity_end,
      },
    );

    const snapshot = createOfferSnapshot({
      project: sampleProject,
      unit: {
        id: sampleUnit.id,
        code: sampleUnit.code,
        floor: sampleUnit.floor,
        unitNumber: sampleUnit.unit_number,
        area: sampleUnit.area,
        bedrooms: sampleUnit.bedrooms,
        finishing: sampleUnit.finishing,
        deliveryPeriod: sampleUnit.delivery_period,
        status: sampleUnit.status,
        listPrice: sampleUnit.list_price,
        garagePrice: sampleUnit.garage_price,
        priceValidUntil: sampleUnit.price_valid_until,
        maintenancePercent: sampleUnit.maintenance_percent,
        maintenanceBase: sampleUnit.maintenance_base,
      },
      building: {
        id: sampleBuilding.id,
        code: sampleBuilding.code,
        master_plan_x: sampleBuilding.master_plan_x,
        master_plan_y: sampleBuilding.master_plan_y,
      },
      buildingType: null,
      includedBrochurePages: [],
      plans: [
        {
          plan: {
            name: firstPlan.name,
            discountPercent: firstPlan.discount_percent,
            startDate: firstPlan.start_date,
            monthsBetweenInstallments: firstPlan.months_between_installments,
            scheduleRows: firstPlan.schedule_rows,
            garageInstallments: firstPlan.garage_installments,
            validityStart: firstPlan.validity_start,
            validityEnd: firstPlan.validity_end,
          },
          calculation,
        },
      ],
    });

    const offer = createOffer({
      project_id: sampleProject.id,
      unit_id: sampleUnit.id,
      created_by: admin.id,
      client_name: "Test Client",
      client_email: "client@example.com",
      client_phone: "+1 555 0199",
      agent_name: admin.name,
      agent_contact: admin.email,
      offer_date: firstPlan.start_date,
      valid_until: firstPlan.validity_end ?? firstPlan.start_date,
      note: "Automated test offer",
      snapshot,
    });
    // A new offer is a draft: nobody has sent it yet, and "sent" used to be the
    // default, so every offer was born claiming to have gone out.
    expect(offer.status).toBe("draft");
    const acceptedOffer = updateOfferStatus(offer.id, "accepted");
    expect(acceptedOffer.status).toBe("accepted");
    expect(listOffers().find((o) => o.id === offer.id)?.status).toBe("accepted");

    // Verify programmatic PDF document generation produces expected 4-page legacy baseline (1 plan) and 23-page full proposal
    const pdfDoc = await buildOfferPdfDocument(acceptedOffer, snapshot, {});
    expect(pdfDoc.getNumberOfPages()).toBe(4);
    const pdfBuffer = pdfDoc.output("arraybuffer");
    expect(pdfBuffer.byteLength).toBeGreaterThan(2000);

    // The 23-spread sequence is the operator's draft; a client copy drops the spreads
    // with nothing sourced to print, so it is shorter and never blank.
    const fullPdfDoc = await buildOfferPdfDocument(
      acceptedOffer,
      { ...snapshot, fullProposal: true },
      {},
      { mode: "draft" },
    );
    expect(fullPdfDoc.getNumberOfPages()).toBe(22);

    // Verify cover overflow pagination when many plans are included
    const manyPlansSnapshot = {
      ...snapshot,
      plans: Array.from({ length: 14 }, (_, idx) => ({
        ...snapshot.plans[0]!,
        plan: { ...snapshot.plans[0]!.plan, name: `Option ${idx + 1}` },
      })),
    };
    const overflowPdfDoc = await buildOfferPdfDocument(acceptedOffer, manyPlansSnapshot, {});
    expect(overflowPdfDoc.getNumberOfPages()).toBeGreaterThan(4);

    // Verify Payment Plan pagination when schedule has many installments
    const longScheduleSnapshot = {
      ...snapshot,
      plans: [
        {
          ...snapshot.plans[0]!,
          calculation: {
            ...snapshot.plans[0]!.calculation,
            installments: Array.from({ length: 40 }, (_, idx) => ({
              number: idx + 1,
              label: `Installment ${idx + 1}`,
              date: "2027-01-01",
              percentage: 2.5,
              amount: 5000,
              garageAmount: 0,
              totalAmount: 5000,
              deliveryMilestone: idx === 39,
            })),
          },
        },
      ],
    };
    const longSchedulePdfDoc = await buildOfferPdfDocument(acceptedOffer, longScheduleSnapshot, {});
    // A long schedule is set in columns on its own page, so more instalments no longer
    // add pages: forty payments print on the one schedule page.
    expect(longSchedulePdfDoc.getNumberOfPages()).toBe(4);

    // Verify full async JSON export / import round-trip preserves settings, offers, and binary assets
    updateWorkspaceSettings({ companyName: "Custom Brokerage" });
    const exportedJson = await exportWorkspaceBackupAsync();
    resetWorkspaceDemo();
    expect(await resolveAssetUrlAsync(logoPath)).toBeNull();
    const restored = importWorkspaceSnapshot(exportedJson);
    expect(restored.settings.companyName).toBe("Custom Brokerage");
    expect(listOffers().some((o) => o.id === offer.id)).toBe(true);
    expect(await resolveAssetUrlAsync(logoPath)).toContain("data:image/png");

    deleteOffer(offer.id);
    deleteProject(project.id);
    signOutWorkspace();
    expect(getCurrentUser()).toBeNull();

    expect(typeof createUnits).toBe("function");
    expect(typeof createPaymentPlan).toBe("function");
  });

  it("parses semicolon, tab-delimited, and JSON availability sheets accurately", async () => {
    const semiCsv = 'code;building;area;list_price;finishing\n"A-101";A;125;350000;"Turnkey; Luxe"';
    const semiParsed = parseCsv(semiCsv);
    expect(semiParsed.headers).toEqual(["code", "building", "area", "list_price", "finishing"]);
    expect(semiParsed.rows).toEqual([["A-101", "A", "125", "350000", "Turnkey; Luxe"]]);

    const tsv = "code\tbuilding\tarea\tlist_price\nB-202\tB\t98\t245000";
    const tsvParsed = parseCsv(tsv);
    expect(tsvParsed.headers).toEqual(["code", "building", "area", "list_price"]);
    expect(tsvParsed.rows).toEqual([["B-202", "B", "98", "245000"]]);

    const jsonFile = new File(
      [JSON.stringify({ units: [{ code: "C-101", building: "C", area: 110, list_price: 290000 }] })],
      "units.json",
      { type: "application/json" },
    );
    const jsonParsed = await parseSpreadsheetFile(jsonFile);
    expect(jsonParsed.headers).toEqual(["code", "building", "area", "list_price"]);
    expect(jsonParsed.rows).toEqual([["C-101", "C", "110", "290000"]]);

    const normalized = objectsToCsvDocument([{ code: "D-01", area: 88 }]);
    expect(normalized.headers).toEqual(["code", "area"]);
    expect(normalized.rows).toEqual([["D-01", "88"]]);
  });

  it("exports inventory & payment plans PDFs and manages project vault documents and unit floor plans", async () => {
    resetWorkspaceDemo();
    signInAsDemo("admin");
    const project = listProjects()[0]!;
    const units = listUnits().filter((u) => u.project_id === project.id);
    const buildings = listBuildings().filter((b) => b.project_id === project.id);
    const types = listBuildingTypes().filter((t) => t.project_id === project.id);
    const plans = listPaymentPlans().filter((p) => p.project_id === project.id);

    const invDoc = await buildInventoryPdfDocument(project, units, buildings, types, null);
    expect(invDoc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(invDoc.output("arraybuffer").byteLength).toBeGreaterThan(1500);

    const plansDoc = await buildPaymentPlansPdfDocument(project, plans, units[0] ?? null, null);
    expect(plansDoc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(plansDoc.output("arraybuffer").byteLength).toBeGreaterThan(1500);

    const docFile = new File(["contract-body"], "reservation-contract.txt", { type: "text/plain" });
    const docPath = await storeProjectAsset(project.id, "vault-contract", docFile);
    const savedDoc = createProjectDocument({
      project_id: project.id,
      name: docFile.name,
      category: "contract",
      mime_type: docFile.type,
      size_bytes: docFile.size,
      file_path: docPath,
    });
    expect(listProjectDocuments().some((d) => d.id === savedDoc.id)).toBe(true);

    const unitPlanFile = new File(["floor-bytes"], "custom-plan.png", { type: "image/png" });
    const unitPlanPath = await storeProjectAsset(project.id, "unit-floor-plans", unitPlanFile);
    const updatedUnit = updateUnit(units[0]!.id, { floor_plan_path: unitPlanPath });
    expect(updatedUnit.floor_plan_path).toBe(unitPlanPath);

    const backup = await exportWorkspaceBackupAsync();
    resetWorkspaceDemo();
    importWorkspaceSnapshot(backup);
    expect(listProjectDocuments().some((d) => d.id === savedDoc.id)).toBe(true);
    expect(await resolveAssetUrlAsync(docPath)).toContain("data:text/plain");
    expect(await resolveAssetUrlAsync(unitPlanPath)).toContain("data:image/png");

    deleteProjectDocument(savedDoc.id);
    expect(await resolveAssetUrlAsync(docPath)).toBeNull();
  });

  it("enforces security boundaries on OpenRouter server handler", async () => {
    const prevKey = process.env["OPENROUTER_API_KEY"];
    delete process.env["OPENROUTER_API_KEY"];
    try {
      const statusRes = await handleOpenRouterRequest(
        new Request("http://localhost:3000/api/openrouter/status"),
      );
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { configured: boolean; models: unknown[] };
      expect(statusJson.configured).toBe(false);
      expect(statusJson.models.length).toBeGreaterThan(0);

      const csrfRes = await handleOpenRouterRequest(
        new Request("http://localhost:3000/api/openrouter/complete", {
          method: "POST",
          body: JSON.stringify({ task: "extract_project" }),
        }),
      );
      expect(csrfRes.status).toBe(403);

      // No workspace database, so there is no session to check and no company to
      // charge: the route refuses rather than falling back to the caller's address.
      const unconfiguredRes = await handleOpenRouterRequest(
        new Request("http://localhost:3000/api/openrouter/complete", {
          method: "POST",
          headers: { "X-Requested-With": "UnitOfferStudio" },
          body: JSON.stringify({ task: "extract_project", documentText: "Project sample" }),
        }),
      );
      expect(unconfiguredRes.status).toBe(503);
      expect(await unconfiguredRes.json()).toEqual({
        error: "AI is not available: the workspace database is not configured on this server.",
        code: "database_unconfigured",
      });

      process.env["OPENROUTER_API_KEY"] = "test-placeholder-key";
      const stillNoDatabaseRes = await handleOpenRouterRequest(
        new Request("http://localhost:3000/api/openrouter/complete", {
          method: "POST",
          headers: { "X-Requested-With": "UnitOfferStudio" },
          body: JSON.stringify({ task: "invalid_task" }),
        }),
      );
      expect(stillNoDatabaseRes.status).toBe(503);
    } finally {
      if (prevKey !== undefined) {
        process.env["OPENROUTER_API_KEY"] = prevKey;
      } else {
        delete process.env["OPENROUTER_API_KEY"];
      }
    }
  });
});
