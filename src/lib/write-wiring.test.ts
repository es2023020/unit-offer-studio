// @vitest-environment node
/**
 * The count the brochure toast shows, through the real save path.
 *
 * The helper was fixed but the toast still said "The database did not say how
 * many rows it saved", because the request helper unwraps {ok, rows} to the rows
 * array before the caller sees it and the save path looked for .rows on an array.
 * This test goes through replaceRowsForProject itself with the route's real
 * response shape, so the wiring is what is being checked.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) },
  }),
  runSupabaseSync: () => {},
}));

const { replaceRowsForProject } = await import("@/lib/workspace-write");

describe("a replace write", () => {
  it("reports the rows the route sent back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: true, rows: [{ id: "p1" }, { id: "p2" }, { id: "p3" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const result = await replaceRowsForProject("brochure_pages", "project-1", [
      { id: "p1" },
      { id: "p2" },
      { id: "p3" },
    ]);
    expect(result.written).toBe(3);
    expect(result.rows).toHaveLength(3);
  });

  it("refuses to report a count the server did not give", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    await expect(
      replaceRowsForProject("brochure_pages", "project-1", [{ id: "p1" }]),
    ).rejects.toThrow(/did not say how many rows/);
  });
});
