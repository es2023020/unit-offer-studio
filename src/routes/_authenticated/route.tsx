import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { signedInUserId } from "@/lib/session-guard";

/**
 * The sign-in check below asks the auth server, and on a cold load that answer can
 * take seconds. Until it arrives the router had nothing to show, so the whole screen
 * was blank: no shell, no message, nothing to click. Anyone on a slow connection saw
 * a dead page and could not tell a slow load from a broken app.
 */
function OpeningWorkspace() {
  return (
    <main className="grid min-h-svh place-items-center bg-background px-6">
      <div
        aria-live="polite"
        className="flex flex-col items-center gap-3 text-center"
        data-testid="workspace-pending"
        role="status"
      >
        <span className="grid size-11 place-items-center rounded-lg bg-primary/10">
          <span className="size-2.5 animate-pulse rounded-full bg-primary" />
        </span>
        <p className="text-sm font-medium text-foreground">Opening your workspace…</p>
        <p className="max-w-xs text-xs text-muted-foreground">Checking your session.</p>
      </div>
    </main>
  );
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  pendingMs: 150,
  pendingMinMs: 400,
  pendingComponent: OpeningWorkspace,
  beforeLoad: async () => {
    // Ask the auth server, not just the browser. A stored key that outlived its
    // session used to be enough to render the workspace.
    const userId = await signedInUserId();
    if (!userId) throw redirect({ to: "/" });
    return { userId };
  },
  component: () => <Outlet />,
});
