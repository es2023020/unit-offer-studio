import { useState, useSyncExternalStore } from "react";
import { Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  getPendingDelete,
  pendingDeleteMessage,
  subscribeUndoableDelete,
  undoDelete,
} from "@/lib/undoable-delete";

/**
 * The line a delete leaves behind: what was deleted, that it is already gone, and
 * the one way back. It disappears on its own when the window closes.
 */
export function UndoDeleteNotice() {
  const pending = useSyncExternalStore(subscribeUndoableDelete, getPendingDelete, getPendingDelete);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");

  if (!pending) return null;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
      role="status"
    >
      <p className="min-w-0 flex-1 text-foreground">
        {pendingDeleteMessage(pending)}
        {refused ? <span className="ml-1 text-destructive">{refused}</span> : null}
      </p>
      <Button
        className="h-8 text-xs whitespace-nowrap"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setRefused("");
          void undoDelete(pending.key)
            .then((restored) => {
              if (!restored) setRefused("The 15 seconds to undo have passed.");
            })
            .catch((cause: unknown) => {
              setRefused(cause instanceof Error ? cause.message : "Could not put it back.");
            })
            .finally(() => setBusy(false));
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        <Undo2 aria-hidden="true" /> Undo
      </Button>
    </div>
  );
}
