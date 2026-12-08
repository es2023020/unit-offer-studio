/**
 * The store still owns the in-memory and local copy of every row; these wrappers
 * add the database write when a real session exists, and throw when that write
 * fails so the screen can say the change was not saved.
 */
import {
  createBuilding,
  createProject,
  createBuildingType,
  createProjectDocument,
  createUnits,
  deleteBrochurePage,
  deleteBuilding,
  deleteBuildingType,
  deletePaymentPlan,
  deleteProject,
  deleteProjectDocument,
  deleteUnit,
  duplicatePaymentPlan,
  listBrochurePages,
  listUnits,
  applyBulkUnitEdit,
  planBulkUnitEdit,
  restoreBrochurePages,
  restoreUnit,
  updateBuilding,
  updateBuildingType,
  updatePaymentPlan,
  updateProject,
  updateUnit,
} from "@/lib/workspace-store";
import { refreshWorkspace } from "@/lib/workspace-store";
import type { BrochurePage, Unit, ProjectDocument } from "@/lib/workspace-store";
import type { BulkUnitEdit } from "@/lib/workspace-store";
import { formatHoldNote } from "@/lib/unit-hold";
import type { ProjectCopy } from "@/lib/project-copy";

type NewUnit = Omit<Unit, "id" | "created_at" | "updated_at">;
type Plan = ReturnType<typeof duplicatePaymentPlan>;
import {
  deleteProjectCascade,
  deleteRow,
  hasServerSession,
  persistRows,
  replaceRowsForProject,
  updateRow,
} from "@/lib/workspace-write";

async function persist(table: string, rows: Array<Record<string, unknown>>) {
  if (!(await hasServerSession())) return;
  await persistRows(table, rows);
}

async function patch(table: string, id: string, values: Record<string, unknown>) {
  if (!(await hasServerSession())) return;
  await updateRow(table, id, values);
}

async function remove(table: string, id: string) {
  if (!(await hasServerSession())) return;
  await deleteRow(table, id);
}

export async function saveNewUnits(rows: NewUnit[]): Promise<Unit[]> {
  const created = createUnits(rows);
  await persist("units", created as unknown as Array<Record<string, unknown>>);
  return created;
}

export async function saveUnitPatch(id: string, values: Partial<Unit>): Promise<void> {
  updateUnit(id, values);
  await patch("units", id, values as Record<string, unknown>);
}

/**
 * Change many units at once, in the database first.
 *
 * Each row is written on its own so the audit and the permission checks on the
 * write route see a real row and a real change. The local rows follow only after
 * every write returned; a failure part way leaves the screen showing what the
 * database has, which is what the next read would show anyway.
 */
export async function saveBulkUnitEdit(
  unitIds: string[],
  options: BulkUnitEdit,
): Promise<number> {
  const plan = planBulkUnitEdit(unitIds, options);
  if (!plan.length) return 0;
  if (await hasServerSession()) {
    for (const step of plan) {
      await patch("units", step.id, step.fields as Record<string, unknown>);
    }
  }
  const count = applyBulkUnitEdit(plan);
  await refreshWorkspace(0);
  return count;
}

/**
 * Set or clear a hold on a unit, by hand.
 *
 * The hold is the operator's decision, so it is written here and nowhere else:
 * creating an offer never touches a unit row. Clearing writes nulls over the same
 * three columns, so an unheld unit reads exactly as it did before.
 */
export async function saveUnitHold(
  id: string,
  hold: { heldFor: string; offerNumber: string; until: string; reservedBy: string | null } | null,
): Promise<void> {
  const fields: Record<string, unknown> = hold
    ? {
        reservation_note: formatHoldNote(hold),
        reserved_until: hold.until || null,
        reserved_by: hold.reservedBy,
      }
    : { reservation_note: null, reserved_until: null, reserved_by: null };
  // The server decides first. A refused hold (an agent-role caller) must leave the
  // screen exactly as it was, so the local row is only touched after the write.
  await patch("units", id, fields);
  updateUnit(id, fields as never);
  await refreshWorkspace(0);
}

/**
 * Delete a unit now, and hand back what an undo needs.
 *
 * The row leaves the database and the screen in this call. The copy kept for the
 * undo window is the caller's to hold, and its floor-plan file is left in place
 * until `prune` runs at the window's end.
 */
