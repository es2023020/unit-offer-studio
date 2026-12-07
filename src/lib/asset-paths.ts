/**
 * What counts as a stored asset path.
 *
 * Uploaded images are stored as `sb://<company>/<project>/<category>/<uuid>.<ext>`; a
 * project imported or seeded elsewhere may hold a bucket-relative key instead. Both are
 * real paths that the signer can resolve, and both were being dropped by a filter that
 * only knew about leading slashes, data: and http. Brochure pages were collected without
 * that filter, which is why they printed while every dossier slot image silently did not.
 */
import { SUPABASE_PATH_PREFIX } from "@/lib/supabase";

const PREFIXES = [SUPABASE_PATH_PREFIX, "local://", "data:", "http://", "https://"];
const EXTENSION = /\.(png|jpe?g|webp|gif|svg|bmp|tiff?|avif)$/i;

export function isAssetPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const path = value.trim();
  if (!path) return false;
  if (path.startsWith("/")) return true;
  if (PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  // A bucket-relative key: one path segment chain ending in an image extension.
  return EXTENSION.test(path) && !/\s/.test(path);
}

/** Every distinct asset path a dossier holds, in a stable order. */
export function dossierAssetPaths(dossier: unknown): string[] {
  if (!dossier || typeof dossier !== "object") return [];
  return [
    ...new Set(
      Object.values(dossier as Record<string, unknown>).filter(isAssetPath),
    ),
  ];
}

/** Read a text field the way the snapshot stores it. */
function readText(record: unknown, key: string): string {
  if (!record || typeof record !== "object") return "";
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

/**
 * Every asset a snapshot refers to, so the caller can sign them all. The brochure pages
 * are a list that walks itself; the dossier's images are buried values, and walking them
 * here is what makes a slot render sign and print like a brochure page.
 */
export function collectSnapshotAssetPaths(snapshot: {
  project?: unknown;
  buildingType?: unknown;
  includedBrochurePages?: unknown;
}): string[] {
  const dossier =
    snapshot.project && typeof snapshot.project === "object"
      ? (snapshot.project as Record<string, unknown>)["proposal_dossier"]
      : undefined;
  const brochurePages = Array.isArray(snapshot.includedBrochurePages)
    ? snapshot.includedBrochurePages
    : [];
  const paths = [
    readText(snapshot.project, "logo_path"),
    readText(snapshot.project, "project_logo_path"),
    readText(snapshot.project, "master_plan_path"),
    readText(snapshot.project, "unnumbered_master_plan_path"),
    readText(snapshot.buildingType, "floor_plan_path"),
    ...dossierAssetPaths(dossier),
    ...brochurePages.map((page) => readText(page, "image_path")),
  ];
  return [...new Set(paths.filter((path) => path.length > 0))];
}
