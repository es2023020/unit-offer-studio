/**
 * One upload at a time.
 *
 * The three brochure inputs (append, replace, the drop zone) each start an upload
 * on change. `busy` is React state and only becomes true on the next render, so
 * two selections a moment apart both passed the check: two uploads, two storage
 * objects per file, and two replaces racing each other - which is how the brochure
 * table ended up with zero rows. This gate is set synchronously.
 */
export type UploadGate = {
  enter: () => boolean;
  leave: () => void;
  busy: () => boolean;
};

export function createUploadGate(): UploadGate {
  let active = false;
  return {
    enter: () => {
      if (active) return false;
      active = true;
      return true;
    },
    leave: () => {
      active = false;
    },
    busy: () => active,
  };
}

export type BrochureSelection = { type: string; name: string; size: number };

/**
 * Check a brochure selection and claim the gate, in that order.
 *
 * The order is the whole point. The gate used to be claimed first and the file
 * type checked afterwards, and the refusal returned without releasing it: one
 * selection of the wrong kind left the gate closed for the rest of the session, so
 * every later upload answered "Another brochure upload is already running" with
 * nothing running at all.
 *
 * On success the caller owns the gate and must release it in a `finally`.
 */
export function beginBrochureUpload(
  gate: UploadGate,
  files: BrochureSelection[],
  limits: { maxBytes: number; maxLabel: string },
): { ok: true } | { ok: false; reason: string } {
  if (!files.length) {
    return { ok: false, reason: "No brochure was chosen." };
  }
  const first = files[0]!;
  const isPdf = first.type === "application/pdf" || first.name.toLowerCase().endsWith(".pdf");
  const allImages = files.every((item) => item.type.startsWith("image/"));
  if (!isPdf && !allImages) {
    return { ok: false, reason: "Choose a PDF brochure or one or more image files." };
  }
  // A PDF is rendered here and only its pieces are uploaded, so its size is not
  // the bucket's problem. Images go up as they are.
  if (allImages && files.some((item) => item.size > limits.maxBytes)) {
    return { ok: false, reason: `Each image must be ${limits.maxLabel} or smaller.` };
  }
  if (!gate.enter()) {
    return { ok: false, reason: "Another brochure upload is already running." };
  }
  return { ok: true };
}
