/**
 * The audit trail, written on the server.
 *
 * Why it lives here: the browser used to insert audit rows itself, and the
 * tenancy migration revoked INSERT on audit_logs from the authenticated role, so
 * every audit write answered 42501 and was dropped without a sound. An audit
 * trail that the person being audited can write, and that fails silently, is not
 * a trail. Every audited operation now goes through a server route and the row is
 * written here with the caller as its actor.
 *
 * Two rules this file exists to keep:
 *
 * 1. An audit write never fails the operation. The action has already happened by
 *    the time this runs; the caller gets the sentence "saved, but its audit entry
 *    was not" and the operation still stands.
 * 2. The summary has to be enough to tell two similar actions apart. "Imported a
 *    sheet" is not; the file name, the unit count and the project count are.
 */

export type AuditConfig = { url: string; serviceKey: string };

export type AuditActor = { id: string; email: string };

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
};

export const AUDIT_MISSING =
  "That action was saved, but its audit entry was not.";

/**
 * Write one audit row with the service key.
 *
 * Returns a sentence to show the person when the row could not be written, and
 * null when it was. It never throws: a failure here must not become a failed
 * action.
 */
export async function recordAudit(
  cfg: AuditConfig,
  companyId: string,
  actor: AuditActor,
  entry: AuditEntry,
): Promise<string | null> {
  if (!cfg.serviceKey) {
    // Without the service key there is no way to write the row: the table refuses
    // the signed-in role by design. Say so instead of pretending.
    console.error("[audit] no service key configured");
    return AUDIT_MISSING;
  }
  try {
    const res = await fetch(`${cfg.url}/rest/v1/audit_logs`, {
      method: "POST",
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify([
        {
          company_id: companyId,
          actor_id: actor.id,
          actor_email: actor.email,
          action: entry.action,
          entity_type: entry.entityType,
          entity_id: entry.entityId,
          summary: entry.summary,
        },
      ]),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null)) as { message?: string } | null;
      console.error("[audit]", detail?.message ?? res.status);
      return AUDIT_MISSING;
    }
    return null;
  } catch {
    console.error("[audit] unreachable");
    return AUDIT_MISSING;
  }
}

/**
 * Attach the audit outcome to a response for an action that already succeeded.
 *
 * A body that cannot be parsed is left alone: the action succeeded, and the audit
 * sentence is the only thing being added.
 */
export async function withAudit(
  response: Response,
  audit: () => Promise<string | null>,
): Promise<Response> {
  if (!response.ok) return response;
  const error = await audit();
  if (!error) return response;
  const body = (await response.clone().json().catch(() => null)) as unknown;
  const payload =
    body && typeof body === "object" && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>), auditError: error }
      : { rows: body, auditError: error };
  return new Response(JSON.stringify(payload), {
    status: response.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
