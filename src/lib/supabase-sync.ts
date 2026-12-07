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
  };
}

export function syncProjectToSupabase(project: Project): void {
  runSupabaseSync((client) => client.from("projects").upsert(project, { onConflict: "id" }));
}

export function deleteProjectFromSupabase(projectId: string): void {
  runSupabaseSync((client) => client.from("projects").delete().eq("id", projectId));
}

export function syncBuildingToSupabase(building: Building): void {
  runSupabaseSync((client) => client.from("buildings").upsert(building, { onConflict: "id" }));
}

export function deleteBuildingFromSupabase(buildingId: string): void {
  runSupabaseSync((client) => client.from("buildings").delete().eq("id", buildingId));
}

export function syncBuildingTypeToSupabase(type: BuildingType): void {
  runSupabaseSync((client) => client.from("building_types").upsert(type, { onConflict: "id" }));
}

export function deleteBuildingTypeFromSupabase(typeId: string): void {
  runSupabaseSync((client) => client.from("building_types").delete().eq("id", typeId));
}

export function syncUnitsToSupabase(units: Unit[]): void {
  if (!units.length) return;
  runSupabaseSync((client) => client.from("units").upsert(units, { onConflict: "id" }));
}

export function deleteUnitFromSupabase(unitId: string): void {
  runSupabaseSync((client) => client.from("units").delete().eq("id", unitId));
}

export function syncReplaceBrochurePagesToSupabase(projectId: string, pages: BrochurePage[]): void {
  runSupabaseSync(async (client) => {
    await client.from("brochure_pages").delete().eq("project_id", projectId);
    if (pages.length) {
      await client.from("brochure_pages").insert(pages);
    }
  });
}

export function syncBrochurePagesToSupabase(pages: BrochurePage[]): void {
  if (!pages.length) return;
  runSupabaseSync((client) => client.from("brochure_pages").upsert(pages, { onConflict: "id" }));
}

export function deleteBrochurePageFromSupabase(pageId: string): void {
  runSupabaseSync((client) => client.from("brochure_pages").delete().eq("id", pageId));
}

export function syncProjectDocumentToSupabase(doc: ProjectDocument): void {
  runSupabaseSync((client) => client.from("project_documents").upsert(doc, { onConflict: "id" }));
}

export function deleteProjectDocumentFromSupabase(docId: string): void {
  runSupabaseSync((client) => client.from("project_documents").delete().eq("id", docId));
}

export function syncPaymentPlanToSupabase(plan: PlanRecord): void {
  runSupabaseSync((client) => client.from("payment_plans").upsert(plan, { onConflict: "id" }));
}

export function deletePaymentPlanFromSupabase(planId: string): void {
  runSupabaseSync((client) => client.from("payment_plans").delete().eq("id", planId));
}

export function syncOfferToSupabase(offer: OfferRecord): void {
  runSupabaseSync((client) => client.from("offers").upsert(offer, { onConflict: "id" }));
}

export function deleteOfferFromSupabase(offerId: string): void {
  runSupabaseSync((client) => client.from("offers").delete().eq("id", offerId));
}

export function syncInviteToSupabase(invite: ProjectInvite): void {
  runSupabaseSync((client) => client.from("project_invites").upsert(invite, { onConflict: "id" }));
}

export function deleteInviteFromSupabase(inviteId: string): void {
  runSupabaseSync((client) => client.from("project_invites").delete().eq("id", inviteId));
}

// The audit trail is written on the server, by the route that performs the
// action, with the caller as its actor. The browser must never insert an audit
// row: the table refuses the authenticated role (the tenancy migration revoked
// INSERT), so the only thing a client insert could do is fail silently.
