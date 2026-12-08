/**
 * What the project keeps as the brochure's original.
 *
 * The whole PDF used to be uploaded before anything else, so a brochure over the
 * 50 MB ceiling failed at storage and took the page extraction down with it, even
 * though every page image was well under the limit. Now the pages are rendered
 * first and the archive is decided afterwards: the file itself when it fits, a
 * compressed copy built from the rendered pages when it does not, and the caller
 * is told which, so the screen can say the stored copy is compressed.
 */
import { planOriginalStore } from "@/lib/brochure-pieces";

export type StoredOriginal = {
  /** Storage path of whatever was stored, or null when nothing could be. */
  path: string | null;
  compressed: boolean;
  /** What the screen should say about the stored copy, or null when it is the original. */
  note: string | null;
};

export type StoreOriginalDeps = {
  upload: (file: Blob, fileName: string) => Promise<string>;
  /** Builds a smaller PDF from the rendered page images. */
  compress: (pages: Blob[]) => Promise<Blob>;
};

export async function storeBrochureOriginal(
  file: File,
  renderedPages: Blob[],
  deps: StoreOriginalDeps,
): Promise<StoredOriginal> {
  const plan = planOriginalStore(file.size);
  if (plan.store === "original") {
    const path = await deps.upload(file, file.name || "brochure.pdf");
    return { path, compressed: false, note: null };
  }

  const compressed = await deps.compress(renderedPages);
  const name = `${(file.name || "brochure").replace(/\.pdf$/i, "")}-compressed.pdf`;
  const path = await deps.upload(compressed, name);
  return { path, compressed: true, note: plan.note };
}
