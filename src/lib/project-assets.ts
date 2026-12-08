/**
 * Which copy of an asset the project uses.
 *
 * He controls what he uploads: a master plan, a logo, a render he picked. So an
 * upload always wins for that one asset. Anything he did not upload is the
 * brochure's job, and only when the brochure actually has it: the value must
 * come with the page it was read from, because that page number is how he checks
 * it. When neither has it, the field stays empty. It never gets a placeholder,
 * because a placeholder is a plausible thing a buyer would see.
 *
 * Per asset, not all or nothing: one uploaded master plan does not stop the
 * brochure filling the floor plans, and one missing render does not blank the
 * rest.
 */
export type AssetKind = "master_plan" | "logo" | "floor_plan" | "render" | "specification";

export type UploadedAsset = { value: string | null | undefined };

export type ExtractedAsset = { value: string | null | undefined; page: number | null | undefined };

export type AssetSource = "uploaded" | "brochure" | "empty";

export type ResolvedAsset = {
  kind: AssetKind;
  value: string | null;
  source: AssetSource;
  /** The brochure page the value was read from, set only when source is "brochure". */
  page?: number;
};

function filled(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

export function resolveAsset(
  kind: AssetKind,
  uploaded: UploadedAsset | null | undefined,
  extracted: ExtractedAsset | null | undefined,
): ResolvedAsset {
  const fromUpload = filled(uploaded?.value);
  if (fromUpload) return { kind, value: fromUpload, source: "uploaded" };

  const fromBrochure = filled(extracted?.value);
  const page = extracted?.page;
  // A figure with no page cannot be checked, so it is not used. Better an empty
  // field than a number he cannot trace.
  if (fromBrochure && typeof page === "number" && Number.isInteger(page) && page > 0) {
    return { kind, value: fromBrochure, source: "brochure", page };
  }

  return { kind, value: null, source: "empty" };
}

export function resolveAssets(
  kinds: AssetKind[],
  uploaded: Partial<Record<AssetKind, UploadedAsset | null>>,
  extracted: Partial<Record<AssetKind, ExtractedAsset | null>>,
): ResolvedAsset[] {
  return kinds.map((kind) => resolveAsset(kind, uploaded[kind], extracted[kind]));
}
