/**
 * Which lifted asset goes where on the project.
 *
 * His rule again, now for images: anything he uploaded wins, and the brochure
 * fills a slot only when that slot is empty. So a project with a master plan keeps
 * it, whatever the brochure holds, and a project without one takes the page the
 * brochure printed it on. Every decision names the page, so the screen can say
 * where it came from and he can check it against the file.
 */
import type { AssetProposal } from "@/lib/brochure-fields";

export type ProjectAssetSlots = {
  master_plan_path?: string | null;
  unnumbered_master_plan_path?: string | null;
  logo_path?: string | null;
};

export type AssetUploadDecision = {
  kind: AssetProposal["kind"];
  pageIndex: number;
  index: number;
  /** The project field this will be written to. */
  slot: keyof ProjectAssetSlots;
  width: number;
  height: number;
};

const SLOT_FOR: Partial<Record<AssetProposal["kind"], keyof ProjectAssetSlots>> = {
  master_plan: "master_plan_path",
  logo: "logo_path",
};

/**
 * The assets worth uploading: one per slot, only where the slot is empty, and the
 * largest candidate on the page winning when a page offers several.
 */
export function planAssetUploads(
  assets: AssetProposal[],
  current: ProjectAssetSlots,
): AssetUploadDecision[] {
  const decisions: AssetUploadDecision[] = [];
  const taken = new Set<keyof ProjectAssetSlots>();

  for (const asset of assets) {
    const slot = SLOT_FOR[asset.kind];
    if (!slot) continue;
    if (taken.has(slot)) continue;
    const filled = current[slot];
    if (filled && filled.trim()) continue;
    if (!Number.isInteger(asset.pageIndex) || asset.pageIndex < 1) continue;
    decisions.push({
      kind: asset.kind,
      pageIndex: asset.pageIndex,
      index: asset.index,
      slot,
      width: asset.width,
      height: asset.height,
    });
    taken.add(slot);
  }

  return decisions;
}
