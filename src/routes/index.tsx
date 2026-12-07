import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Building2, CheckCircle2, FileText, MapPin, ShieldCheck, UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getCurrentUser,
  EmailConfirmationRequiredError,
  signInAsDemo,
  signInWorkspaceAsync,
  signUpWorkspaceAsync,
} from "@/lib/workspace-store";
import {
  isRecoveryLink,
  isSupabaseConfigured,
  requestPasswordReset,
  updatePassword,
} from "@/lib/supabase";
import { PasswordResetPanel, SetNewPasswordPanel } from "@/components/password-reset";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Sign in · Unit Offer Studio" },
      { name: "description", content: "Sign in to prepare accurate, branded property offers." },
      { property: "og:title", content: "Sign in · Unit Offer Studio" },
      {
        property: "og:description",
        content: "Sign in to prepare accurate, branded property offers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "reset" | "set-password">(
    // A recovery link carries its tokens in the URL hash, and the Supabase client
    // clears them the first time it reads the session. This runs before that, so the
    // page opens on the password form instead of treating the link's session as a
    // normal sign-in and dropping the user into the workspace with the old password.
    () => (isRecoveryLink() ? "set-password" : "signin"),
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (mode === "set-password") return;
    if (getCurrentUser()) {
      void navigate({ to: "/app" });
    }
  }, [navigate, mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);

    try {
      if (mode === "signup") {
        await signUpWorkspaceAsync(email, password, name);
      } else {
        await signInWorkspaceAsync(email, password);
      }
      await navigate({ to: "/app" });
    } catch (cause) {
      if (cause instanceof EmailConfirmationRequiredError) {
        // Not a failure: the account exists and needs its link clicked. Say so
        // and put the form back on sign in, ready for when they come back.
        setNotice(cause.message);
        setMode("signin");
      } else {
        setError(cause instanceof Error ? cause.message : "We could not complete that request.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoAccess(role: "admin" | "agent") {
    setError("");
    setBusy(true);
    try {
      signInAsDemo(role);
      await navigate({ to: "/app" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the workspace.");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-svh bg-background lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
      <aside className="relative hidden min-h-svh flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
            <Building2 aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="font-semibold leading-none">Unit Offer Studio</p>
            <p className="mt-1 text-xs text-sidebar-foreground/65">Architectural Sales Desk</p>
          </div>
        </div>

        <div className="relative z-10 max-w-xl py-8">
          <p className="mb-3 text-sm font-medium text-sidebar-primary">Developer sales workspace</p>
          <h1 className="max-w-lg font-display text-5xl leading-[1.06] text-balance xl:text-6xl">
            Make every unit easy to say yes to.
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-sidebar-foreground/80">
            Verified unit pricing, validated payment schedules, interactive site pins, and
            client-ready PDF offer dossiers in one local workspace.
          </p>

          <div className="mt-9 max-w-lg overflow-hidden rounded-xl border border-sidebar-border bg-sidebar-accent/70 shadow-lg backdrop-blur-sm">
            <div className="grid sm:grid-cols-[180px_minmax(0,1fr)]">
              <div className="relative hidden bg-sidebar/60 sm:block">
                <img
                  alt="Northline Residences site plan preview"
                  className="h-full w-full object-cover opacity-90"
                  referrerPolicy="no-referrer"
                  src="/images/master-site-plan.jpg"
                />
                <span
                  aria-hidden="true"
                  className="absolute left-[38%] top-[46%] grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-sidebar-primary text-[10px] font-bold text-sidebar-primary-foreground shadow"
                >
                  A
                </span>
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between text-xs text-sidebar-foreground/75">
                  <span>Proposal dossier</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-sidebar-primary">
                    <FileText aria-hidden="true" className="size-3.5" /> Multi-page PDF
                  </span>
                </div>
                <div className="mt-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-display text-2xl leading-tight">Northline Residences</p>
                    <p className="mt-1 text-sm text-sidebar-foreground/75">
                      Building A · Unit A-07-03
                    </p>
                  </div>
                  <p className="text-right text-xs tabular-nums text-sidebar-foreground/75">
                    2 bedrooms
                    <br />
                    84 m²
                  </p>
                </div>
                <div className="mt-5 flex items-end justify-between border-t border-sidebar-border pt-4">
                  <span className="text-xs text-sidebar-foreground/75">List price</span>
                  <span className="font-display text-3xl leading-none tabular-nums">$248,000</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 grid max-w-lg grid-cols-3 gap-4 text-xs text-sidebar-foreground/75">
            <div className="flex items-start gap-2">
              <MapPin
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-sidebar-primary"
              />
              <span>Pinned site plans & unit specs</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-sidebar-primary"
              />
              <span>Audited installment math</span>
            </div>
            <div className="flex items-start gap-2">
              <FileText
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-sidebar-primary"
              />
              <span>Instant PDF dossier export</span>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-sidebar-foreground/60">
          Unit Offer Studio · Local-first real estate proposal & inventory system
        </p>
      </aside>

      <section className="flex min-h-svh items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-6 shadow-sm sm:p-8">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Building2 aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="font-semibold leading-none">Unit Offer Studio</p>
              <p className="mt-1 text-xs text-muted-foreground">Developer sales workspace</p>
            </div>
          </div>

          {mode === "reset" || mode === "set-password" ? null : (
            <div className="mb-6 grid grid-cols-2 rounded-lg bg-muted p-1">
              <button
                className={`rounded-md py-2 text-sm font-medium transition-colors ${
                  mode === "signin"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => {
                  setMode("signin");
                  setError("");
                }}
                type="button"
              >
                Sign in
              </button>
              <button
                className={`rounded-md py-2 text-sm font-medium transition-colors ${
                  mode === "signup"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => {
                  setMode("signup");
                  setError("");
                }}
                type="button"
              >
                Create account
              </button>
            </div>
          )}

          {mode === "reset" ? (
            <PasswordResetPanel
              onBack={() => {
                setMode("signin");
                setError("");
              }}
              requestReset={requestPasswordReset}
            />
          ) : mode === "set-password" ? (
            <SetNewPasswordPanel
              onDone={() => void navigate({ to: "/app" })}
              setPassword={updatePassword}
            />
          ) : (
            <>
              <div className="mb-6">
                <h2 className="font-display text-3xl text-balance sm:text-4xl">
                  {mode === "signin" ? "Welcome back" : "Accounts are created by an administrator"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {mode === "signin"
                    ? "Sign in to manage developments, pricing rules, and client proposals."
                    : "Nobody signs themselves up. An administrator at your company adds your account and gives you a sign-in."}
                </p>
              </div>

              {mode === "signin" ? (
                <form className="space-y-4" onSubmit={(event) => void submit(event)}>
                  <div className="space-y-2">
                    <Label htmlFor="email">Work email</Label>
                    <Input
                      autoComplete="email"
                      id="email"
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@company.com"
                      required
                      type="email"
                      value={email}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      id="password"
                      minLength={8}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Minimum 8 characters"
                      required
                      type="password"
                      value={password}
                    />
                  </div>
                  {notice ? (
                    <p
                      className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground"
                      data-testid="auth-notice"
                      role="status"
                    >
                      {notice}
                    </p>
                  ) : null}
                  {error ? (
                    <p
                      className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                      role="alert"
                    >
                      {error}
                    </p>
                  ) : null}
                  <Button className="h-11 w-full whitespace-nowrap" disabled={busy} type="submit">
                    {busy ? "Please wait…" : "Sign in"}
                  </Button>
                  <button
                    className="w-full text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    data-testid="forgot-password"
                    onClick={() => {
                      setMode("reset");
                      setError("");
                      setNotice("");
                    }}
                    type="button"
                  >
                    Forgot your password?
                  </button>
                </form>
              ) : (
                <div
                  className="rounded-lg border border-border bg-muted/40 p-4 text-sm leading-6"
                  data-testid="admin-creates-accounts"
                >
                  <p className="font-medium text-foreground">No sign-up form, by design.</p>
                  <p className="mt-2 text-muted-foreground">
                    Your company's administrator creates every account in Settings, under Team, and
                    tells you the email and password to sign in with. If you do not have one yet,
                    ask them.
                  </p>
                  <Button
                    className="mt-4 whitespace-nowrap"
                    onClick={() => {
                      setMode("signin");
                      setError("");
                    }}
                    type="button"
                    variant="outline"
                  >
                    Back to sign in
                  </Button>
                </div>
              )}
            </>
          )}

          {!isSupabaseConfigured() ? (
            <>
              <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>instant local demo</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  className="flex flex-col items-start rounded-xl border border-border bg-background p-3.5 text-left transition-all hover:border-primary/40 hover:bg-muted/40 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void handleDemoAccess("admin")}
                  type="button"
                >
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <ShieldCheck aria-hidden="true" className="size-4 text-primary" />
                    Workspace Admin
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    Full setup, pricing &amp; team
                  </span>
                </button>
                <button
                  className="flex flex-col items-start rounded-xl border border-border bg-background p-3.5 text-left transition-all hover:border-primary/40 hover:bg-muted/40 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void handleDemoAccess("agent")}
                  type="button"
                >
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <UserCheck aria-hidden="true" className="size-4 text-primary" />
                    Sales Agent
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    Inventory &amp; client offers
                  </span>
                </button>
              </div>
            </>
          ) : (
            <p className="mt-5 text-center text-xs text-muted-foreground">
              Protected by Supabase Auth &amp; role-based workspace access.
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
