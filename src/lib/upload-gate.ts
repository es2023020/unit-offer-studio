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
