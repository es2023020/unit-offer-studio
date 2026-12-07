import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { signedInUserId } from "@/lib/session-guard";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    // Ask the auth server, not just the browser. A stored key that outlived its
    // session used to be enough to render the workspace.
    const userId = await signedInUserId();
    if (!userId) throw redirect({ to: "/" });
    return { userId };
  },
  component: () => <Outlet />,
});