export async function saveUnitDelete(
  id: string,
): Promise<{ row: Unit | undefined; prune: () => void }> {
  const handle = deleteUnit(id, { deferPrune: true });
  await remove("units", id);
  return handle;
}

/** Put a deleted unit back with its own id, if the window is still open. */
export async function saveUnitRestore(unit: Unit): Promise<void> {
  const clash = listUnits().some(
    (candidate) =>
      candidate.project_id === unit.project_id &&
      candidate.code.toLowerCase() === unit.code.toLowerCase(),
  );
  if (clash) {
    throw new Error(`Unit ${unit.code} is back in this project under a new row; nothing was undone.`);
  }
  await persist("units", [unit as unknown as Record<string, unknown>]);
  restoreUnit(unit);
  await refreshWorkspace(0);
}

export async function saveProjectPatch(id: string, values: Record<string, unknown>): Promise<void> {
  updateProject(id, values as never);
  await patch("projects", id, values);
  // While the store serves the database's rows, the local update above is not
  // what the screen reads. Re-read them once the write returns, so a panel cannot
  // contradict the toast that just said the upload worked.
  await refreshWorkspace(0);
}

export async function saveProjectDelete(id: string): Promise<{
  projectId: string;
  projectName: string;
  objectsRemoved: number;
  orphansRemoved: number;
  storageError: string | null;
}> {
  // Server first: the project's rows and its files are removed there, and only
  // once that has happened is it forgotten here. A failure keeps the project on
  // screen instead of pretending it went.
  const result = await deleteProjectCascade(id);
  deleteProject(id);
  // Same reason as a create: the page must not keep showing what the server has
  // already removed, and must not keep a project the store no longer has.
  await refreshWorkspace(0);
  return result;
}

export async function savePlanPatch(id: string, values: Record<string, unknown>): Promise<void> {
  updatePaymentPlan(id, values as never);
  await patch("payment_plans", id, values);
}

export async function savePlanDelete(id: string): Promise<void> {
  deletePaymentPlan(id);
  await remove("payment_plans", id);
}

export async function savePlanDuplicate(id: string): Promise<Plan> {
  const copy = duplicatePaymentPlan(id);
  await persist("payment_plans", [copy as unknown as Record<string, unknown>]);
  return copy;
}

export async function saveNewBuilding(projectId: string, code: string) {
  const created = createBuilding(projectId, code);
  await persist("buildings", [created as unknown as Record<string, unknown>]);
  return created;
}

export async function saveBuildingPatch(id: string, values: Record<string, unknown>): Promise<void> {
  updateBuilding(id, values as never);
  await patch("buildings", id, values);
}

/**
 * Write a building's pin on the numbered plan to the database.
 *
 * The store is not touched here: the click already put the pin under the cursor,
 * and several clicks in a row each own their own write. Re-applying an older
 * position from this side is how a fast operator would watch a pin jump back.
 */
export async function saveBuildingPin(id: string, x: number, y: number): Promise<void> {
  await patch("buildings", id, { master_plan_x: x, master_plan_y: y });
}

export async function saveBuildingDelete(id: string): Promise<void> {
  deleteBuilding(id);
  await remove("buildings", id);
}

export async function saveNewBuildingType(values: Parameters<typeof createBuildingType>[0]) {
  const created = createBuildingType(values);
  await persist("building_types", [created as unknown as Record<string, unknown>]);
  return created;
}

export async function saveBuildingTypePatch(
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  updateBuildingType(id, values as never);
  await patch("building_types", id, values);
}

export async function saveBuildingTypeDelete(id: string): Promise<void> {
  deleteBuildingType(id);
  await remove("building_types", id);
}

/**
 * Remove a brochure page from the database, not only from the screen.
 *
 * The page numbers are unique per project, so the removed row cannot simply be
 * deleted and the rest renumbered one write at a time: the old number is still
 * taken while the new one is written. A brochure upload already clears the
 * project's set and writes the whole renumbered set in one request, and that is
 * the same path here. With nothing left to renumber, the row goes on its own.
 *
 * The list is read once, before any await. While the app serves the database's
 * rows, a local edit is not what the next read returns: the store keeps
 * answering from the server payload until a refresh replaces it. Reading the
 * pages again after the local delete brought the removed page back, so the
 * replace wrote it straight in again, and the row survived with the same id and
 * created_at while its image had already been pruned.
 */
