"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Copy, Info, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import { cn } from "@/lib/cn";

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-5 animate-[spin_0.8s_linear_infinite]", className)}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** The X-Request-ID in full (people read it out to IT), with a copy button. */
export function RequestRef({ id }: { id: string | null | undefined }) {
  if (!id) return null;
  return (
    <p className="mt-1 flex items-start gap-1 text-xs text-ink-2">
      <span className="shrink-0">Reference</span>
      <span className="ident min-w-0 !whitespace-normal break-all">{id}</span>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(id).then(() => toast("Reference copied"));
        }}
        className="-my-1 inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-alert/10 hover:text-ink"
        aria-label="Copy reference"
        title="Copy reference"
      >
        <Copy className="size-3.5" aria-hidden />
      </button>
    </p>
  );
}

/**
 * An error toast for a failed action: the server's sentence and the full request
 * reference, kept on screen longer than a success (10 s) with a close button.
 */
export function apiErrorToast(err: unknown, fallback = "Something went wrong.") {
  if (isApiError(err)) {
    toast.error(err.detail, {
      description: err.requestId ? `Reference ${err.requestId}` : undefined,
      duration: 10_000,
    });
  } else {
    toast.error(err instanceof Error && err.message ? err.message : fallback, { duration: 10_000 });
  }
}

/**
 * Shows an API failure: its sentence, the request reference, and an optional retry.
 * `error` may also be the sentence itself (a string the server sent), and `children`
 * go under it (a link that helps, such as opening the clashing record).
 */
export function ErrorNotice({
  error,
  onRetry,
  className,
  compact,
  children,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
  children?: ReactNode;
}) {
  if (!error) return null;
  const detail = isApiError(error)
    ? error.detail
    : typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "Something went wrong.";
  const requestId = isApiError(error) ? error.requestId : null;
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2.5 rounded-md border border-alert/30 bg-alert-soft text-ink",
        compact ? "px-3 py-2 text-sm" : "px-4 py-3",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-alert" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{detail}</p>
        <RequestRef id={requestId} />
        {children}
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-sm font-semibold text-alert hover:bg-alert/10"
        >
          <RotateCw className="size-3.5" aria-hidden /> Retry
        </button>
      )}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  className,
  action,
  live,
}: {
  tone?: "info" | "caution" | "alert" | "calm";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
  /**
   * Announce it when it appears or changes: "polite" (role="status") for outcomes the
   * person should hear, "assertive" (role="alert") when they must act before going on,
   * e.g. a write that may or may not have gone through. Render the Notice once and
   * change its content, so the live region exists before the message does.
   */
  live?: "polite" | "assertive";
}) {
  const tones = {
    info: "border-rule bg-paper text-ink",
    caution: "border-caution/30 bg-caution-soft text-ink",
    alert: "border-alert/30 bg-alert-soft text-ink",
    calm: "border-calm/25 bg-calm-soft text-ink",
  } as const;
  const iconTone = { info: "text-ink-2", caution: "text-caution", alert: "text-alert", calm: "text-calm" }[tone];
  const Icon = tone === "info" || tone === "calm" ? Info : AlertTriangle;
  const role = live === "assertive" ? "alert" : live === "polite" ? "status" : undefined;
  // A live Notice with nothing to say yet keeps its (invisible) region in the page.
  if (live && !title && !children) return <div role={role} className="sr-only" />;
  // control (#858F8A) is under 3:1 on the soft fills (2.85 to 2.99): a secondary button or
  // field inside a Notice takes the ink-3 boundary instead (4.79 or more).
  return (
    <div
      role={role}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-4 py-3 text-sm [&_.border-control]:border-ink-3",
        tones[tone],
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", iconTone)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5", "text-ink-2")}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  titleAs: Title = "p",
  children,
  action,
  className,
}: {
  title: ReactNode;
  /** The title's element. A whole-page state (no access, not found) passes "h1". */
  titleAs?: "p" | "h1" | "h2" | "h3";
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("px-6 py-12 text-center", className)}>
      <Title className="text-base font-semibold text-ink">{title}</Title>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function LoadingBlock({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center gap-2 py-12 text-sm text-ink-3", className)} role="status">
      <Spinner className="size-4" />
      {label}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-paper-2", className)} aria-hidden />;
}
