import { describe, expect, it } from "vitest";
import { createUploadGate } from "@/lib/upload-gate";

describe("the upload gate", () => {
  it("lets one upload in and turns the second away", () => {
    const gate = createUploadGate();
    expect(gate.enter()).toBe(true);
    expect(gate.enter()).toBe(false);
    expect(gate.busy()).toBe(true);
  });

  it("lets the next upload in once the first finishes", () => {
    const gate = createUploadGate();
    gate.enter();
    gate.leave();
    expect(gate.enter()).toBe(true);
  });

  it("stays shut while two callers are racing", async () => {
    const gate = createUploadGate();
    const started: number[] = [];
    const upload = async (id: number) => {
      if (!gate.enter()) return;
      started.push(id);
      await new Promise((resolve) => setTimeout(resolve, 5));
      gate.leave();
    };
    await Promise.all([upload(1), upload(2)]);
    // The second selection, made before the first finished, never starts.
    expect(started).toEqual([1]);
  });
});

describe("a selection that reaches the handler twice", () => {
  it("uploads one file once, so one file leaves one object in the bucket", async () => {
    const gate = createUploadGate();
    let posts = 0;
    const upload = async () => {
      if (!gate.enter()) return;
      try {
        posts += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
      } finally {
        gate.leave();
      }
    };
    // The two invocations the probe saw for one file: two POSTs, one object
    // orphaned. The second must find the gate closed.
    await Promise.all([upload(), upload()]);
    expect(posts).toBe(1);
  });
});
