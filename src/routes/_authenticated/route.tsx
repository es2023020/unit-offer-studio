import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { getCurrentUser } from "@/lib/workspace-store";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const user = getCurrentUser();
    if (!user) throw redirect({ to: "/" });
    return { userId: user.id };
  },
  component: () => <Outlet />,
});
