/**
 * What applying an extracted setup would change on the project itself.
 *
 * The extractor rewrites the project, so the operator has to see the change
 * field by field before it happens: a mangled project name, or a location that
 * lost the development's own name, must be visible here rather than discovered
 * afterwards. Only fields that would actually change are returned.
 */
export type ProjectSetupChange = {
  label: string;
  before: string;
  after: string;
};

export type ProjectSetupCurrent = {
  name?: string | null;
  developer_name?: string | null;
  location?: string | null;
  currency?: string | null;
};

export type ProjectSetupExtracted = {
  name?: string;
  developer_name?: string;
  location?: string;
  currency?: string;
};

export function projectSetupChanges(
  current: ProjectSetupCurrent,
  extracted: ProjectSetupExtracted,
): ProjectSetupChange[] {
  const rows: Array<{ label: string; before: string; after: string }> = [
    { label: "Project name", before: current.name ?? "", after: extracted.name ?? "" },
    {
      label: "Developer",
      before: current.developer_name ?? "",
      after: extracted.developer_name ?? "",
    },
    { label: "Location", before: current.location ?? "", after: extracted.location ?? "" },
    {
      label: "Currency",
      before: (current.currency ?? "").toUpperCase(),
      after: (extracted.currency ?? "").toUpperCase(),
    },
  ];
  return rows
    .map((row) => ({ ...row, after: row.after.trim(), before: row.before.trim() }))
    .filter((row) => row.after && row.after !== row.before);
}
