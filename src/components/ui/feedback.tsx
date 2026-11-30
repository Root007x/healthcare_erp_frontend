"use client";

import type { ReactNode } from "react";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import MuiButton from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import MuiIconButton from "@mui/material/IconButton";
import MuiSkeleton from "@mui/material/Skeleton";
import type { SxProps, Theme } from "@mui/material/styles";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import { visuallyHidden } from "@/theme/visuallyHidden";

type Sx = { sx?: SxProps<Theme> };
const list = (sx?: SxProps<Theme>) => (Array.isArray(sx) ? sx : sx ? [sx] : []);

/**
 * A small indeterminate spinner in the current text colour, 20px unless the caller sizes
 * it (`className="size-4"`, or `sx={{ width: 16, height: 16 }}`).
 */
export function Spinner({ className, sx }: { className?: string } & Sx) {
  return (
    <Box
      component="span"
      className={className}
      aria-hidden="true"
      sx={[{ display: "inline-flex", flexShrink: 0, width: 20, height: 20 }, ...list(sx)]}
    >
      <CircularProgress size="100%" color="inherit" thickness={5} />
    </Box>
  );
}

/** The X-Request-ID in full (people read it out to IT), with a copy button. */
export function RequestRef({ id }: { id: string | null | undefined }) {
  if (!id) return null;
  return (
    <Box component="p" sx={{ m: 0, mt: 0.5, display: "flex", alignItems: "flex-start", gap: 0.5, typography: "caption", color: "text.secondary" }}>
      <Box component="span" sx={{ flexShrink: 0 }}>
        Reference
      </Box>
      <Box component="span" sx={{ typography: "mono", whiteSpace: "normal", minWidth: 0, wordBreak: "break-all" }}>
        {id}
      </Box>
      <MuiIconButton
        size="small"
        onClick={() => {
          void navigator.clipboard?.writeText(id).then(() => toast("Reference copied"));
        }}
        sx={{ my: -0.75, p: 0.5, color: "text.muted", "&:hover": { color: "text.primary" } }}
        aria-label="Copy reference"
        title="Copy reference"
      >
        <ContentCopyRounded sx={{ fontSize: 14 }} aria-hidden />
      </MuiIconButton>
    </Box>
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

type NoticeTone = "info" | "caution" | "alert" | "calm";

/**
 * Notice colours: a tinted container fill, text in the body colour, the icon in the
 * tone. Bordered controls on a tinted fill take the muted boundary (4.5:1 or more): the
 * normal outline is under 3:1 there.
 */
function noticeSx(tone: NoticeTone, compact?: boolean): SxProps<Theme> {
  const fill = { info: "background.default", caution: "warning.container", alert: "error.container", calm: "info.container" }[tone];
  const icon = { info: "text.secondary", caution: "warning.main", alert: "error.main", calm: "info.main" }[tone];
  return {
    bgcolor: fill,
    color: "text.primary",
    border: 1,
    borderColor: tone === "info" ? "divider" : "transparent",
    borderRadius: "12px",
    alignItems: "flex-start",
    px: compact ? 1.5 : 2,
    py: compact ? 0.25 : 0.75,
    typography: "body2",
    "& .MuiAlert-icon": { color: icon, mr: 1.25, py: "9px", opacity: 1 },
    "& .MuiAlert-message": { minWidth: 0, flex: 1, py: "8px" },
    "& .MuiAlert-action": { pt: 0.5, mr: -0.5 },
    "& .MuiOutlinedInput-notchedOutline, & .MuiButton-outlined": { borderColor: "text.muted" },
  };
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
  sx,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
  children?: ReactNode;
} & Sx) {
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
    <Alert
      role="alert"
      severity="error"
      icon={<WarningAmberRounded fontSize="small" />}
      className={className}
      sx={[noticeSx("alert", compact), ...list(sx)]}
      action={
        onRetry ? (
          <MuiButton size="small" color="error" onClick={onRetry} startIcon={<RefreshRounded fontSize="small" />}>
            Retry
          </MuiButton>
        ) : undefined
      }
    >
      <Box component="p" sx={{ m: 0, fontWeight: 500 }}>
        {detail}
      </Box>
      <RequestRef id={requestId} />
      {children}
    </Alert>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  className,
  action,
  live,
  sx,
}: {
  tone?: NoticeTone;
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
} & Sx) {
  const role = live === "assertive" ? "alert" : live === "polite" ? "status" : undefined;
  const Icon = tone === "info" || tone === "calm" ? InfoOutlined : WarningAmberRounded;
  const empty = !title && !children;
  const alert = empty ? null : (
    <Alert
      // MUI's Alert is role="alert" by default: a quiet notice is a note, and inside a live
      // region the region speaks, not the Alert.
      role={live ? "none" : "note"}
      icon={<Icon fontSize="small" />}
      className={live ? undefined : className}
      sx={live ? noticeSx(tone) : [noticeSx(tone), ...list(sx)]}
      action={action}
    >
      {title && (
        <AlertTitle component="p" sx={{ m: 0, typography: "body2", fontWeight: 500 }}>
          {title}
        </AlertTitle>
      )}
      {children && <Box sx={{ mt: title ? 0.25 : 0, color: "text.secondary" }}>{children}</Box>}
    </Alert>
  );
  if (!live) return alert;
  // A live Notice is one region that stays in the page while its message comes and goes:
  // the same element in both states, so the change is announced.
  return (
    <Box role={role} className={empty ? undefined : className} sx={empty ? visuallyHidden : list(sx)}>
      {alert}
    </Box>
  );
}

export function EmptyState({
  title,
  titleAs: Title = "p",
  children,
  action,
  className,
  sx,
}: {
  title: ReactNode;
  /** The title's element. A whole-page state (no access, not found) passes "h1". */
  titleAs?: "p" | "h1" | "h2" | "h3";
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
} & Sx) {
  return (
    <Box className={className} sx={[{ px: 3, py: 6, textAlign: "center" }, ...list(sx)]}>
      <Box component={Title} sx={{ m: 0, typography: "body1", fontWeight: 500, color: "text.primary" }}>
        {title}
      </Box>
      {children && (
        <Box component="p" sx={{ mx: "auto", mt: 0.5, mb: 0, maxWidth: 448, typography: "body2", color: "text.secondary" }}>
          {children}
        </Box>
      )}
      {action && <Box sx={{ mt: 2, display: "flex", justifyContent: "center" }}>{action}</Box>}
    </Box>
  );
}

export function LoadingBlock({ label = "Loading", className, sx }: { label?: string; className?: string } & Sx) {
  return (
    <Box
      className={className}
      role="status"
      sx={[{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1, py: 6, typography: "body2", color: "text.muted" }, ...list(sx)]}
    >
      <Spinner sx={{ width: 16, height: 16 }} />
      {label}
    </Box>
  );
}

/** A placeholder block; size it with className (`h-4 w-32`) or sx. */
export function Skeleton({ className, sx }: { className?: string } & Sx) {
  return (
    <MuiSkeleton
      variant="rounded"
      animation="pulse"
      className={className}
      sx={[{ bgcolor: "surfaces.high", transform: "none" }, ...list(sx)]}
      aria-hidden
    />
  );
}
