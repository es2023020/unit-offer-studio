import { describe, expect, it } from "vitest";
import { ServerWriteError } from "@/lib/workspace-write";
import { shouldRetryWithoutProvenance, writeFailureOf } from "@/lib/brochure-save-retry";

describe("retrying a brochure save without the page provenance", () => {
  it("retries when the server says the provenance column is missing", () => {
    // What the server now sends beside its sanitised sentence.
    const failure = writeFailureOf(new ServerWriteError("That change was not saved.", 400, {
      code: "unknown_column",
      column: "field_sources",
    }));
    expect(shouldRetryWithoutProvenance(failure, true)).toBe(true);
  });

  it("does not retry on the sentence, because the sentence has been sanitised", () => {
    // The defect this replaced: the retry looked for the column name in the
    // failure's message. The server rewrites any database message containing
    // "column" to "That change was not saved.", so the name was never there and
    // the retry could not fire, which lost every page of a 31-page import on a
    // database without the migration. A bare error with that sentence, and no
    // code, must not be read as a missing column.
    const failure = writeFailureOf(new Error("That change was not saved."));
    expect(shouldRetryWithoutProvenance(failure, true)).toBe(false);
  });

  it("does not retry when a different column is missing", () => {
    const failure = writeFailureOf(
      new ServerWriteError("That change was not saved.", 400, {
        code: "unknown_column",
        column: "buildings.name",
      }),
    );
    expect(shouldRetryWithoutProvenance(failure, true)).toBe(false);
  });

  it("does not retry on a failure that is not about a column at all", () => {
    const failure = writeFailureOf(
      new ServerWriteError("That record already exists. Reload the page and try again.", 400, {
        code: "duplicate",
      }),
    );
    expect(shouldRetryWithoutProvenance(failure, true)).toBe(false);
  });

  it("does not retry when there is no provenance to drop", () => {
    const failure = writeFailureOf(
      new ServerWriteError("That change was not saved.", 400, {
        code: "unknown_column",
        column: "field_sources",
      }),
    );
    expect(shouldRetryWithoutProvenance(failure, false)).toBe(false);
  });

  it("reads nothing out of a cause that is not an error object", () => {
    expect(writeFailureOf(undefined)).toEqual({});
    expect(writeFailureOf("boom")).toEqual({});
    expect(writeFailureOf({ code: 7 })).toEqual({ code: undefined, column: undefined });
  });
});
