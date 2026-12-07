import { describe, expect, it, vi } from "vitest";

import { resolveSignedInUser } from "@/lib/session-guard";

describe("the sign-in guard", () => {
  it("refuses a stored key when the auth server says there is no session, and clears it", async () => {
    const clearLocal = vi.fn();
    const id = await resolveSignedInUser({
      localUserId: "user-admin-001",
      hasSupabase: true,
      askServer: async () => null,
      clearLocal,
    });

    expect(id).toBeNull();
    expect(clearLocal).toHaveBeenCalledTimes(1);
  });

  it("refuses a stored key that names someone the server's session is not", async () => {
    const clearLocal = vi.fn();
    const id = await resolveSignedInUser({
      localUserId: "user-admin-001",
      hasSupabase: true,
      askServer: async () => ({ id: "user-real-9" }),
      clearLocal,
    });

    expect(id).toBeNull();
    expect(clearLocal).toHaveBeenCalledTimes(1);
  });

  it("admits the person whose stored key matches the server's session", async () => {
    const clearLocal = vi.fn();
    const id = await resolveSignedInUser({
      localUserId: "user-real-9",
      hasSupabase: true,
      askServer: async () => ({ id: "user-real-9" }),
      clearLocal,
    });

    expect(id).toBe("user-real-9");
    expect(clearLocal).not.toHaveBeenCalled();
  });

  it("keeps the local-only workspace working when no Supabase project is configured", async () => {
    const askServer = vi.fn(async () => null);
    const id = await resolveSignedInUser({
      localUserId: "user-admin-001",
      hasSupabase: false,
      askServer,
      clearLocal: () => {},
    });

    expect(id).toBe("user-admin-001");
    expect(askServer).not.toHaveBeenCalled();
  });
});