export async function saveBrochurePageDelete(id: string): Promise<{
  page: BrochurePage;
  /** The project's pages as they were before the delete, for the undo. */
  pages: BrochurePage[];
  prune: () => void;
}> {
  const pages = listBrochurePages();
  const page = pages.find((candidate) => candidate.id === id);
  if (!page) throw new Error("That brochure page is no longer in this project.");
  const remaining = pages
    .filter((candidate) => candidate.project_id === page.project_id && candidate.id !== id)
    .map((candidate, index) => ({ ...candidate, page_number: index + 1 }));
  if (!(await hasServerSession())) {
    const handle = deleteBrochurePage(id, { deferPrune: true });
    return { page, pages, prune: handle.prune };
  }
  if (!remaining.length) {
    await deleteRow("brochure_pages", id);
  } else {
    await replaceRowsForProject(
      "brochure_pages",
      page.project_id,
      remaining as unknown as Array<Record<string, unknown>>,
    );
  }
  // Only once the database accepted it. The image is left alone here: it is pruned
  // when the undo window closes, so an undo brings the page back with its picture.
  const handle = deleteBrochurePage(id, { deferPrune: true });
  // The cards are drawn from the database's rows, so they keep showing the old
  // set until they are read again.
  await refreshWorkspace(0);
  return { page, pages, prune: handle.prune };
}

/** Put a project's brochure pages back exactly as they were, images included. */
export async function saveBrochurePageRestore(
  projectId: string,
  pages: BrochurePage[],
): Promise<void> {
  if (await hasServerSession()) {
    await replaceRowsForProject(
      "brochure_pages",
      projectId,
      pages as unknown as Array<Record<string, unknown>>,
    );
  }
  restoreBrochurePages(projectId, pages);
  await refreshWorkspace(0);
}

/** Remove a project document from the database, not only from the screen. */
export async function saveProjectDocumentDelete(id: string): Promise<void> {
  deleteProjectDocument(id);
  await remove("project_documents", id);
  await refreshWorkspace(0);
}

/**
 * Store a project document as a row, not only as a file in the bucket.
 *
 * The vault uploaded the file and kept the row in the browser, so the document
 * list was empty after a reload and every upload was an orphan in storage.
 */
export async function saveNewProjectDocument(
  input: Omit<ProjectDocument, "id" | "created_at">,
): Promise<ProjectDocument> {
  const doc = createProjectDocument(input);
  await persist("project_documents", [doc as unknown as Record<string, unknown>]);
  await refreshWorkspace(0);
  return doc;
}

/**
 * Write a copied project: the project row, then its buildings, then their units.
 *
 * Three writes rather than one, because the buildings and the units need the ids
 * the database gives the rows above them. Each write goes through the same store
 * call and the same server write as a hand-made project, so a copy is an ordinary
 * project in every way.
 */
export async function saveProjectCopy(
  copy: ProjectCopy,
): Promise<{ project: { id: string; name: string }; buildings: number; units: number }> {
  const project = createProject(copy.project);
  await persist("projects", [project as unknown as Record<string, unknown>]);
  if (Object.keys(copy.dossier).length > 0) {
    updateProject(project.id, { proposal_dossier: copy.dossier as never });
    await patch("projects", project.id, { proposal_dossier: copy.dossier });
  }
  let units = 0;
  for (const building of copy.buildings) {
    const created = createBuilding(project.id, building.code);
    await persist("buildings", [created as unknown as Record<string, unknown>]);
    const rows = building.units.map((unit) => ({
      ...unit,
      project_id: project.id,
      building_id: created.id,
      status: "available" as const,
    }));
    if (!rows.length) continue;
    const createdUnits = createUnits(rows as never);
    await persist("units", createdUnits as unknown as Array<Record<string, unknown>>);
    units += createdUnits.length;
  }
  await refreshWorkspace(0);
  return { project: { id: project.id, name: project.name }, buildings: copy.buildings.length, units };
}

export async function saveNewProject(values: Parameters<typeof createProject>[0]) {
  const created = createProject(values);
  await persist("projects", [created as unknown as Record<string, unknown>]);
  return created;
}
