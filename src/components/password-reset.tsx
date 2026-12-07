import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Sends the recovery email. Injectable so the panel can be tested without a network. */
export type RequestReset = (email: string) => Promise<void>;
/** Writes the new password onto the session the recovery link opened. */
export type SetPassword = (password: string) => Promise<void>;

const MIN_PASSWORD = 8;
const RESET_SENT =
  "If an account exists for that address, a reset link is on its way. Open it in this browser to choose a new password.";
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Alert({ children }: { children: string }) {
  return (
    <p
      className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      role="alert"
    >
      {children}
    </p>
  );
}

/**
 * The "forgot password" form. It reports the same thing whether or not the address
 * belongs to an account: the account owner learns the outcome from their inbox, and
 * anyone else learns nothing about who has an account here.
 */
export function PasswordResetPanel({
  onBack,
  requestReset,
}: {
  onBack: () => void;
  requestReset: RequestReset;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const address = email.trim();
    // jsdom and some browsers submit a form whose required field is empty when the
    // request comes from code rather than a click, so the guard lives here too.
    if (!EMAIL_SHAPE.test(address)) {
      setError("Enter the work email your account uses.");
      return;
    }
    setBusy(true);
    try {
      await requestReset(address);
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send that email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="password-reset-panel">
      <div className="mb-6">
        <h2 className="font-display text-3xl text-balance sm:text-4xl">Reset your password</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Enter the work email your account uses. We will send a link that lets you choose a new
          password.
        </p>
      </div>

      {sent ? (
        <div className="space-y-4">
          <p
            className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground"
            data-testid="auth-notice"
            role="status"
          >
            {RESET_SENT}
          </p>
          <Button
            className="h-11 w-full whitespace-nowrap"
            onClick={onBack}
            type="button"
            variant="outline"
          >
            Back to sign in
          </Button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className="space-y-2">
            <Label htmlFor="reset-email">Work email</Label>
            <Input
              autoComplete="email"
              id="reset-email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              type="email"
              value={email}
            />
          </div>
          {error ? <Alert>{error}</Alert> : null}
          <Button className="h-11 w-full whitespace-nowrap" disabled={busy} type="submit">
            {busy ? "Sending…" : "Send reset link"}
          </Button>
          <Button
            className="w-full whitespace-nowrap"
            onClick={onBack}
            type="button"
            variant="ghost"
          >
            Back to sign in
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * Shown when the page was opened from a recovery link. The recovery session is the
 * only thing that lets this form work, so the button stays off until both fields agree.
 */
export function SetNewPasswordPanel({
  onDone,
  setPassword,
}: {
  onDone: () => void;
  setPassword: SetPassword;
}) {
  const [password, setPasswordValue] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await setPassword(password);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not save that password.");
      setBusy(false);
    }
  }

  return (
    <div data-testid="set-password-panel">
      <div className="mb-6">
        <h2 className="font-display text-3xl text-balance sm:text-4xl">Choose a new password</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          You opened a reset link. Set the password you will use to sign in to Unit Offer Studio.
        </p>
      </div>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className="space-y-2">
          <Label htmlFor="new-password">New password</Label>
          <Input
            autoComplete="new-password"
            id="new-password"
            onChange={(event) => setPasswordValue(event.target.value)}
            placeholder={`Minimum ${MIN_PASSWORD} characters`}
            type="password"
            value={password}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            autoComplete="new-password"
            id="confirm-password"
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="Type it again"
            type="password"
            value={confirm}
          />
        </div>
        {error ? <Alert>{error}</Alert> : null}
        <Button className="h-11 w-full whitespace-nowrap" disabled={busy} type="submit">
          {busy ? "Saving…" : "Save password and continue"}
        </Button>
      </form>
    </div>
  );
}
