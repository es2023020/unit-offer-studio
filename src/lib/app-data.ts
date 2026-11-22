import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Project = Database["public"]["Tables"]["projects"]["Row"];
export type Unit = Database["public"]["Tables"]["units"]["Row"];
export type Building = Database["public"]["Tables"]["buildings"]["Row"];
export type BuildingType = Database["public"]["Tables"]["building_types"]["Row"];
export type PlanRecord = Database["public"]["Tables"]["payment_plans"]["Row"];
export type OfferRecord = Database["public"]["Tables"]["offers"]["Row"];
export type BrochurePage = Database["public"]["Tables"]["brochure_pages"]["Row"];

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
    : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

export async function uploadProjectAsset(projectId: string, category: string, file: File): Promise<string> {
  const extension = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const path = `${projectId}/${category}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from("unit-offer-assets").upload(path, file, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function signedAssetUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await supabase.storage.from("unit-offer-assets").createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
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