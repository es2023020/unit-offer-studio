import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * The second step of deleting a project.
 *
 * It replaces the "Delete project" button in place, inside a header that sits
 * above a long page, so the confirmation could open off screen and read as a
 * button that does nothing. The panel brings itself into view when it opens.
 */
/**
 * Whether the typed name matches the thing about to be deleted.
 *
 * A project is not recoverable, so the guard is the name itself: compared without
 * surrounding space or case, because a capital letter is not the mistake this is
 * meant to catch, and a name that is not the one on screen is.
 */
export function deleteNameMatches(typed: string, name: string): boolean {
  const wanted = name.trim().toLowerCase();
  return wanted.length > 0 && typed.trim().toLowerCase() === wanted;
}

export function DeleteProjectConfirm({
  busy,
  onCancel,
  onConfirm,
  projectName,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  projectName: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [typed, setTyped] = useState("");
  const ready = deleteNameMatches(typed, projectName);

  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="delete-project-confirm" ref={ref}>
      <label className="text-xs text-muted-foreground" htmlFor="delete-project-name">
        Type <strong className="text-foreground">{projectName}</strong> to delete it
      </label>
      <Input
        aria-label={`Type ${projectName} to confirm`}
        className="h-8 w-52"
        id="delete-project-name"
        onChange={(event) => setTyped(event.target.value)}
        placeholder={projectName}
        value={typed}
      />
      <Button
        className="whitespace-nowrap"
        disabled={busy || !ready}
        onClick={onConfirm}
        size="sm"
        type="button"
        variant="destructive"
        title={ready ? undefined : "Type the project's name first"}
      >
        Delete {projectName} permanently
      </Button>
      <Button
        className="whitespace-nowrap"
        disabled={busy}
        onClick={onCancel}
        size="sm"
        type="button"
        variant="outline"
      >
        Cancel
      </Button>
    </div>
  );
}
