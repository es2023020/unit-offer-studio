import type * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  FileText,
  Plus,
  TrendingUp,
  Warehouse,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addDaysIso,
  formatCurrency,
  formatDate,
  todayIsoDate,
  type OfferStatus,
} from "@/lib/app-data";
import { listOffers, listPaymentPlans, listProjects, listUnits } from "@/lib/workspace-store";

export const Route = createFileRoute("/_authenticated/app/")({
  head: () => ({
    meta: [
      { title: "Overview · Unit Offer Studio" },
      {
        name: "description",
        content: "A clear view of your property projects, units, and client offers.",
      },
      { property: "og:title", content: "Unit Offer Studio overview" },
      {
        property: "og:description",
        content: "A clear view of your property projects, units, and client offers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () => {
    const projects = listProjects();
    const units = listUnits();
    const allOffers = listOffers();
    const plans = listPaymentPlans();
    const today = todayIsoDate();
    const soonLimit = addDaysIso(today, 3);
    const acceptedCount = allOffers.filter((offer) => offer.status === "accepted").length;
    const expiringSoonCount = allOffers.filter((offer) => {
      const status = offer.status ?? "sent";
      return (
        status !== "accepted" &&
        status !== "expired" &&
        offer.valid_until >= today &&
        offer.valid_until <= soonLimit
      );
    }).length;
    return {
      projects,
      units,
      plans,
      recentOffers: allOffers.slice(0, 6),
      totalOffers: allOffers.length,
      acceptedCount,
      expiringSoonCount,
      today,
      soonLimit,
    };
  },
  component: DashboardPage,
});

function DashboardPage() {
  const {
    projects,
    units,
    plans,
    recentOffers,
    totalOffers,
    acceptedCount,
    expiringSoonCount,
    today,
    soonLimit,
  } = Route.useLoaderData();
  const availableUnits = units.filter((unit) => unit.status === "available");
  const reservedCount = units.filter((unit) => unit.status === "reserved").length;
  const soldCount = units.filter((unit) => unit.status === "sold").length;
  const primaryCurrency = projects[0]?.currency ?? "USD";
  const availablePortfolioValue = availableUnits.reduce((sum, unit) => sum + unit.list_price, 0);

  const totalUnitCount = units.length;
  const availablePct = totalUnitCount ? (availableUnits.length / totalUnitCount) * 100 : 0;
  const reservedPct = totalUnitCount ? (reservedCount / totalUnitCount) * 100 : 0;
  const soldPct = totalUnitCount ? (soldCount / totalUnitCount) * 100 : 0;

  const offersDetail =
    totalOffers === 0
      ? "None saved yet"
      : `${acceptedCount} accepted · ${expiringSoonCount} expiring soon`;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">Workspace summary</p>
          <h1 className="mt-2 font-display text-4xl text-balance sm:text-5xl">Your workspace</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Live portfolio availability, developments, payment plans, and client proposals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button asChild className="h-10 rounded-lg whitespace-nowrap" variant="outline">
            <Link to="/app/units">View inventory</Link>
          </Button>
          <Button asChild className="h-10 rounded-lg whitespace-nowrap">
            <Link to="/app/offers">
              <Plus aria-hidden="true" />
              Create an offer
            </Link>
          </Button>
        </div>
      </div>

      <section aria-label="Workspace totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Developments"
          value={projects.length.toString()}
          detail={`${projects.filter((p) => p.status === "active").length} active · ${plans.length} payment plans`}
          icon={<Building2 aria-hidden="true" className="size-4" />}
        />
        <Metric
          label="Total units"
          value={units.length.toLocaleString()}
          detail={`${reservedCount} reserved · ${soldCount} sold`}
          icon={<Warehouse aria-hidden="true" className="size-4" />}
        />
        <Metric
          label="Available inventory"
          value={availableUnits.length.toLocaleString()}
          detail={`${formatCurrency(availablePortfolioValue, primaryCurrency)} list value`}
          icon={<TrendingUp aria-hidden="true" className="size-4" />}
        />
        <Metric
          label="Offers prepared"
          value={totalOffers.toLocaleString()}
          detail={offersDetail}
          icon={<FileText aria-hidden="true" className="size-4" />}
        />
      </section>

      {totalUnitCount > 0 ? (
        <section
          aria-label="Inventory distribution"
          className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Portfolio availability breakdown</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live inventory split across all developments
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
              <span className="inline-flex items-center gap-2">
                <span className="size-2 rounded-full bg-emerald-500" />
                Available ({availableUnits.length})
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-2 rounded-full bg-amber-500" />
                Reserved ({reservedCount})
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-2 rounded-full bg-rose-500" />
                Sold ({soldCount})
              </span>
            </div>
          </div>
          <div className="mt-3.5 flex h-2.5 overflow-hidden rounded-full bg-muted">
            {availablePct > 0 ? (
              <div
                className="bg-emerald-500 transition-all"
                style={{ width: `${availablePct}%` }}
                title={`Available: ${availableUnits.length}`}
              />
            ) : null}
            {reservedPct > 0 ? (
              <div
                className="bg-amber-500 transition-all"
                style={{ width: `${reservedPct}%` }}
                title={`Reserved: ${reservedCount}`}
              />
            ) : null}
            {soldPct > 0 ? (
              <div
                className="bg-rose-500 transition-all"
                style={{ width: `${soldPct}%` }}
                title={`Sold: ${soldCount}`}
              />
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.75fr)]">
        <div className="rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
          <div className="flex items-center justify-between gap-3 border-b border-border/80 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold">Recent client offers</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Open any saved dossier to preview, print, or export PDF
              </p>
            </div>
            <Button asChild className="px-0 whitespace-nowrap" size="sm" variant="link">
              <Link to="/app/offers">
                View all <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
          {recentOffers.length ? (
            <div className="divide-y divide-border/80">
              {recentOffers.map((offer) => {
                const currency =
                  typeof offer.snapshot.project["currency"] === "string"
                    ? offer.snapshot.project["currency"]
                    : primaryCurrency;
                const status: OfferStatus = offer.status ?? "sent";
                const expiringSoon =
                  status !== "accepted" &&
                  status !== "expired" &&
                  offer.valid_until >= today &&
                  offer.valid_until <= soonLimit;
                return (
                  <Link
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-muted/40"
                    key={offer.id}
                    search={{ offerId: offer.id }}
                    to="/app/offers"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium">{offer.client_name}</p>
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs capitalize text-muted-foreground">
                          <span
                            className={`size-1.5 rounded-full ${
                              status === "accepted"
                                ? "bg-emerald-500"
                                : status === "sent"
                                  ? "bg-sky-500"
                                  : status === "draft"
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                            }`}
                          />
                          {status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {offer.snapshot.unit.code} ·{" "}
                        {formatCurrency(offer.snapshot.unit.listPrice, currency)} ·{" "}
                        {offer.snapshot.plans.length} plan
                        {offer.snapshot.plans.length === 1 ? "" : "s"} ·{" "}
                        {formatDate(offer.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                      <span
                        className={`tabular-nums ${
                          expiringSoon ? "font-medium text-amber-600 dark:text-amber-400" : ""
                        }`}
                      >
                        {expiringSoon ? "Expiring " : "Valid through "}
                        {formatDate(offer.valid_until)}
                      </span>
                      <ArrowUpRight aria-hidden="true" className="size-4 text-primary" />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="px-5 py-12 text-center">
              <FileText aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">No offers yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Create your first offer once a project is ready.
              </p>
              <Button asChild className="mt-5 whitespace-nowrap" variant="outline">
                <Link to="/app/offers">Start an offer</Link>
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-border/80 bg-card shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-border/80 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold">Developments</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Active project setups</p>
              </div>
              <Button asChild className="px-0 whitespace-nowrap" size="sm" variant="link">
                <Link to="/app/projects">
                  Manage <ArrowUpRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
            {projects.length ? (
              <div className="divide-y divide-border/80">
                {projects.slice(0, 6).map((project) => {
                  const projectUnitCount = units.filter((u) => u.project_id === project.id).length;
                  const projectAvailCount = units.filter(
                    (u) => u.project_id === project.id && u.status === "available",
                  ).length;
                  return (
                    <Link
                      className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-muted/40"
                      key={project.id}
                      search={{ projectId: project.id }}
                      to="/app/projects"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{project.name}</p>
                        <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                          {project.location || project.developer_name || "Project setup"} ·{" "}
                          {projectAvailCount}/{projectUnitCount} available
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium capitalize text-muted-foreground">
                        <span
                          className={`size-2 rounded-full ${
                            project.status === "active"
                              ? "bg-emerald-500"
                              : project.status === "setup"
                                ? "bg-amber-500"
                                : "bg-slate-400"
                          }`}
                        />
                        {project.status}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="px-5 py-12 text-center">
                <Building2 aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                <p className="mt-3 font-medium">Add your first project</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Start with the details your buyers will see.
                </p>
                <Button asChild className="mt-5 whitespace-nowrap" variant="outline">
                  <Link to="/app/projects">Set up a project</Link>
                </Button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
            <h2 className="text-sm font-semibold">Quick workflow shortcuts</h2>
            <div className="mt-3 grid gap-2">
              <Link
                className="flex items-center justify-between rounded-lg border border-border/80 px-3.5 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-muted/40"
                to="/app/plans"
              >
                <span className="flex items-center gap-2.5 font-medium">
                  <CalendarClock aria-hidden="true" className="size-4 text-primary" />
                  Configure payment plans
                </span>
                <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
              </Link>
              <Link
                className="flex items-center justify-between rounded-lg border border-border/80 px-3.5 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-muted/40"
                to="/app/units"
              >
                <span className="flex items-center gap-2.5 font-medium">
                  <Warehouse aria-hidden="true" className="size-4 text-primary" />
                  Import or edit unit inventory
                </span>
                <ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{label}</span>
        {icon ? (
          <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="mt-4 font-display text-3xl leading-none tabular-nums">{value}</p>
      {detail ? <p className="mt-2 text-xs text-muted-foreground tabular-nums">{detail}</p> : null}
    </div>
  );
}
