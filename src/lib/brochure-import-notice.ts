/**
 * What the screen says after a brochure import.
 *
 * This sentence is the check he actually performs: which pages landed, what was
 * filled, and which page each value came from. So it is built in one place, from
 * the facts, and it never claims a page it does not have.
 */
export type NoticeItem = { label: string; pageIndex: number };

export type ImportNoticeInput = {
  pageCount: number;
  /** Set when the stored copy is compressed rather than the original. */
  compressedNote?: string | null;
  filled?: NoticeItem[];
  lifted?: NoticeItem[];
  /** False when the provenance column was missing, so pages could not be recorded. */
  provenanceStored?: boolean;
  /** True when there was no session, so the pages are in this browser only. */
  browserOnly?: boolean;
  /** True when no page of the file carried any text, which is a scanned brochure. */
  noTextLayer?: boolean;
};

function list(items: NoticeItem[]): string {
  return items.map((item) => `${item.label} (page ${item.pageIndex})`).join(", ");
}

export function brochureImportNotice(input: ImportNoticeInput): string {
  const pages =
    input.pageCount === 1
      ? "1 brochure page is ready to tag."
      : `${input.pageCount} brochure pages are ready to tag.`;
  const parts = [pages];
  if (input.compressedNote) parts.push(input.compressedNote);
  if (input.browserOnly) {
    // Nothing was written to the database: the pages exist in this browser only.
    // Saying "ready to tag" without this reads as a save that will survive.
    parts.push("They are in this browser only, not in the database.");
  }
  const filled = input.filled ?? [];
  const lifted = input.lifted ?? [];
  if (filled.length) parts.push(`Filled from the brochure: ${list(filled)}.`);
  if (lifted.length) parts.push(`Lifted from the brochure: ${list(lifted)}.`);
  if (input.noTextLayer) {
    // A scanned brochure is all pictures: the pages are still saved and print, but
    // nothing can be read out of it, and saying so is better than an empty result
    // that looks like the import failed.
    parts.push(
      "The file has no text layer, so no wording could be read from it. Its pages were still saved.",
    );
  }
  if (filled.length && input.provenanceStored === false) {
    parts.push("The page for each value could not be recorded until the database is updated.");
  }
  return parts.join(" ");
}

/**
 * What the AI panel says about the brochure pages it tried to add.
 *
 * The panel used to announce that the pages were added whenever it entered the
 * upload branch, so a failed write still produced "Its brochure pages were added"
 * under the red banner that said the upload failed. This takes what the upload
 * actually reported and can only ever say that.
 */
export type BrochurePagesClaim = {
  added: boolean;
  failed: boolean;
  /** True when the pages were saved in the browser only, with no session. */
  browserOnly?: boolean;
};

export function brochurePagesClaim(outcome: BrochurePagesClaim): string {
  if (outcome.added) {
    return outcome.browserOnly
      ? "Its brochure pages were added in this browser only, not in the database."
      : "Its brochure pages were added.";
  }
  if (outcome.failed) {
    return "Its brochure pages were not added, so this development still has no pages to print.";
  }
  return "";
}

/**
 * What the screen says while a brochure is being prepared.
 *
 * Rendering a 14-page PDF takes tens of seconds, and the line used to sit on
 * "Preparing brochure pages…" the whole time, so a long file looked like a no-op
 * until it finished. The count comes from the page loop itself, never from a
 * timer or an estimate.
 */
export function brochureProgressNotice(
  done: number,
  total: number,
  stage: "prepare" | "save" = "prepare",
): string {
  const verb = stage === "save" ? "Saving" : "Preparing";
  if (!Number.isFinite(total) || total <= 0) return `${verb} brochure pages…`;
  const reached = Math.max(0, Math.min(Math.round(done), total));
  return `${verb} brochure pages… ${reached} of ${total}`;
}
