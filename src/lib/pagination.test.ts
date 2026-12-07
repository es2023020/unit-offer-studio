/**
 * PostgREST returns at most 1,000 rows per request and answers 206 with a
 * Content-Range total when it truncated. The client asked once, with no range,
 * so the app held 1,000 of 4,822 units: a project showed 45 units where the
 * database had 338, and the number looked authoritative.
 */
import { describe, expect, it } from "vitest";
import { fetchAllPages, type PageResponse } from "@/lib/supabase-sync";

function pager(total: number, calls: Array<[number, number]>) {
  const all = Array.from({ length: total }, (_, index) => ({ id: `row-${index}` }));
  return async (from: number, to: number): Promise<PageResponse> => {
    calls.push([from, to]);
    return { data: all.slice(from, to + 1), error: null, count: total };
  };
}

describe("reading a table bigger than one page", () => {
  it("collects every row across pages instead of the first 1,000", async () => {
    const calls: Array<[number, number]> = [];
    const rows = await fetchAllPages("units", pager(4822, calls));
    expect(rows).toHaveLength(4822);
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
      [3000, 3999],
      [4000, 4999],
    ]);
  });

  it("stops at the total instead of asking for an empty page", async () => {
    const calls: Array<[number, number]> = [];
    const rows = await fetchAllPages("projects", pager(1000, calls));
    expect(rows).toHaveLength(1000);
    expect(calls).toEqual([[0, 999]]);
  });

  it("refuses to hand back a prefix when the total says there is more", async () => {
    let call = 0;
    const short = async (from: number, to: number): Promise<PageResponse> => {
      call += 1;
      if (call === 1) {
        return {
          data: Array.from({ length: 1000 }, (_, index) => ({ id: index })),
          error: null,
          count: 4822,
        };
      }
      // The server stops answering part way through: a partial read must fail,
      // not arrive as the whole table.
      return { data: [], error: null, count: 4822 };
    };
    await expect(fetchAllPages("units", short)).rejects.toThrow(/stopped short on units/);
    expect(call).toBe(2);
  });
});
