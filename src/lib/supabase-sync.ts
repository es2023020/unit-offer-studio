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

export async function fetchWorkspaceFromSupabase(): Promise<Partial<WorkspaceData> | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const [
    projectsRes,
    buildingsRes,
    typesRes,
    unitsRes,
    brochureRes,
    docsRes,
    plansRes,
    offersRes,
    rolesRes,
    invitesRes,
    auditRes,
  ] = await Promise.all([
    client.from("projects").select("*").order("created_at", { ascending: false }),
    client.from("buildings").select("*"),
    client.from("building_types").select("*"),
    client.from("units").select("*").order("code", { ascending: true }),
    client.from("brochure_pages").select("*").order("page_number", { ascending: true }),
    client.from("project_documents").select("*").order("created_at", { ascending: false }),
    client.from("payment_plans").select("*").order("created_at", { ascending: false }),
    client.from("offers").select("*").order("created_at", { ascending: false }),
    // Roles live in memberships now. user_roles was revoked from authenticated
    // in the tenancy migration, and a query to it here failed every hydration
    // with 42501 "permission denied", which took the whole batch down with it.
    client.from("memberships").select("user_id, email, name, role, created_at"),
    client.from("project_invites").select("*").order("created_at", { ascending: false }),
    client.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200),
  ]);

  // Name the table that refused. Hydration is all-or-nothing on purpose: a table
  // that cannot be read must not arrive as "no rows", which is how an empty list
  // gets mistaken for an empty database.
  const failures: Array<[string, { message?: string; code?: string } | null]> = [
    ["projects", projectsRes.error],
    ["buildings", buildingsRes.error],
    ["building_types", typesRes.error],
    ["units", unitsRes.error],
    ["brochure_pages", brochureRes.error],
    ["project_documents", docsRes.error],
    ["payment_plans", plansRes.error],
    ["offers", offersRes.error],
    ["memberships", rolesRes.error],
    ["project_invites", invitesRes.error],
    ["audit_logs", auditRes.error],
  ];
  const failed = failures.find(([, error]) => Boolean(error));
  if (failed) {
    const [table, error] = failed;
    throw new Error(
      `Supabase hydration failed on ${table}: ${error?.message ?? "unknown error"}${
        error?.code ? ` (${error.code})` : ""
      }`,
    );
  }

  const users: WorkspaceUser[] = (rolesRes.data ?? []).map((row) => ({
    id: String(row["user_id"]),
    email: String(row["email"] ?? ""),
    name: String(row["name"] ?? ""),
    role: row["role"] === "admin" ? "admin" : "agent",
    created_at: String(row["created_at"] ?? new Date().toISOString()),
  }));

  return {
    ...(users.length ? { users } : {}),
    invites: (invitesRes.data ?? []) as ProjectInvite[],
    projects: (projectsRes.data ?? []) as Project[],
    buildings: (buildingsRes.data ?? []) as Building[],
    buildingTypes: (typesRes.data ?? []) as BuildingType[],
    units: (unitsRes.data ?? []) as Unit[],
    brochurePages: (brochureRes.data ?? []) as BrochurePage[],
    projectDocuments: (docsRes.data ?? []) as ProjectDocument[],
    paymentPlans: (plansRes.data ?? []) as PlanRecord[],
    offers: (offersRes.data ?? []) as OfferRecord[],
    auditLogs: (auditRes.data ?? []) as AuditLogEntry[],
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
