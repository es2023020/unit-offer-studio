import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";

/**
 * The second step of deleting a project.
 *
 * It replaces the "Delete project" button in place, inside a header that sits
 * above a long page, so the confirmation could open off screen and read as a
 * button that does nothing. The panel brings itself into view when it opens.
 */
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

  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, []);

  return (
    <div className="flex items-center gap-2" data-testid="delete-project-confirm" ref={ref}>
      <Button
        className="whitespace-nowrap"
        disabled={busy}
        onClick={onConfirm}
        size="sm"
        type="button"
        variant="destructive"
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
