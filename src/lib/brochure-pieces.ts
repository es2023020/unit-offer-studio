/**
 * Uploading what the parse produced, and nothing larger.
 *
 * The brochure itself never has to fit: the pieces do. Each image the parse found
 * is uploaded on its own, with the page it came from, so the field it fills can
 * name that page. A piece that is somehow over the ceiling is refused by name
 * rather than dropped silently.
 *
 * The original file is kept only when it already fits under the ceiling. When it
 * does not, a compressed copy is stored instead and the caller is told, so the
 * screen can say the stored copy is compressed and nobody mistakes it for the
 * original.
 */
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import type { BrochureParse } from "@/lib/brochure-parse";

export type UploadedPiece = {
  pageIndex: number;
  index: number;
  width: number;
  height: number;
  /** Storage path the piece was written to. */
  path: string;
};

export type PieceUploader = (piece: {
  pageIndex: number;
  index: number;
  dataUrl: string;
}) => Promise<string>;

export async function uploadBrochurePieces(
  parse: BrochureParse,
  upload: PieceUploader,
): Promise<UploadedPiece[]> {
  const uploaded: UploadedPiece[] = [];
  for (const image of parse.images) {
    // A data URL is base64, so the bytes are about three quarters of its length.
    const approximateBytes = Math.floor((image.dataUrl.length * 3) / 4);
    if (approximateBytes > MAX_UPLOAD_BYTES) {
      throw new Error(`The image on page ${image.pageIndex} is too large to upload on its own.`);
    }
    const path = await upload({
      pageIndex: image.pageIndex,
      index: image.index,
      dataUrl: image.dataUrl,
    });
    uploaded.push({
      pageIndex: image.pageIndex,
      index: image.index,
      width: image.width,
      height: image.height,
      path,
    });
  }
  return uploaded;
}

export type OriginalPlan =
  { store: "original"; note: null } | { store: "compressed"; note: string };

/**
 * Whether the uploaded brochure is stored as it arrived or as a compressed copy.
 * His rule: the archive is the original when it fits, and when it does not the
 * screen has to say so.
 */
export function planOriginalStore(fileBytes: number): OriginalPlan {
  if (fileBytes <= MAX_UPLOAD_BYTES) return { store: "original", note: null };
  return {
    store: "compressed",
    note: "The brochure was larger than 50 MB, so the stored copy is compressed. The pages and images were extracted from the original before it was compressed.",
  };
}
