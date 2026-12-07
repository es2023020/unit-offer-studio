import { describe, expect, it } from "vitest";

import { isRecoveryLink } from "@/lib/supabase";

describe("isRecoveryLink", () => {
  it("is false on an ordinary visit and true for a recovery link", () => {
    expect(isRecoveryLink()).toBe(false);

    window.location.hash =
      "#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer&type=recovery";
    expect(isRecoveryLink()).toBe(true);

    // The client clears the hash; the page must still remember what it was opened for.
    window.location.hash = "";
    expect(isRecoveryLink()).toBe(true);
  });
});
