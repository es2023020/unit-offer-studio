import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";

type ToastKind = "error" | "success";

function Toast({
  kind,
  message,
  onDismiss,
}: {
  kind: ToastKind;
  message: string;
  onDismiss: () => void;
}) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (kind !== "success") return;
    const timer = window.setTimeout(() => dismissRef.current(), 6000);
    return () => window.clearTimeout(timer);
  }, [kind, message]);

  const isError = kind === "error";

  return (
    <div
      className={`animate-in fade-in slide-in-from-bottom-1 pointer-events-auto flex w-full items-start gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg duration-200 sm:max-w-sm ${
        isError ? "border-destructive/40" : "border-primary/30"
      }`}
      role={isError ? "alert" : "status"}
    >
      {isError ? (
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
      ) : (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
      )}
      <p className={`min-w-0 flex-1 ${isError ? "text-destructive" : "text-foreground"}`}>
        {message}
      </p>
      <button
        aria-label="Dismiss"
        className="-mr-1 -mt-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={() => dismissRef.current()}
        type="button"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

export function Toasts({
  error,
  notice,
  onClearError,
  onClearNotice,
}: {
  error?: string;
  notice?: string;
  onClearError: () => void;
  onClearNotice: () => void;
}) {
  if (!error && !notice) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end">
      {error ? <Toast key="error" kind="error" message={error} onDismiss={onClearError} /> : null}
      {notice ? (
        <Toast key="notice" kind="success" message={notice} onDismiss={onClearNotice} />
      ) : null}
    </div>
  );
}
