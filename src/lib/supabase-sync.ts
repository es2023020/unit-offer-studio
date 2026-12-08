import { getSupabaseClient, runSupabaseSync } from "@/lib/supabase";
import type {
  AuditLogEntry,
  BrochurePage,
  Building,
  BuildingType,
  OfferRecord,
  PlanRecord,
  Project,
  ProjectDocument,
  ProjectInvite,
  Unit,
  WorkspaceData,
  WorkspaceSettings,
  WorkspaceUser,
} from "@/lib/workspace-store";

/**
 * PostgREST answers a big table with a prefix: 1,000 rows and a 206, unless the
 * caller asks for a range. A single unpaged select therefore looks like success
 * while holding only the first page, which is how 4,822 units rendered as 1,000
 * and a project showed 45 units where the database had 338.
 *
 * Every read of a table that can grow goes through this. It treats the reported
 * total as the contract: if the rows collected do not reach it, the read fails
 * loudly instead of handing back a prefix.
 */
export const REST_PAGE_SIZE = 1000;
const MAX_PAGES = 200;

export type PageResponse = {
  data: unknown;
  error: { message?: string; code?: string } | null;
  count: number | null;
};

export async function fetchAllPages<T>(
  label: string,
  page: (from: number, to: number) => PromiseLike<PageResponse>,
  pageSize = REST_PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const { data, error, count } = await page(from, from + pageSize - 1);
    if (error) {
      throw new Error(
        `Supabase hydration failed on ${label}: ${error.message ?? "unknown error"}${
          error.code ? ` (${error.code})` : ""
        }`,
      );
    }
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (count !== null && rows.length >= count) return rows;
    if (batch.length < pageSize) {
      if (count !== null) {
        throw new Error(
          `Supabase hydration stopped short on ${label}: read ${rows.length} of ${count} rows. ` +
            "A partial read is never presented as the whole table.",
        );
      }
      return rows;
    }
    from += pageSize;
  }
  throw new Error(
    `Supabase hydration gave up on ${label} after ${MAX_PAGES} pages (${rows.length} rows).`,
  );
}

export async function fetchWorkspaceFromSupabase(): Promise<Partial<WorkspaceData> | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  // Ordered by id and paged: a stable order is what makes a page boundary safe.
  const [projects, buildings, buildingTypes, units, brochurePages, projectDocuments, plans, offers, memberships, invites, auditLogs] =
    await Promise.all([
      fetchAllPages<Project>("projects", (from, to) =>
        client
          .from("projects")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<Building>("buildings", (from, to) =>
        client
          .from("buildings")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<BuildingType>("building_types", (from, to) =>
        client
          .from("building_types")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<Unit>("units", (from, to) =>
        client
          .from("units")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<BrochurePage>("brochure_pages", (from, to) =>
        client
          .from("brochure_pages")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<ProjectDocument>("project_documents", (from, to) =>
        client
          .from("project_documents")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<PlanRecord>("payment_plans", (from, to) =>
        client
          .from("payment_plans")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<OfferRecord>("offers", (from, to) =>
        client
          .from("offers")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      // Roles live in memberships now. user_roles was revoked from authenticated
      // in the tenancy migration, and a query to it here failed every hydration
      // with 42501 "permission denied", which took the whole batch down with it.
      fetchAllPages<Record<string, unknown>>("memberships", (from, to) =>
        client
          .from("memberships")
          .select("user_id, email, name, role, created_at", { count: "exact" })
          .order("user_id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<ProjectInvite>("project_invites", (from, to) =>
        client
          .from("project_invites")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
      fetchAllPages<AuditLogEntry>("audit_logs", (from, to) =>
        client
          .from("audit_logs")
          .select("*", { count: "exact" })
          .order("id")
          .range(from, to) as unknown as PromiseLike<PageResponse>,
      ),
    ]);

  // The company's settings, from the caller's own membership row. They used to come
  // from the browser's copy, so two people in one company could work from two
  // different answers and neither would see the other's; row level security decides
  // whether the company row is readable at all.
  const companyId = String((memberships ?? [])[0]?.["company_id"] ?? "");
  let settings: Partial<WorkspaceSettings> | undefined;
  if (companyId) {
    const { data } = await client
      .from("companies")
      .select("settings")
      .eq("id", companyId)
      .limit(1)
      .maybeSingle();
    const stored = readSettingsObject((data as { settings?: unknown } | null)?.settings);
    if (stored) settings = stored;
  }

  const users: WorkspaceUser[] = (memberships ?? []).map((row) => ({
    id: String(row["user_id"]),
    email: String(row["email"] ?? ""),
    name: String(row["name"] ?? ""),
    role: row["role"] === "admin" ? "admin" : "agent",
    created_at: String(row["created_at"] ?? new Date().toISOString()),
  }));

  return {
    ...(users.length ? { users } : {}),
    invites,
    projects,
    buildings,
    buildingTypes,
    units,
    brochurePages,
    projectDocuments,
    paymentPlans: plans,
    offers,
    auditLogs,
    ...(settings ? { settings: settings as WorkspaceSettings } : {}),
  };
}

/**
 * A company's stored settings, or nothing when the column holds something that is
 * not an object. A settings blob that is an array or a string is not a setting, and
 * the browser's copy is a better answer than a broken one.
 */
export function readSettingsObject(value: unknown): Partial<WorkspaceSettings> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Partial<WorkspaceSettings>;
}

/**
 * The client does not write to the database.
 *
 * Every mutation goes through /api/*, which derives the company from the caller's
 * membership and reads back what it wrote. The direct upsert/delete helpers that
 * used to live here are gone: each one was a doomed round trip whose error read
 * like a fact about the user's permissions ("Not a member of this company",
 * "new row violates row-level security policy"), and the fallback then did the
 * work anyway. If a browser could not write, it could not report a write it never
 * made either.
 *
 * Reads stay: hydration is a legitimate client read, paged and all-or-nothing.
 */
