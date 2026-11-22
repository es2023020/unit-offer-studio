import { useEffect, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CalendarClock,
  FileText,
  LayoutDashboard,
  LogOut,
  Settings2,
  Warehouse,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "Workspace · Unit Offer" },
      { name: "description", content: "Manage property projects and prepare client offers." },
      { property: "og:title", content: "Unit Offer workspace" },
      { property: "og:description", content: "Manage property projects and prepare client offers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AppShell,
});

type AppPath = "/app" | "/app/projects" | "/app/units" | "/app/plans" | "/app/offers" | "/app/settings";

const navigation: Array<{ to: AppPath; label: string; icon: typeof LayoutDashboard }> = [
  { to: "/app", label: "Overview", icon: LayoutDashboard },
  { to: "/app/projects", label: "Projects", icon: Building2 },
  { to: "/app/units", label: "Units", icon: Warehouse },
  { to: "/app/plans", label: "Payment plans", icon: CalendarClock },
  { to: "/app/offers", label: "Offers", icon: FileText },
  { to: "/app/settings", label: "Team & settings", icon: Settings2 },
];

function AppShell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("team member");

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setEmail(data.user?.email ?? "");
    });
    void supabase.from("user_roles").select("role").maybeSingle().then(({ data }) => {
      if (active && data?.role) setRole(data.role);
    });
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/", replace: true });
  }

  return (
    <div className="min-h-svh bg-background md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:flex md:h-svh md:flex-col">
        <div className="flex items-center gap-3 px-5 py-5 md:px-6 md:py-7">
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Building2 aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Unit Offer</p>
            <p className="text-xs text-sidebar-foreground/65">Developer sales</p>
          </div>
        </div>

        <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:px-3 md:py-2">
          {navigation.map((item) => (
            <Link
              activeOptions={{ exact: item.to === "/app" }}
              activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}
              className="flex h-10 shrink-0 items-center gap-3 rounded-md px-3 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              key={item.to}
              to={item.to}
            >
              <item.icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="hidden border-t border-sidebar-border px-5 py-5 md:block">
          <p className="truncate text-sm font-medium">{email || "Signed in"}</p>
          <p className="mt-1 text-xs capitalize text-sidebar-foreground/60">{role}</p>
          <Button
            className="mt-4 w-full justify-start px-0 text-sidebar-foreground/75 hover:bg-transparent hover:text-sidebar-foreground"
            onClick={() => void signOut()}
            type="button"
            variant="ghost"
          >
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex items-center justify-between border-b border-border bg-card px-5 py-3 md:px-8">
          <p className="text-xs font-medium uppercase text-muted-foreground">Sales workspace</p>
          <div className="flex items-center gap-3">
            <span className="hidden max-w-56 truncate text-sm text-muted-foreground sm:block">{email}</span>
            <Button className="size-9 md:hidden" onClick={() => void signOut()} size="icon" title="Sign out" type="button" variant="ghost">
              <LogOut aria-hidden="true" />
            </Button>
            <span className="hidden rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold capitalize text-secondary-foreground sm:inline-flex">{role}</span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 md:px-8 md:py-9">
          <Outlet />
        </main>
      </div>
    </div>
  );
}