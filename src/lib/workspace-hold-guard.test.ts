/**
 * A hold is an administrator's decision, and the server is what decides.
 *
 * These tests call the workspace write handler directly, the way a script or a
 * stray fetch would, with no screen in the way: an agent-role caller asking to
 * hold a unit is refused, and nothing is written to the unit row.
 */
import { describe, expect, it, beforeEach } from "vitest";

process.env["SUPABASE_URL"] = "https://db.test";
process.env["SUPABASE_ANON_KEY"] = "anon-key";
process.env["SUPABASE_SERVICE_ROLE_KEY"] = "";

const { handleWorkspaceWrite } = await import("@/lib/workspace-write.server");
const { HOLD_ADMIN_ONLY_MESSAGE } = await import("@/lib/unit-hold-guard");

type Call = { url: string; method: string; body: string };

let calls: Call[] = [];

function stub(role: string) {
  calls = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String((input as Request).url);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: typeof init?.body === "string" ? init.body : "" });
    if (url.includes("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "user-1", email: "caller@example.test" }), {
        status: 200,
      });
    }
    if (url.includes("/rest/v1/memberships")) {
      return new Response(JSON.stringify([{ company_id: "company-1", role }]), { status: 200 });
    }
    if (url.includes("/rest/v1/audit")) {
      return new Response("[]", { status: 201 });
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;
}

function write(method: "POST" | "PATCH", body: unknown) {
  return new Request("http://localhost/api/workspace/write", {
    method,
    headers: { authorization: "Bearer token-1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const holdFields = {
  reservation_note: "Held for Claire Bennett · offer BADY-2026-0012",
  reserved_until: "2027-01-07",
  reserved_by: null,
};

function unitWrites() {
  return calls.filter((call) => call.url.includes("/rest/v1/units"));
}

beforeEach(() => {
  stub("agent");
});

describe("holding a unit", () => {
  it("refuses an agent-role hold and leaves the unit row untouched", async () => {
    stub("agent");
    const response = await handleWorkspaceWrite(
      write("PATCH", { table: "units", id: "unit-1", fields: holdFields }),
    );

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("hold_admin_only");
    expect(body.message).toBe(HOLD_ADMIN_ONLY_MESSAGE);
    expect(unitWrites()).toEqual([]);
  });

  it("refuses an agent-role clear as well", async () => {
    stub("agent");
    const response = await handleWorkspaceWrite(
      write("PATCH", {
        table: "units",
        id: "unit-1",
        fields: { reservation_note: null, reserved_until: null, reserved_by: null },
      }),
    );

    expect(response.status).toBe(403);
    expect(unitWrites()).toEqual([]);
  });

  it("refuses an agent-role insert that carries a hold", async () => {
    stub("agent");
    const response = await handleWorkspaceWrite(
      write("POST", {
        table: "units",
        rows: [{ project_id: "project-1", code: "A-1", ...holdFields }],
      }),
    );

    expect(response.status).toBe(403);
    expect(unitWrites()).toEqual([]);
  });

  it("lets an administrator hold a unit", async () => {
    stub("admin");
    const response = await handleWorkspaceWrite(
      write("PATCH", { table: "units", id: "unit-1", fields: holdFields }),
    );

    expect(response.ok).toBe(true);
    const written = unitWrites();
    expect(written).toHaveLength(1);
    expect(written[0]?.method).toBe("PATCH");
    expect(JSON.parse(written[0]?.body ?? "{}")).toMatchObject({
      reservation_note: holdFields.reservation_note,
      reserved_until: "2027-01-07",
    });
  });

  it("still lets an agent change a unit that is not a hold", async () => {
    stub("agent");
    const response = await handleWorkspaceWrite(
      write("PATCH", { table: "units", id: "unit-1", fields: { list_price: 8_500_000 } }),
    );

    expect(response.ok).toBe(true);
    const written = unitWrites();
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0]?.body ?? "{}")).toMatchObject({ list_price: 8_500_000 });
  });
});
