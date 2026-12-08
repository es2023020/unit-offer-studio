import { describe, expect, it } from "vitest";

// The brochure upload said "Another brochure upload is already running" next to a
// successful document upload, with nothing else running. The gate was claimed before
// the file type was checked, and the refusal returned without releasing it, so one
// wrong selection closed the gate for the rest of the session.
import { beginBrochureUpload, createUploadGate } from "@/lib/upload-gate";

const limits = { maxBytes: 50 * 1024 * 1024, maxLabel: "50 MB" };
const bigPdf = { type: "application/pdf", name: "brochure.pdf", size: 80 * 1024 * 1024 };
const image = { type: "image/png", name: "page-1.png", size: 1024 };
const wrongType = { type: "text/plain", name: "notes.txt", size: 10 };

describe("starting a brochure upload", () => {
  it("leaves the gate free when the selection is refused", () => {
    const gate = createUploadGate();

    const refused = beginBrochureUpload(gate, [wrongType], limits);
    expect(refused).toEqual({
      ok: false,
      reason: "Choose a PDF brochure or one or more image files.",
    });
    // The next upload must be able to start: nothing was in flight.
    expect(gate.busy()).toBe(false);
    expect(beginBrochureUpload(gate, [bigPdf], limits)).toEqual({ ok: true });
  });

  it("leaves the gate free when an image is too large", () => {
    const gate = createUploadGate();
    const oversized = { type: "image/png", name: "huge.png", size: 60 * 1024 * 1024 };
    expect(beginBrochureUpload(gate, [oversized], limits)).toEqual({
      ok: false,
      reason: "Each image must be 50 MB or smaller.",
    });
    expect(gate.busy()).toBe(false);
  });

  it("does not refuse a large PDF, which is rendered rather than uploaded whole", () => {
    const gate = createUploadGate();
    expect(beginBrochureUpload(gate, [bigPdf], limits)).toEqual({ ok: true });
    expect(gate.busy()).toBe(true);
  });

  it("says another upload is running only while one really is", () => {
    const gate = createUploadGate();
    expect(beginBrochureUpload(gate, [image], limits)).toEqual({ ok: true });
    expect(beginBrochureUpload(gate, [image], limits)).toEqual({
      ok: false,
      reason: "Another brochure upload is already running.",
    });
    gate.leave();
    expect(beginBrochureUpload(gate, [image], limits)).toEqual({ ok: true });
  });
});
