import {
  resolveAssetUrlAsync,
  storeProjectAsset,
  type BrochurePage,
  type Building,
  type BuildingType,
  type OfferRecord,
  type OfferStatus,
  type PlanRecord,
  type Project,
  type ProjectDocument,
  type ProjectDocumentCategory,
  type Unit,
} from "@/lib/workspace-store";

export type {
  BrochurePage,
  Building,
  BuildingType,
  OfferRecord,
  OfferStatus,
  PlanRecord,
  Project,
  ProjectDocument,
  ProjectDocumentCategory,
  Unit,
};

export function formatCurrency(value: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value);
  } catch {
    return `${value.toLocaleString()} ${currency}`;
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(date);
}

export async function uploadProjectAsset(
  projectId: string,
  category: string,
  file: File,
): Promise<string> {
  return storeProjectAsset(projectId, category, file);
}

export async function signedAssetUrl(path: string | null | undefined): Promise<string | null> {
  return resolveAssetUrlAsync(path);
}

export function todayIsoDate(): string {
  const date = new Date();
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

export function addDaysIso(dateString: string, days: number): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
