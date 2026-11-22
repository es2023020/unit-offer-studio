import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Building2, Check, LockKeyhole } from "lucide-react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Sign in · Unit Offer" },
      { name: "description", content: "Sign in to prepare accurate, branded property offers." },
      { property: "og:title", content: "Sign in · Unit Offer" },
      { property: "og:description", content: "Sign in to prepare accurate, branded property offers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignInPage,
});

function SignInPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);

    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          await navigate({ to: "/app" });
        } else {
          setNotice("Check your email to confirm your account, then sign in.");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        await navigate({ to: "/app" });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not complete that request.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithProvider(provider: "google" | "lovable") {
    setError("");
    setBusy(true);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: window.location.origin,
      });
      if (result.error) throw result.error;
      if (!result.redirected) await navigate({ to: "/app" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in could not be started.");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-svh bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.82fr)]">
      <aside className="relative hidden min-h-svh flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
        <div className="relative z-10 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Building2 aria-hidden="true" className="size-5" />
          </span>
          <span className="font-semibold tracking-normal">Unit Offer</span>
        </div>

        <div className="relative z-10 max-w-xl py-12">
          <p className="mb-5 text-xs font-semibold uppercase text-sidebar-primary">Developer sales workspace</p>
          <h1 className="max-w-lg font-display text-5xl leading-[1.06] xl:text-6xl">
            Make every unit easy to say yes to.
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-sidebar-foreground/75">
            Accurate pricing, clear payment schedules, and a client-ready offer in one place.
          </p>

          <div className="mt-12 max-w-md border border-sidebar-border bg-sidebar-accent/70 p-5">
            <div className="flex items-center justify-between text-xs uppercase text-sidebar-foreground/70">
              <span>Sample offer</span>
              <span className="inline-flex items-center gap-1.5 text-sidebar-primary">
                <Check className="size-3.5" aria-hidden="true" /> Ready to print
              </span>
            </div>
            <div className="mt-6 flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-2xl">Northline Residences</p>
                <p className="mt-1 text-sm text-sidebar-foreground/70">Building A · Unit 07-03</p>
              </div>
              <p className="text-right text-sm text-sidebar-foreground/70">2 bedrooms<br />84 m²</p>
            </div>
            <div className="mt-5 flex items-end justify-between border-t border-sidebar-border pt-4">
              <span className="text-sm text-sidebar-foreground/70">From</span>
              <span className="font-display text-3xl">$248,000</span>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-sidebar-foreground/60">Thoughtfully prepared offers. Built for your sales team.</p>
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 top-1/4 size-80 rounded-full border border-sidebar-border/70" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-2 top-[34%] size-44 rounded-full border border-sidebar-border/50" />
      </aside>

      <section className="flex min-h-svh items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-12 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-md bg-primary text-primary-foreground">
              <Building2 className="size-5" aria-hidden="true" />
            </span>
            <span className="font-semibold">Unit Offer</span>
          </div>

          <div className="mb-8">
            <div className="mb-5 inline-flex size-11 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
              <LockKeyhole aria-hidden="true" className="size-5" />
            </div>
            <h2 className="font-display text-4xl">{mode === "signin" ? "Welcome back" : "Set up your account"}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {mode === "signin" ? "Sign in to your sales workspace." : "The first account becomes the workspace administrator. Teammates join by invitation."}
            </p>
          </div>

          <form className="space-y-4" onSubmit={submit}>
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
                required
                type="password"
                value={password}
              />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {notice ? <p role="status" className="text-sm text-primary">{notice}</p> : null}
            <Button className="h-11 w-full" disabled={busy} type="submit">
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
            </Button>
          </form>

          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <span>or continue with</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="space-y-3">
            <Button
              className="h-11 w-full justify-center border-border bg-background text-foreground hover:bg-muted"
              disabled={busy}
              onClick={() => void signInWithProvider("google")}
              type="button"
              variant="outline"
            >
              <GoogleMark />
              Continue with Google
            </Button>
            <Button
              className="h-11 w-full justify-center border-border bg-background text-foreground hover:bg-muted"
              disabled={busy}
              onClick={() => void signInWithProvider("lovable")}
              type="button"
              variant="outline"
            >
              <LovableMark />
              Continue with Lovable
            </Button>
          </div>

          <p className="mt-8 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "New to Unit Offer?" : "Already have an account?"}{" "}
            <Button
              className="h-auto px-0 font-semibold text-primary"
              disabled={busy}
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError("");
                setNotice("");
              }}
              type="button"
              variant="link"
            >
              {mode === "signin" ? "Create an account" : "Sign in"}
            </Button>
          </p>
        </div>
      </section>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" className="size-[18px]" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}
