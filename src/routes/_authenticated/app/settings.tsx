import * as React from "react";
import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  CheckCircle2,
  Download,
  MailPlus,
  RotateCcw,
  Settings2,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";

import { TeamPanel } from "@/components/team-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toasts } from "@/components/ui/toasts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCurrentRole } from "@/hooks/use-current-role";
import { formatDate } from "@/lib/app-data";
import { fetchOpenRouterStatus } from "@/lib/openrouter-client";
import {
  OPENROUTER_LANGUAGES,
  OPENROUTER_MODELS,
  type OpenRouterStatusResponse,
} from "@/lib/openrouter-models";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isServingFromServer, workspaceSourceMode } from "@/lib/workspace-source";
import {
  createInvite,
  deleteInvite,
  exportWorkspaceBackupAsync,
  getCurrentUser,
  getWorkspaceSettings,
  hydrateFromSupabase,
  importWorkspaceSnapshot,
  listAuditLogs,
  listInvites,
  listTeamMembers,
  removeMember,
  resetWorkspaceDemo,
  resolveAssetUrlAsync,
  storeProjectAsset,
  updateMemberRole,
  updateWorkspaceSettings,
  type AppRole,
} from "@/lib/workspace-store";
import { companySettingsPayload, saveCompanySettings } from "@/lib/workspace-write";
import { loadWorkspaceSlice } from "@/lib/workspace-loader";

