import { useEffect, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CalendarClock,
  FileText,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Settings2,
  Sun,
  Warehouse,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  ensureWorkspaceHydrated,
  refreshWorkspace,
  getCurrentUser,
  getWorkspaceSettings,
  hydrateFromSupabase,
  listProjects,
  resetWorkspaceDemo,
  signOutWorkspaceAsync,
  subscribeWorkspace,
  updateWorkspaceSettings,
  type WorkspaceUser,
} from "@/lib/workspace-store";
import { isSupabaseConfigured } from "@/lib/supabase";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "Workspace · Unit Offer Studio" },
      { name: "description", content: "Manage property projects and prepare client offers." },
      { property: "og:title", content: "Unit Offer Studio workspace" },
      {
        property: "og:description",
        content: "Manage property projects and prepare client offers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // The workspace is read from the database before the page is built. Every
  // screen below reads the store in its own loader, so waiting here is what makes
  // a reload show what the database actually holds.
  loader: async () => {
    await ensureWorkspaceHydrated();
    return null;
  },
  component: AppShell,
});

type AppPath =
  "/app" | "/app/projects" | "/app/units" | "/app/plans" | "/app/offers" | "/app/settings";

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
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [user, setUser] = useState<WorkspaceUser | null>(() => getCurrentUser());
  const [theme, setTheme] = useState<"light" | "dark">(() => getWorkspaceSettings().theme);
  const [companyName, setCompanyName] = useState(() => getWorkspaceSettings().companyName);
  const [emptyWorkspace, setEmptyWorkspace] = useState(() => listProjects().length === 0);

  useEffect(() => {
    const sync = () => {
      setUser(getCurrentUser());
      const settings = getWorkspaceSettings();
      setTheme(settings.theme);
      setCompanyName(settings.companyName);
      setEmptyWorkspace(listProjects().length === 0);
    };
    sync();
    if (isSupabaseConfigured()) {
      // The loader has already hydrated; this is the single-flight no-op that
      // covers a mount without a loader run.
      void ensureWorkspaceHydrated();
    }
    // Hydration replaces the store after the page loaders have already run in
    // that navigation, so their loader data is a snapshot of the browser's copy.
    // Re-running them once when the database rows land is what makes an imported
    // project appear without a manual reload. Hydration is once per session, so
    // this cannot loop.
    const unsubscribe = subscribeWorkspace((kind) => {
      sync();
      if (kind === "hydration") void router.invalidate();
    });
    return unsubscribe;
  }, []);

  // Freshness without a loop. Hydration itself never invalidates the router, so
  // another person's change reaches this screen on a route change or when the
  // window comes back into focus, throttled inside refreshWorkspace.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    void refreshWorkspace();
  }, [pathname]);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const onFocus = () => void refreshWorkspace();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await signOutWorkspaceAsync();
    await navigate({ to: "/", replace: true });
  }

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    updateWorkspaceSettings({ theme: next });
  }

  const roleLabel = user?.role === "admin" ? "Administrator" : "Sales agent";
  const currentSection =
    navigation.find((item) =>
      item.to === "/app"
        ? pathname === "/app" || pathname === "/app/"
        : pathname.startsWith(item.to),
    )?.label ?? "Sales workspace";
  const initials = (user?.name || user?.email || "U")
    .split(/[\s.@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="min-h-svh bg-background md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        href="#main-content"
      >
        Skip to content
      </a>
      <aside className="no-print border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:flex md:h-svh md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-3 px-5 py-4 md:px-6 md:py-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-xs">
              <Building2 aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold leading-tight">
                {companyName || "Unit Offer Studio"}
              </p>
              <p className="mt-0.5 text-xs text-sidebar-foreground/65">Developer sales workspace</p>
            </div>
          </div>
          <Button
            aria-label="Sign out"
            className="size-9 text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground md:hidden"
            onClick={() => void signOut()}
            size="icon"
            title="Sign out"
            type="button"
            variant="ghost"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <nav
          aria-label="Main navigation"
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:gap-1 md:px-3 md:py-2"
        >
          {navigation.map((item) => (
            <Link
              activeOptions={{ exact: item.to === "/app" }}
              activeProps={{
                className: "bg-sidebar-accent text-sidebar-primary font-medium shadow-xs",
              }}
              className="flex h-10 shrink-0 items-center gap-3 whitespace-nowrap rounded-lg px-3.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
              key={item.to}
              to={item.to}
            >
              <item.icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="hidden border-t border-sidebar-border/80 p-4 md:block">
          <div className="flex items-center gap-3 rounded-lg bg-sidebar-accent/50 p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sidebar-primary/20 text-xs font-semibold text-sidebar-primary">
              {initials || "UO"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium leading-tight">
                {user?.name || user?.email || "Signed in"}
              </p>
              <p className="mt-0.5 truncate text-xs text-sidebar-foreground/65">{roleLabel}</p>
            </div>
          </div>
          <Button
            className="mt-3 h-9 w-full justify-start gap-2.5 px-3 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground whitespace-nowrap"
            onClick={() => void signOut()}
            type="button"
            variant="ghost"
          >
            <LogOut aria-hidden="true" className="size-4" />
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-border/80 bg-card/90 px-4 py-3 backdrop-blur-md sm:px-6 md:px-8">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground hidden sm:inline">Workspace</span>
            <span aria-hidden="true" className="text-border hidden sm:inline">
              /
            </span>
            <span className="font-medium text-foreground whitespace-nowrap">{currentSection}</span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden max-w-60 truncate text-xs text-muted-foreground lg:inline">
              {user?.email} · {roleLabel}
            </span>
            <Button
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="size-9 rounded-lg"
              onClick={toggleTheme}
              size="icon"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              type="button"
              variant="ghost"
            >
              {theme === "dark" ? (
                <Sun aria-hidden="true" className="size-4" />
              ) : (
                <Moon aria-hidden="true" className="size-4" />
              )}
            </Button>
            {pathname !== "/app/offers" ? (
              <Button asChild className="h-9 rounded-lg whitespace-nowrap" size="sm">
                <Link to="/app/offers">
                  <Plus aria-hidden="true" /> New offer
                </Link>
              </Button>
            ) : null}
          </div>
        </header>
        <main
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-9"
          id="main-content"
        >
          {emptyWorkspace ? (
            <div
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3"
              data-testid="empty-workspace-notice"
            >
              <p className="text-sm text-muted-foreground">
                This workspace is new and has no projects yet. Load the sample project to explore
                the studio, or ask an administrator to set your company up.
              </p>
              {user?.role === "admin" ? (
                <Button
                  className="h-8 whitespace-nowrap text-xs"
                  onClick={() => {
                    resetWorkspaceDemo();
                    void router.invalidate();
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Load sample data
                </Button>
              ) : null}
            </div>
          ) : null}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
