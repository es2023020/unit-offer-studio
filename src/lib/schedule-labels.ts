/**
 * How a payment row is named and how the plan's size is stated.
 *
 * Two things shipped that were wrong about the document itself: rows printed
 * "Quarterly instalment 1-16 1/48" - a range left over from a split that no longer
 * exists, with the row's own numbering appended to it - and the header said
 * "50 instalments" for a plan with 48 instalments plus a down payment and a
 * handover row, which is 50 payments but not 50 instalments.
 */

const TRAILING_RANGE = /\s*[([]?\s*\d+\s*[-–]\s*\d+\s*[)\]]?\s*$/;
const TRAILING_INDEX = /\s*\(?\s*\d+\s*\/\s*\d+\s*\)?\s*$/;

/** The row's own wording, without a stale range or a stale index. */
export function cleanRowLabel(label: string): string {
  let text = (label ?? "").trim();
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text.replace(TRAILING_RANGE, "").replace(TRAILING_INDEX, "").trim();
    if (next === text) break;
    text = next;
  }
  return text || "Payment";
}

/**
 * One line's label. A row that expands into several instalments is numbered
 * within that row, and the row's own text is not repeated with a range on it.
 */
export function installmentLabel(rowLabel: string, index: number, count: number): string {
  const base = cleanRowLabel(rowLabel);
  if (!Number.isFinite(count) || count <= 1) return base;
  return `${base} ${index + 1}/${count}`;
}

/**
 * The plan's size, stated honestly: how many payments in total, and how many of
 * them are instalments after the down payment and before handover.
 */
export function scheduleSummary(rows: Array<{ deliveryMilestone?: boolean }>): string {
  const total = rows.length;
  if (!total) return "No payments scheduled";
  const handover = rows.filter((row) => row.deliveryMilestone).length;
  const instalments = total - handover;
  const parts = [`${total} scheduled ${total === 1 ? "payment" : "payments"}`];
  parts.push(`${instalments} ${instalments === 1 ? "instalment" : "instalments"}`);
  if (handover) parts.push(`${handover} handover ${handover === 1 ? "payment" : "payments"}`);
  return parts.join("  ·  ");
}
