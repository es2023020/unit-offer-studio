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
