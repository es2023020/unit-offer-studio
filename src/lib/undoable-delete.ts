/**
 * The 15 seconds after a delete in which it can be put back.
 *
 * The delete itself is real and immediate: the row is gone from the database, from
 * every list, from the counts and from the PDF the moment the button is pressed.
 * Nothing here holds a row back or hides a pending state, because a tab that closes
 * mid-delete must not leave a row that looks alive but is not.
 *
 * What is kept is a copy of the row in memory, for fifteen seconds, and the way to
 * write it back. Closing the tab throws the copy away; the row stays deleted, which
 * is the state the person asked for.
 *
 * The image a deleted row used to point at is not pruned at delete time. It is
 * pruned when the window closes, so an undo restores a row whose picture is still
 * there. If the tab closes first, the file becomes an orphan and the storage sweep
 * collects it.
 */
export const UNDO_WINDOW_MS = 15_000;

export type PendingDelete = {
  /** The deleted row's own id, so an undo can only put back the thing it names. */
  key: string;
  /** Buyer-facing name of the thing, e.g. "unit D2A8-02-0213". */
  label: string;
  expiresAt: number;
  /** Writes the row back with the same id and fields it had. */
  restore: () => Promise<void>;
  /** Runs when the window closes without an undo. Never runs after an undo. */
  prune?: () => void;
};

let pending: PendingDelete | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeUndoableDelete(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPendingDelete(): PendingDelete | null {
  return pending;
}

/**
 * What the notice says. The delete is already done, so the words say so: a person
 * who reads "Deleted" as "about to be deleted" waits for something that will never
 * happen, and Undo stops looking like the only way back.
 */
export function pendingDeleteMessage(entry: PendingDelete): string {
  return `Deleted ${entry.label}. It is gone; Undo puts it back.`;
}

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

/** Close the open window: prune its file and forget the row. */
function closeWindow() {
  const closing = pending;
  pending = null;
  clearTimer();
  if (closing) closing.prune?.();
  notify();
  return closing;
}

/**
 * Remember a row that was just deleted, and start its window.
 *
 * A second delete closes the first window at once: two rows cannot share one Undo
 * button, and leaving the first one's file unpruned while its copy is forgotten
 * would leak the file with nothing left to restore.
 */
export function rememberDelete(
  entry: Omit<PendingDelete, "expiresAt"> & { expiresAt?: number },
): PendingDelete {
  if (pending) closeWindow();
  const expiresAt = entry.expiresAt ?? Date.now() + UNDO_WINDOW_MS;
  pending = { ...entry, expiresAt };
  timer = setTimeout(
    () => {
      // The row's own window is what ends it, so a timer that fires early does
      // nothing and re-arms for the time that is left.
      if (pending && Date.now() < pending.expiresAt) {
        timer = setTimeout(() => closeWindow(), pending.expiresAt - Date.now());
        return;
      }
      closeWindow();
    },
    Math.max(0, expiresAt - Date.now()),
  );
  notify();
  return pending;
}

/**
 * Put the row back. Answers false when the window has closed, so the screen can say
 * so instead of leaving a button that does nothing.
 */
export async function undoDelete(key: string): Promise<boolean> {
  const current = pending;
  if (!current || current.key !== key) return false;
  if (Date.now() >= current.expiresAt) {
    closeWindow();
    return false;
  }
  pending = null;
  clearTimer();
  notify();
  await current.restore();
  return true;
}

/** Tests only: drop the window without pruning or restoring anything. */
export function resetUndoableDelete() {
  pending = null;
  clearTimer();
  listeners.clear();
}
