/**
 * Why a write failed, in a form code can act on.
 *
 * The sentence a person reads is sanitised on purpose, and sanitising is exactly
 * what makes it useless to match on: once both a missing column and a broken
 * constraint have become "That change was not saved.", nothing downstream can
 * tell them apart. So the reason travels beside the sentence as a stable code,
 * and callers branch on that instead of guessing from prose.
 *
 * `unknown_column` carries the column name, which is always a column the caller
 * itself sent: it tells the caller nothing about the schema it did not already
 * have.
 */
export type WriteFailure = {
  code:
    | "unknown_column"
    | "unknown_table"
    | "duplicate"
    | "missing_reference"
    | "missing_required"
    | "forbidden"
    | "unknown";
  column?: string;
};

function messageFrom(body: unknown): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record["message"] ?? record["error_description"] ?? record["hint"];
    if (typeof message === "string" && message.trim()) return message;
  }
  return "";
}

/** The column a schema error names, in any of the wordings we have seen. */
export function missingColumn(raw: string): string | undefined {
  // Postgres: column "field_sources" of relation "projects" does not exist
  const quoted = /column "([^"]+)"/i.exec(raw);
  if (quoted?.[1]) return quoted[1];
  // PostgREST: Could not find the 'field_sources' column of 'projects' in the schema cache
  const schemaCache = /find the '([^']+)' column/i.exec(raw);
  if (schemaCache?.[1]) return schemaCache[1];
  // PostgREST: column projects.field_sources does not exist
  const dotted =
    /column\s+(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s+does not exist/i.exec(raw);
  return dotted?.[1];
}

export function writeFailure(body: unknown): WriteFailure {
  const raw = messageFrom(body);
  const pg = (
    body && typeof body === "object" ? (body as Record<string, unknown>)["code"] : ""
  ) as string;
  if (pg === "42703" || pg === "PGRST204" || /column .* does not exist/i.test(raw)) {
    const column = missingColumn(raw);
    return column ? { code: "unknown_column", column } : { code: "unknown_column" };
  }
  if (pg === "42P01" || pg === "PGRST205") return { code: "unknown_table" };
  if (pg === "23505" || /duplicate key value/i.test(raw)) return { code: "duplicate" };
  if (pg === "23503" || /violates foreign key/i.test(raw)) return { code: "missing_reference" };
  if (pg === "23502" || /null value in column/i.test(raw)) return { code: "missing_required" };
  if (pg === "42501" || /row-level security/i.test(raw)) return { code: "forbidden" };
  return { code: "unknown" };
}
