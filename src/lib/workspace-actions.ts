/**
 * The store still owns the in-memory and local copy of every row; these wrappers
 * add the database write when a real session exists, and throw when that write
 * fails so the screen can say the change was not saved.
 */
import {
  createUnits,
  deletePaymentPlan,
  deleteProject,
  deleteUnit,
  duplicatePaymentPlan,
  updatePaymentPlan,
  updateProject,
  updateUnit,
} from "@/lib/workspace-store";
import type { Unit } from "@/lib/workspace-store";

type NewUnit = Omit<Unit, "id" | "created_at" | "updated_at">;
type Plan = ReturnType<typeof duplicatePaymentPlan>;
import { deleteRow, hasServerSession, persistRows, updateRow } from "@/lib/workspace-write";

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

export async function saveUnitDelete(id: string): Promise<void> {
  deleteUnit(id);
  await remove("units", id);
}

export async function saveProjectPatch(id: string, values: Record<string, unknown>): Promise<void> {
  updateProject(id, values as never);
  await patch("projects", id, values);
}

export async function saveProjectDelete(id: string): Promise<void> {
  deleteProject(id);
  await remove("projects", id);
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
