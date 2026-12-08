import { describe, expect, it } from "vitest";
import { missingColumn, writeFailure } from "@/lib/write-failure";

describe("naming why a write failed", () => {
  it("recognises a missing column from Postgres and keeps its name", () => {
    expect(
      writeFailure({
        code: "42703",
        message: 'column "field_sources" of relation "projects" does not exist',
      }),
    ).toEqual({ code: "unknown_column", column: "field_sources" });
  });

  it("recognises a missing column from PostgREST's schema cache", () => {
    expect(
      writeFailure({
        code: "PGRST204",
        message: "Could not find the 'name' column of 'buildings' in the schema cache",
      }),
    ).toEqual({ code: "unknown_column", column: "name" });
  });

  it("recognises a missing column from the dotted wording", () => {
    expect(missingColumn("column projects.field_sources does not exist")).toBe("field_sources");
  });

  it("still names the code when the column cannot be read", () => {
    expect(writeFailure({ code: "42703", message: "something went sideways" })).toEqual({
      code: "unknown_column",
    });
  });

  it("separates the other failures a caller might act on", () => {
    expect(writeFailure({ code: "23505" }).code).toBe("duplicate");
    expect(writeFailure({ code: "23503" }).code).toBe("missing_reference");
    expect(writeFailure({ code: "23502" }).code).toBe("missing_required");
    expect(writeFailure({ code: "42501" }).code).toBe("forbidden");
    expect(writeFailure({ code: "42P01" }).code).toBe("unknown_table");
  });

  it("says unknown rather than guessing when there is nothing to go on", () => {
    expect(writeFailure(null)).toEqual({ code: "unknown" });
    expect(writeFailure({})).toEqual({ code: "unknown" });
    expect(writeFailure({ message: "The old rows could not be cleared." })).toEqual({
      code: "unknown",
    });
  });

  it("does not mistake a constraint name for a missing column", () => {
    // "column" appears here, but nothing is missing: a partial index conflict.
    const failure = writeFailure({
      code: "23505",
      message: 'duplicate key value violates unique constraint "projects_name_idx"',
    });
    expect(failure.code).toBe("duplicate");
  });
});