export const Route = createFileRoute("/_authenticated/app/settings")({
  head: () => ({
    meta: [
      { title: "Team & settings · Unit Offer Studio" },
      {
        name: "description",
        content: "Manage team access, invitations, and workspace preferences.",
      },
      { property: "og:title", content: "Team & settings · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Manage team access, invitations, and workspace preferences.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async () =>
    await loadWorkspaceSlice(() => ({
      currentUser: getCurrentUser(),
      settings: getWorkspaceSettings(),
      members: listTeamMembers(),
      invites: listInvites(),
      auditLogs: listAuditLogs(),
    })),
  component: SettingsPage,
});


function SettingsPage() {
  const { currentUser, settings, members, invites, auditLogs } = Route.useLoaderData();
  const router = useRouter();
  const role = useCurrentRole();
  const isAdmin = role === "admin";

  const [companyName, setCompanyName] = useState(settings.companyName);
  const [validityDays, setValidityDays] = useState(String(settings.defaultOfferValidityDays));
  const savedBranding = settings.branding ?? {};
  const [logoPath, setLogoPath] = useState(savedBranding.logoPath ?? "");
  const [logoPreview, setLogoPreview] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const [primaryColor, setPrimaryColor] = useState(savedBranding.primaryColor ?? "");
  const [secondaryColor, setSecondaryColor] = useState(savedBranding.secondaryColor ?? "");
  const [footerAddress, setFooterAddress] = useState(savedBranding.footerAddress ?? "");
  const [contactLine, setContactLine] = useState(savedBranding.contactLine ?? "");
  const [aiModel, setAiModel] = useState(settings.aiModel || OPENROUTER_MODELS[0]!.id);
  const [aiLanguage, setAiLanguage] = useState(settings.aiLanguage || "English");
  const [openRouterStatus, setOpenRouterStatus] = useState<OpenRouterStatusResponse | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<AppRole>("agent");
  const [confirmReset, setConfirmReset] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetchOpenRouterStatus()
      .then((status) => {
        if (active) setOpenRouterStatus(status);
      })
      .catch(() => {
        if (active) setOpenRouterStatus(null);
      });
    return () => {
      active = false;
    };
  }, []);

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const parsedDays = Math.max(1, Math.min(365, Math.round(Number(validityDays) || 14)));
    updateWorkspaceSettings({
      companyName: companyName.trim() || "Unit Offer Studio",
      defaultOfferValidityDays: parsedDays,
      // The company's own mark, colours and footer line. Empty fields are left out
      // rather than stored as blanks, so a company that clears its branding is back
      // to the documents it had before.
      branding: {
        ...(logoPath ? { logoPath } : {}),
        ...(primaryColor ? { primaryColor } : {}),
        ...(secondaryColor ? { secondaryColor } : {}),
        ...(footerAddress.trim() ? { footerAddress: footerAddress.trim() } : {}),
        ...(contactLine.trim() ? { contactLine: contactLine.trim() } : {}),
      },
    });
    setValidityDays(String(parsedDays));
    try {
      await saveCompanySettings(companySettingsPayload(getWorkspaceSettings()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The settings were not saved.");
      return;
    }
    setNotice("Workspace preferences saved.");
    await router.invalidate();
  }

  async function saveAiPreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const cleanModel = aiModel.trim() || OPENROUTER_MODELS[0]!.id;
    updateWorkspaceSettings({
      aiModel: cleanModel,
      aiLanguage: aiLanguage || "English",
    });
    setAiModel(cleanModel);
    try {
      await saveCompanySettings(companySettingsPayload(getWorkspaceSettings()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The settings were not saved.");
      return;
    }
    setNotice("AI preferences saved.");
    await router.invalidate();
  }

  async function uploadBrandLogo(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    setLogoBusy(true);
    try {
      // Same upload path as every other asset: the bucket when the server is
      // configured, the browser copy when it is not, so a local workspace still works.
      const path = await storeProjectAsset("company", "branding", file);
      setLogoPath(path);
      setNotice("Logo uploaded. Save the branding to keep it.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The logo could not be uploaded.");
    } finally {
      setLogoBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    if (!logoPath) {
      setLogoPreview("");
      return;
    }
    void resolveAssetUrlAsync(logoPath)
      .then((url) => {
        if (active) setLogoPreview(url ?? "");
      })
      .catch(() => {
        if (active) setLogoPreview("");
      });
    return () => {
      active = false;
    };
  }, [logoPath]);

  async function setTheme(nextTheme: "light" | "dark") {    updateWorkspaceSettings({ theme: nextTheme });
    await router.invalidate();
  }

  async function handleRoleChange(userId: string, nextRole: AppRole) {
    setError("");
    setNotice("");
    try {
      updateMemberRole(userId, nextRole);
      setNotice("Member role updated.");
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update member role.");
    }
  }

  async function handleRemoveMember(userId: string, label: string) {
    setError("");
    setNotice("");
    try {
      removeMember(userId);
      setNotice(`Removed ${label} from workspace.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove member.");
    }
  }

  async function handleCreateInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const invite = createInvite(inviteEmail, inviteRole);
      setInviteEmail("");
      setNotice(`Invitation recorded for ${invite.email}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create invitation.");
    }
  }

  async function handleDeleteInvite(inviteId: string) {
    setError("");
    setNotice("");
    deleteInvite(inviteId);
    setNotice("Invitation revoked.");
    await router.invalidate();
  }

  async function handleExportJson() {
    setError("");
    setExportBusy(true);
    try {
      const json = await exportWorkspaceBackupAsync();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `unit-offer-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setNotice(
        "Full workspace JSON backup (including uploaded images and floor plans) downloaded.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export workspace backup.");
    } finally {
      setExportBusy(false);
    }
  }

  async function handleImportJson(file: File | undefined) {
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const text = await file.text();
      const restored = importWorkspaceSnapshot(text);
      setCompanyName(restored.settings.companyName);
      setValidityDays(String(restored.settings.defaultOfferValidityDays));
      setNotice(`Imported workspace backup from ${file.name}.`);
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import workspace backup.");
    }
  }

  async function handleResetDemo() {
    setError("");
    resetWorkspaceDemo();
    setConfirmReset(false);
    const fresh = getWorkspaceSettings();
    setCompanyName(fresh.companyName);
    setValidityDays(String(fresh.defaultOfferValidityDays));
    setNotice("Demo workspace data restored.");
    await router.invalidate();
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium text-primary">Workspace administration</p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl">Team & settings</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Configure company defaults, appearance, team permissions, and workspace backups.
        </p>
      </div>

      <Toasts
        error={error}
        notice={notice}
        onClearError={() => setError("")}
        onClearNotice={() => setNotice("")}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Workspace preferences */}
        <section className="space-y-5 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
          <div className="border-b border-border/80 pb-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Settings2 aria-hidden="true" className="size-4 text-primary" /> Workspace defaults
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Customize branding and default offer validity used across new proposals.
            </p>
          </div>
          <form className="space-y-4" onSubmit={(event) => void savePreferences(event)}>
            <div className="space-y-2">
              <Label htmlFor="settings-company">Company display name</Label>
              <Input
                disabled={!isAdmin}
                id="settings-company"
                onChange={(e) => setCompanyName(e.target.value)}
                value={companyName}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-validity">Default offer validity (days)</Label>
              <Input
                disabled={!isAdmin}
                id="settings-validity"
                max="365"
                min="1"
                onChange={(e) => setValidityDays(e.target.value)}
                type="number"
                value={validityDays}
              />
            </div>
            <div className="space-y-3 rounded-lg border border-border/70 p-3">
              <div>
                <Label>Company branding</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Printed on every offer this company sends. Left empty, the documents keep the look they
                  have today.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="settings-logo">Logo</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    accept="image/png,image/jpeg,image/webp"
                    disabled={!isAdmin || logoBusy}
                    id="settings-logo"
                    onChange={(event) => void uploadBrandLogo(event.target.files?.[0])}
                    type="file"
                  />
                  {logoPath ? (
                    <Button
                      onClick={() => setLogoPath("")}
                      type="button"
                      variant="outline"
                    >
                      Remove logo
                    </Button>
                  ) : null}
                </div>
                {logoPreview ? (
                  <img alt="Company logo" className="h-10 w-auto" src={logoPreview} />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {logoPath ? "The logo is stored and will print on the cover." : "No logo set."}
                  </p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-primary">Primary colour</Label>
                  <Input
                    disabled={!isAdmin}
                    id="settings-primary"
                    onChange={(event) => setPrimaryColor(event.target.value)}
                    placeholder="e.g. #112233"
                    value={primaryColor}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-secondary">Secondary colour</Label>
                  <Input
                    disabled={!isAdmin}
                    id="settings-secondary"
                    onChange={(event) => setSecondaryColor(event.target.value)}
                    placeholder="e.g. #445566"
                    value={secondaryColor}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="settings-address">Footer address</Label>
                <Input
                  disabled={!isAdmin}
                  id="settings-address"
                  onChange={(event) => setFooterAddress(event.target.value)}
                  placeholder="e.g. 12 Nile Street, Cairo"
                  value={footerAddress}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="settings-contact">Contact line</Label>
                <Input
                  disabled={!isAdmin}
                  id="settings-contact"
                  onChange={(event) => setContactLine(event.target.value)}
                  placeholder="e.g. +20 100 000 0000"
                  value={contactLine}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Interface appearance</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  onClick={() => void setTheme("light")}
                  type="button"
                  variant={settings.theme === "light" ? "default" : "outline"}
                >
                  Light mode
                </Button>
                <Button
                  onClick={() => void setTheme("dark")}
                  type="button"
                  variant={settings.theme === "dark" ? "default" : "outline"}
                >
                  Dark mode
                </Button>
              </div>
            </div>
            {isAdmin ? (
              <div className="flex justify-end pt-1">
                <Button type="submit">Save preferences</Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only administrators can edit workspace-wide defaults.
              </p>
            )}
          </form>
        </section>

        {/* OpenRouter AI configuration */}
        <section className="space-y-5 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <Sparkles aria-hidden="true" className="size-4 text-primary" /> AI
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Choose the model used to extract PDFs, parse payment plans, and draft
                proposal notes.
              </p>
            </div>
            {openRouterStatus ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                  openRouterStatus.configured
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                }`}
              >
                {openRouterStatus.configured ? (
                  <>
                    <CheckCircle2 aria-hidden="true" className="size-3.5" /> Server proxy ready
                  </>
                ) : (
                  "Server key needed"
                )}
              </span>
            ) : null}
          </div>
          {openRouterStatus && !openRouterStatus.configured ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs text-muted-foreground">
              Configure <code className="font-mono text-foreground">OPENROUTER_API_KEY</code> in
              server environment secrets to enable live AI extraction and drafting. Keys stay
              strictly on the server.
            </p>
          ) : null}
          <form className="space-y-4" onSubmit={(event) => void saveAiPreferences(event)}>
            <div className="space-y-2">
              <Label htmlFor="settings-ai-preset">Recommended model</Label>
              <Select
                disabled={!isAdmin}
                onValueChange={(value) => setAiModel(value)}
                value={
                  OPENROUTER_MODELS.some((m) => m.id === aiModel) ? aiModel : "__custom"
                }
              >
                <SelectTrigger id="settings-ai-preset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPENROUTER_MODELS.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.label}
                    </SelectItem>
                  ))}
                  {!OPENROUTER_MODELS.some((m) => m.id === aiModel) ? (
                    <SelectItem value="__custom">Custom ({aiModel})</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="settings-ai-model-slug">Model ID</Label>
                <Input
                  disabled={!isAdmin}
                  id="settings-ai-model-slug"
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder="openai/gpt-4o-mini"
                  value={aiModel}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="settings-ai-language">Default proposal note language</Label>
                <Select
                  disabled={!isAdmin}
                  onValueChange={setAiLanguage}
                  value={aiLanguage}
                >
                  <SelectTrigger id="settings-ai-language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OPENROUTER_LANGUAGES.map((lang) => (
                      <SelectItem key={lang} value={lang}>
                        {lang}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {isAdmin ? (
              <div className="flex justify-end pt-1">
                <Button type="submit">Save AI settings</Button>
              </div>
            ) : null}
          </form>
        </section>

        {/* Signed-in profile & backup */}
        <section className="space-y-5 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
          <div className="border-b border-border/80 pb-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Shield aria-hidden="true" className="size-4 text-primary" /> Account & data
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Signed-in profile permissions and local workspace backup controls.
            </p>
          </div>
          <div className="grid gap-3 border-b border-border/80 pb-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Signed in as</p>
              <p className="mt-1 font-medium">{currentUser?.name || "Team Member"}</p>
              <p className="text-xs text-muted-foreground">{currentUser?.email}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Access role</p>
              <p className="mt-1 flex items-center gap-1.5 font-medium">
                <Shield aria-hidden="true" className="size-3.5 text-primary" />
                {role === "admin" ? "Administrator" : "Sales agent"}
              </p>
              <p className="text-xs text-muted-foreground">
                {isAdmin
                  ? "Full access to projects, pricing, offers, and team."
                  : "Can inspect inventory and prepare client offers."}
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-border/80 bg-muted/25 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-foreground">
                  Supabase backend:{" "}
                  {isSupabaseConfigured() ? "Connected" : "Awaiting project credentials"}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {isSupabaseConfigured()
                    ? "Availability, brochures, payment plans, and offers sync to your Supabase project."
                    : "Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env and apply supabase/migrations/20261206000000_unit_offer_studio_full.sql."}
                </p>
                <BackendStatusLine />
                <WorkspaceSourceLine />
              </div>
              {isSupabaseConfigured() ? (
                <Button
                  className="h-8 text-xs whitespace-nowrap"
                  onClick={() => {
                    void hydrateFromSupabase()
                      .then(() => {
                        setNotice("Synced workspace data from Supabase.");
                        void router.invalidate();
                      })
                      .catch((cause: unknown) =>
                        setError(
                          cause instanceof Error
                            ? cause.message
                            : "Could not sync from Supabase.",
                        ),
                      );
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Sync from Supabase
                </Button>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="whitespace-nowrap"
              disabled={exportBusy}
              onClick={() => void handleExportJson()}
              type="button"
              variant="outline"
            >
              <Download aria-hidden="true" /> {exportBusy ? "Exporting…" : "Export JSON backup"}
            </Button>
            {isAdmin ? (
              <label className="cursor-pointer">
                <input
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(event) => {
                    void handleImportJson(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                  type="file"
                />
                <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium hover:bg-muted whitespace-nowrap">
                  <Upload aria-hidden="true" className="size-4" /> Import JSON backup
                </span>
              </label>
            ) : null}
            {isAdmin ? (
              confirmReset ? (
                <div className="flex items-center gap-2">
                  <Button
                    className="whitespace-nowrap"
                    onClick={() => void handleResetDemo()}
                    type="button"
                    variant="destructive"
                  >
                    Confirm reset
                  </Button>
                  <Button onClick={() => setConfirmReset(false)} type="button" variant="ghost">
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  className="whitespace-nowrap"
                  onClick={() => setConfirmReset(true)}
                  type="button"
                  variant="outline"
                >
                  <RotateCcw aria-hidden="true" /> Restore sample data
                </Button>
              )
            ) : null}
          </div>
        </section>
      </div>

      <TeamPanel />


      {/* Audit Log */}
      <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
        <div className="border-b border-border/80 pb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Shield aria-hidden="true" className="size-4 text-primary" /> Governance &amp; audit trail
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Immutable activity record of offer creation, discount approvals, and status changes.
          </p>
        </div>
        {auditLogs.length ? (
          <div className="divide-y divide-border/80">
            {auditLogs.slice(0, 20).map((entry) => (
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs" key={entry.id}>
                <div>
                  <p className="font-medium text-foreground">{entry.summary}</p>
                  <p className="mt-0.5 text-muted-foreground">
                    {entry.actor_email} · {entry.action}
                  </p>
                </div>
                <span className="text-muted-foreground tabular-nums">
                  {formatDate(entry.created_at)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">
            New offer creations, approvals, and status transitions will appear here.
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * What the server itself can see: whether the backend is configured and whether
 * the database answers. The browser cannot tell a missing variable from a
 * database that is down, so the server answers instead.
 */
function BackendStatusLine() {
  const [status, setStatus] = React.useState<
    { configured: boolean; databaseReachable: boolean; aiConfigured: boolean } | null
  >(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/backend-status", { headers: { accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("bad status"))))
      .then((payload) => {
        if (!cancelled) setStatus(payload);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const text = failed
    ? "Server check unavailable."
    : !status
      ? "Checking the server\u2026"
      : status.configured
        ? status.databaseReachable
          ? "Server sees a configured backend and the database answers."
          : "Server has backend credentials but the database did not answer."
        : "Server has no backend credentials yet, so everything stays in this browser.";
  return (
    <p className="mt-1 text-muted-foreground" data-testid="backend-status-line">
      {text}
    </p>
  );
}

/**
 * Says which side owns the workspace right now. It reads the same flag the store
 * reads, so it reports what is actually happening rather than what was intended.
 */
function WorkspaceSourceLine() {
  const mode = workspaceSourceMode();
  const serving = isServingFromServer();
  const text =
    mode === "local"
      ? "Workspace data lives in this browser."
      : serving
        ? "Workspace data comes from the server for this session."
        : "Server mode is on, but no server data is loaded, so this browser's copy is in use.";
  return (
    <p className="mt-1 text-muted-foreground" data-testid="workspace-source-line">
      {text}
    </p>
  );
}
