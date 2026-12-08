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
export function scheduleSummary(
  rows: Array<{ deliveryMilestone?: boolean; label?: string }>,
): string {
  const total = rows.length;
  if (!total) return "No payments scheduled";
  const handover = rows.filter((row) => row.deliveryMilestone).length;
  const downPayment = rows.filter(
    (row) => !row.deliveryMilestone && /down\s*payment/i.test(row.label ?? ""),
  ).length;
  const instalments = total - handover - downPayment;
  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  const parts = [plural(total, "scheduled payment", "scheduled payments")];
  if (downPayment) parts.push(plural(downPayment, "down payment", "down payments"));
  if (instalments) parts.push(plural(instalments, "instalment", "instalments"));
  if (handover) parts.push(plural(handover, "handover payment", "handover payments"));
  return parts.join("  ·  ");
}

/**
 * Which payment is the one due at handover, in plain words.
 *
 * The handover date is on the page already; this says which line of the schedule it
 * is, so nobody has to count. When it is the last payment the sentence says that
 * instead of naming a number that stops being true the moment the term changes.
 */
export function handoverWords(rows: Array<{ deliveryMilestone?: boolean }>): string {
  const total = rows.length;
  const index = rows.findIndex((row) => row.deliveryMilestone);
  if (total === 0 || index < 0) return "";
  if (index === total - 1) return "The last payment is the one due at handover.";
  return `Payment ${index + 1} of ${total} is the one due at handover.`;
}

/**
 * The same count, short enough for a two-column cell. "50 scheduled payments ·
 * 1 down payment · 48 instalments · 1 handover payment" wraps to four lines and
 * runs past the box on the summary page, so the cell uses this.
 */
export function scheduleCounts(rows: Array<{ deliveryMilestone?: boolean; label?: string }>): string {
  const total = rows.length;
  if (!total) return "None";
  const handover = rows.filter((row) => row.deliveryMilestone).length;
  const downPayment = rows.filter(
    (row) => !row.deliveryMilestone && /down\s*payment/i.test(row.label ?? ""),
  ).length;
  const instalments = total - handover - downPayment;
  const parts = [`${total} payments`];
  if (downPayment) parts.push(`${downPayment} down`);
  if (instalments) parts.push(`${instalments} instalments`);
  if (handover) parts.push(`${handover} handover`);
  return parts.join(" · ");
}

/**
 * The label as printed, derived at render time.
 *
 * An offer saved before the label fix still holds "Quarterly instalment 1-16
 * 39/48": the "1-16" is a range left over from a split that no longer exists, and
 * the "39/48" is the row's real position in its series. So the stale range goes and
 * the position stays, whatever the stored row says.
 */
export function renderRowLabel(label: string): string {
  const text = (label ?? "").trim();
  const indexMatch = text.match(TRAILING_INDEX);
  const index = indexMatch ? indexMatch[0].trim() : "";
  const base = (indexMatch ? text.slice(0, text.length - indexMatch[0].length) : text)
    .replace(TRAILING_RANGE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return index || "Payment";
  return index ? `${base} ${index}` : base;
}

/**
 * The instalment figure in the head of a payment plan.
 *
 * The head used to multiply the count by the first instalment's amount: "48 ×
 * 335,952.00" on a schedule whose last instalment is smaller, because the last one
 * absorbs the rounding. The head then claimed 48 EGP more than the rows printed
 * under it. The figure is read from the amounts actually charged, and the
 * multiplier appears only when every instalment carries it.
 */
export function instalmentHeadline(
  amounts: number[],
  format: (amount: number) => string,
): string {
  if (!amounts.length) return "—";
  const first = amounts[0]!;
  const uniform = amounts.every((amount) => amount === first);
  return uniform ? `${amounts.length} × ${format(first)}` : `${amounts.length} instalments`;
}
