import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, UserMinus, UserPlus, Users, UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createAgent,
  generatePassword,
  listTeam,
  resetAgentPassword,
  setAgentActive,
  type TeamList,
} from "@/lib/team";
import { SessionExpiredError } from "@/lib/workspace-write";

type Notice = { kind: "ok" | "error"; text: string } | null;

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function TeamPanel() {
  const [team, setTeam] = useState<TeamList | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => generatePassword());
  const [busy, setBusy] = useState(false);
  const [handover, setHandover] = useState<{ email: string; password: string } | null>(null);

  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [workingId, setWorkingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTeam(await listTeam());
      setNeedsSignIn(false);
    } catch (cause) {
      if (cause instanceof SessionExpiredError) {
        setNeedsSignIn(true);
      } else {
        setNotice({
          kind: "error",
          text: cause instanceof Error ? cause.message : "Could not load your team.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      await createAgent({ email: email.trim(), password, name: name.trim() });
      setHandover({ email: email.trim(), password });
      setName("");
      setEmail("");
      setPassword(generatePassword());
      await load();
    } catch (cause) {
      setNotice({
        kind: "error",
        text: cause instanceof Error ? cause.message : "That account was not created.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(userId: string) {
    setNotice(null);
    setWorkingId(userId);
    try {
      await resetAgentPassword(userId, resetPassword);
      setNotice({ kind: "ok", text: "Password changed. Give the new one to the agent." });
      setResettingId(null);
      setResetPassword("");
    } catch (cause) {
      setNotice({
        kind: "error",
        text: cause instanceof Error ? cause.message : "The password was not changed.",
      });
    } finally {
      setWorkingId(null);
    }
  }

  async function handleActive(userId: string, active: boolean, label: string) {
    if (!active && !window.confirm(`Deactivate ${label}? They will not be able to sign in.`)) {
      return;
    }
    setNotice(null);
    setWorkingId(userId);
    try {
      await setAgentActive(userId, active);
      setNotice({
        kind: "ok",
        text: active ? `${label} can sign in again.` : `${label} is deactivated.`,
      });
      await load();
    } catch (cause) {
      setNotice({
        kind: "error",
        text: cause instanceof Error ? cause.message : "That account was not changed.",
      });
    } finally {
      setWorkingId(null);
    }
  }

  if (needsSignIn) {
    return (
      <section className="space-y-3 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Users aria-hidden="true" className="size-4 text-primary" /> Team
        </h2>
        <p className="text-sm text-muted-foreground">
          Your session has expired. Sign in again to manage accounts.
        </p>
      </section>
    );
  }

  const isAdmin = team?.role === "admin";

  return (
    <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-[0_1px_2px_rgba(16,32,26,0.04)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Users aria-hidden="true" className="size-4 text-primary" /> Team
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            People who can sign in to this company. Accounts are created here; no email is sent.
          </p>
        </div>
        <span className="text-sm text-muted-foreground tabular-nums">
          {loading ? "Loading" : `${team?.members.length ?? 0} member${team?.members.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {notice ? (
        <p
          className={
            notice.kind === "error"
              ? "rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              : "rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
          }
          role={notice.kind === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}

      {handover ? (
        <div className="rounded-md border border-primary/40 bg-primary/5 px-3 py-3 text-sm">
          <p className="font-medium">Account created. Give these to the agent now.</p>
          <p className="mt-1 text-muted-foreground">
            The password is shown once and cannot be looked up later.
          </p>
          <dl className="mt-2 space-y-1 font-mono text-xs">
            <div>
              <dt className="inline text-muted-foreground">email: </dt>
              <dd className="inline">{handover.email}</dd>
            </div>
            <div>
              <dt className="inline text-muted-foreground">password: </dt>
              <dd className="inline">{handover.password}</dd>
            </div>
          </dl>
          <Button className="mt-3" onClick={() => setHandover(null)} size="sm" type="button" variant="outline">
            Done
          </Button>
        </div>
      ) : null}

      {isAdmin ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={handleCreate}>
          <div className="min-w-[160px] flex-1 space-y-1.5">
            <Label htmlFor="agent-name">Name</Label>
            <Input
              id="agent-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="Sara Adel"
              value={name}
            />
          </div>
          <div className="min-w-[200px] flex-1 space-y-1.5">
            <Label htmlFor="agent-email">Email</Label>
            <Input
              id="agent-email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="sara@company.com"
              required
              type="email"
              value={email}
            />
          </div>
          <div className="min-w-[180px] flex-1 space-y-1.5">
            <Label htmlFor="agent-password">Password</Label>
            <div className="flex gap-2">
              <Input
                id="agent-password"
                onChange={(event) => setPassword(event.target.value)}
                required
                value={password}
              />
              <Button
                aria-label="Generate a password"
                onClick={() => setPassword(generatePassword())}
                size="icon"
                type="button"
                variant="outline"
              >
                <KeyRound aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          </div>
          <Button className="whitespace-nowrap" disabled={busy} type="submit">
            {busy ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <UserPlus aria-hidden="true" className="size-4" />
            )}
            Create agent
          </Button>
        </form>
      ) : null}

      <div className="divide-y divide-border/80">
        {loading && !team ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading your team…</p>
        ) : null}
        {(team?.members ?? []).map((member) => {
          const isSelf = member.user_id === team?.you;
          const working = workingId === member.user_id;
          return (
            <div className="space-y-2 py-3.5" key={member.user_id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {member.name || member.email}
                    {isSelf ? <span className="ml-2 text-xs text-muted-foreground">(You)</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {member.email} · {member.role === "admin" ? "Administrator" : "Sales agent"} ·
                    Added {formatDate(member.created_at)}
                  </p>
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <Button
                      disabled={working}
                      onClick={() => {
                        setResettingId(resettingId === member.user_id ? null : member.user_id);
                        setResetPassword(generatePassword());
                      }}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <KeyRound aria-hidden="true" className="size-3.5" /> Reset password
                    </Button>
                    {!isSelf ? (
                      <Button
                        disabled={working}
                        onClick={() => void handleActive(member.user_id, false, member.email)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <UserMinus aria-hidden="true" className="size-3.5" /> Deactivate
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {resettingId === member.user_id ? (
                <div className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-muted/30 p-3">
                  <div className="min-w-[200px] flex-1 space-y-1.5">
                    <Label htmlFor={`reset-${member.user_id}`}>New password for {member.email}</Label>
                    <Input
                      id={`reset-${member.user_id}`}
                      onChange={(event) => setResetPassword(event.target.value)}
                      value={resetPassword}
                    />
                  </div>
                  <Button
                    disabled={working}
                    onClick={() => void handleReset(member.user_id)}
                    size="sm"
                    type="button"
                  >
                    Save password
                  </Button>
                  <Button
                    onClick={() => setResettingId(null)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {isAdmin ? (
        <p className="flex items-center gap-2 border-t border-border/80 pt-3 text-xs text-muted-foreground">
          <UserCheck aria-hidden="true" className="size-3.5" />
          A deactivated account cannot sign in; its records stay in the company.
        </p>
      ) : null}
    </section>
  );
}
