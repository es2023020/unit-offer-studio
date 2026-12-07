/**
 * What the offer document may say when a field is empty.
 *
 * The 23-page sequence shipped invented claims: a headline about waterfront
 * living on an inland compound, a named hotel brand the project had no
 * partnership with, a developer track record with made-up numbers, a placeholder
 * website beside a real email, and the signed-in account printed as the client's
 * advisor. Every one of those is now a field the admin fills. When a field is
 * empty the document says it is not provided, or leaves the line out - it never
 * invents a claim about someone else's project.
 */

export const NOT_PROVIDED = "Not provided";

/** A line that is only worth printing when it has content. */
export function lineOrNothing(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * The sales desk line: hotline and website, each printed only if it exists.
 * Both missing is a stated gap, not a made-up phone number.
 */
export function salesDeskLine(input: {
  hotline?: string | null | undefined;
  website?: string | null | undefined;
}): string {
  const parts: string[] = [];
  const hotline = lineOrNothing(input.hotline);
  const website = lineOrNothing(input.website);
  if (hotline) parts.push(`Hotline: ${hotline}`);
  if (website) parts.push(website);
  return parts.length ? parts.join("  ·  ") : NOT_PROVIDED;
}

/** Who the client should call. Empty is stated, never filled with the account. */
export function advisorLine(input: {
  name?: string | null | undefined;
  contact?: string | null | undefined;
}): string {
  const name = lineOrNothing(input.name);
  const contact = lineOrNothing(input.contact);
  if (!name && !contact) return `Advisor: ${NOT_PROVIDED}`;
  if (name && contact) return `Advisor: ${name} (${contact})`;
  return `Advisor: ${name || contact}`;
}

export type TrackRecordItem = { metric: string; label: string };

/**
 * Track-record cards, with any half-filled entry dropped.
 *
 * These numbers are the developer's claims about themselves; an invented one is
 * the most damaging thing the document could print.
 */
export function trackRecordItems(items: unknown, limit = 4): TrackRecordItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      const record = (item ?? {}) as Record<string, unknown>;
      return {
        metric: lineOrNothing(typeof record["metric"] === "string" ? record["metric"] : ""),
        label: lineOrNothing(typeof record["label"] === "string" ? record["label"] : ""),
      };
    })
    .filter((item) => item.metric && item.label)
    .slice(0, limit);
}
