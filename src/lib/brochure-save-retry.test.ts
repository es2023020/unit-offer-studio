import { describe, expect, it } from "vitest";
import { shouldRetryWithoutProvenance } from "@/lib/brochure-save-retry";

describe("retrying a brochure save without the page provenance", () => {
  it("retries when the database says the provenance column is missing", () => {
    const message = 'column "field_sources" of relation "projects" does not exist';
    expect(shouldRetryWithoutProvenance(message, true)).toBe(true);
  });

  it("does not retry when the failure is something else", () => {
    expect(shouldRetryWithoutProvenance("The database kept 3 of 5 brochure pages.", true)).toBe(
      false,
    );
  });

  it("does not retry when there is no provenance to drop", () => {
    expect(shouldRetryWithoutProvenance('column "field_sources" does not exist', false)).toBe(
      false,
    );
  });
});
