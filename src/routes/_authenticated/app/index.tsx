import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, Building2, FileText, Plus, Warehouse } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/app-data";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/app/")({
  head: () => ({
    meta: [
      { title: "Overview · Unit Offer" },
      { name: "description", content: "A clear view of your property projects, units, and client offers." },
      { property: "og:title", content: "Unit Offer overview" },
      { property: "og:description", content: "A clear view of your property projects, units, and client offers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const [projectsResult, unitsResult, offersResult] = await Promise.all([
      supabase.from("projects").select("id, name, developer_name, location, currency, status"),
      supabase.from("units").select("id, status, list_price"),
      supabase.from("offers").select("id, client_name, created_at, valid_until, snapshot").order("created_at", { ascending: false }).limit(5),
    ]);
    if (projectsResult.error) throw projectsResult.error;
    if (unitsResult.error) throw unitsResult.error;
    if (offersResult.error) throw offersResult.error;
    return {
      projects: projectsResult.data,
      units: unitsResult.data,
      offers: offersResult.data,
    };
  },
  component: DashboardPage,
});

function DashboardPage() {
  const { projects, units, offers } = Route.useLoaderData();
  const availableCount = units.filter((unit) => unit.status === "available").length;
  const reservedCount = units.filter((unit) => unit.status === "reserved").length;

  return (
    <div className="space-y-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">Good to see you</p>
          <h1 className="mt-2 font-display text-4xl sm:text-5xl">Your workspace</h1>
          <p className="mt-3 text-sm text-muted-foreground">A live view of your developments and recent offers.</p>
        </div>
        <Button asChild className="h-10">
          <Link to="/app/offers">
            <Plus aria-hidden="true" />
            Create an offer
          </Link>
        </Button>
      </div>

      <section aria-label="Workspace totals" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Projects" value={projects.length.toString()} icon={<Building2 aria-hidden="true" />} />
        <Metric label="Units" value={units.length.toLocaleString()} icon={<Warehouse aria-hidden="true" />} />
        <Metric label="Available" value={availableCount.toLocaleString()} detail={`${reservedCount} reserved`} />
        <Metric label="Offers prepared" value={offers.length.toLocaleString()} icon={<FileText aria-hidden="true" />} />
      </section>

      <section className="grid gap-8 xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
        <div>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Recent offers</h2>
            <Button asChild className="px-0" variant="link">
              <Link to="/app/offers">View all <ArrowUpRight aria-hidden="true" /></Link>
            </Button>
          </div>
          {offers.length ? (
            <div className="divide-y divide-border border-y border-border">
              {offers.map((offer) => (
                <Link className="flex flex-wrap items-center justify-between gap-3 py-4 transition-colors hover:bg-muted/50" key={offer.id} params={{ offerId: offer.id }} to="/app/offers/$offerId">
                  <div>
                    <p className="font-medium">{offer.client_name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{formatDate(offer.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>Valid through {formatDate(offer.valid_until)}</span>
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="border-y border-border py-12 text-center">
              <FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">No offers yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Create your first offer once a project is ready.</p>
              <Button asChild className="mt-5" variant="outline">
                <Link to="/app/offers">Start an offer</Link>
              </Button>
            </div>
          )}
        </div>

        <div>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Projects</h2>
            <Button asChild className="px-0" variant="link">
              <Link to="/app/projects">Manage <ArrowUpRight aria-hidden="true" /></Link>
            </Button>
          </div>
          {projects.length ? (
            <div className="divide-y divide-border border-y border-border">
              {projects.slice(0, 5).map((project) => (
                <div className="flex items-center justify-between gap-3 py-4" key={project.id}>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{project.name}</p>
                    <p className="mt-1 truncate text-sm text-muted-foreground">{project.location || project.developer_name || "Project setup"}</p>
                  </div>
                  <span className="shrink-0 text-sm text-muted-foreground">{project.status}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="border-y border-border py-12 text-center">
              <Building2 aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">Add your first project</p>
              <p className="mt-1 text-sm text-muted-foreground">Start with the details your buyers will see.</p>
              <Button asChild className="mt-5" variant="outline">
                <Link to="/app/projects">Set up a project</Link>
              </Button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function Metric({ label, value, detail, icon }: { label: string; value: string; detail?: string; icon?: React.ReactNode }) {
  return (
    <div className="border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        <span>{label}</span>
        {icon ? <span className="text-primary">{icon}</span> : null}
      </div>
      <p className="mt-4 text-3xl font-semibold tabular-nums">{value}</p>
      {detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}
    </div>
  );
}