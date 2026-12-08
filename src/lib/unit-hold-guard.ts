/**
 * Who may hold a unit.
 *
 * A hold takes a unit off the market for a named client, so it is an
 * administrator's decision and nobody else's. The screen hides the control from
 * everyone else, but that is only a courtesy: this check is the one that decides,
 * and it runs on the server for every caller, including one that never loaded the
 * screen at all.
 */
export const HOLD_COLUMNS = ["reservation_note", "reserved_until", "reserved_by"] as const;

export type HoldRefusal = { status: number; error: string; message: string };

export const HOLD_ADMIN_ONLY_MESSAGE = "Only an administrator can hold or release a unit.";

/** Returns the refusal when this write touches a hold column and the caller is
 * not an administrator. Returns null when the write may go ahead. */
export function holdWriteRefusal(
  role: string,
  fields: Record<string, unknown> | null | undefined,
): HoldRefusal | null {
  if (!fields) return null;
  const touchesHold = HOLD_COLUMNS.some((column) => column in fields);
  if (!touchesHold) return null;
  if (role === "admin") return null;
  return { status: 403, error: "hold_admin_only", message: HOLD_ADMIN_ONLY_MESSAGE };
}
