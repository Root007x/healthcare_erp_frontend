"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import Box from "@mui/material/Box";
import MuiDialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MuiIconButton from "@mui/material/IconButton";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import CloseRounded from "@mui/icons-material/CloseRounded";
import { Button } from "./button";
import { Field, FormError, Textarea, fieldAria } from "./form";

const widths = { sm: 448, md: 512, lg: 672, xl: 896 } as const;

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissable = true,
  confirmDiscard,
  returnFocusTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** False while a write is in flight, so Escape can't hide its outcome. */
  dismissable?: boolean;
  /**
   * Ask "Discard what you've entered?" before Escape, an overlay click or the close
   * button throws away typed work. Pass the form's dirty flag; a string replaces the
   * default explanation. Your own Cancel button still closes at once.
   */
  confirmDiscard?: boolean | string;
  /**
   * Where focus goes on close when the element that opened the dialog is gone (a row
   * action whose row changed, a menu item). Without it, focus returns to the opener.
   */
  returnFocusTo?: () => HTMLElement | null;
}) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const titleId = useId();
  const descId = useId();
  const [asking, setAsking] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const askedFromRef = useRef<HTMLElement | null>(null);
  const openRef = useRef(open);
  const returnRef = useRef(returnFocusTo);

  // Remember who opened it, once, as it opens: a layout effect runs before MUI's focus
  // trap moves focus in. Later renders while open (a button turning to "loading", focus
  // briefly on the page body) must not replace the opener.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    openRef.current = open;
    // Keep the caller's last `returnFocusTo` from while it was open: callers often clear
    // the state it reads as they close the dialog.
    if (open) returnRef.current = returnFocusTo;
    if (open && !wasOpen.current) {
      const active = document.activeElement;
      openerRef.current =
        active instanceof HTMLElement && active !== document.body && !active.closest(".MuiDialog-root") ? active : null;
    }
  });

  // Focus goes back by hand as the dialog closes (not after its fade, so callers that move
  // focus on after a confirmed action aren't overtaken): to the opener while it's still on
  // the page, else to `returnFocusTo`, else the browser keeps it.
  const restoreFocus = () => {
    const opener = openerRef.current;
    const target = opener && opener.isConnected ? opener : (returnRef.current?.() ?? null);
    target?.focus();
  };
  useEffect(() => {
    if (wasOpen.current && !open) restoreFocus();
    wasOpen.current = open;
  }, [open]);
  // Many callers unmount the dialog instead of closing it ({open && <XDialog />}): restore
  // on unmount too.
  useEffect(() => {
    return () => {
      if (openRef.current) setTimeout(restoreFocus, 0);
    };
  }, []);

  const requestClose = () => {
    if (!dismissable) return;
    if (confirmDiscard) {
      askedFromRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setAsking(true);
    } else onOpenChange(false);
  };

  const onClose = (event: SyntheticEvent | object, reason: "backdropClick" | "escapeKeyDown") => {
    if (reason === "escapeKeyDown") {
      // Escape in an open combobox closes its list, not the dialog.
      const t = (event as SyntheticEvent).target;
      if (t instanceof HTMLElement && t.getAttribute("aria-expanded") === "true") return;
    }
    requestClose();
  };

  return (
    <>
      <MuiDialog
        open={open}
        onClose={onClose}
        fullScreen={phone}
        fullWidth
        maxWidth={false}
        disableRestoreFocus
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        slotProps={{ paper: { sx: { maxWidth: phone ? undefined : widths[size], m: phone ? 0 : 2 } } }}
      >
        {/*
          React sends events from a portal up the component tree, not the page: a dialog
          opened from inside a form (opening a cash shift from the payment dialog) would
          submit that form too, and its Enter handling would swallow the dialog's. Submit
          and Enter stop here; Escape still reaches MUI's own handler.
        */}
        <Box
          sx={{ display: "contents" }}
          onSubmit={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.stopPropagation();
          }}
        >
        {/* Not DialogTitle: it copies the dialog's aria-labelledby id onto itself. */}
        <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, px: 3, pt: 2.5, pb: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            <Box component="h2" id={titleId} sx={{ m: 0, typography: "h2" }}>
              {title}
            </Box>
            {description && (
              <Box id={descId} sx={{ mt: 0.25, typography: "body2", color: "text.secondary" }}>
                {description}
              </Box>
            )}
          </Box>
          {dismissable && (
            <MuiIconButton onClick={requestClose} aria-label="Close" sx={{ mr: -1, mt: -0.5, color: "text.muted" }}>
              <CloseRounded fontSize="small" aria-hidden />
            </MuiIconButton>
          )}
        </Box>
        <DialogContent dividers sx={{ px: 3, py: 2 }}>
          {children}
        </DialogContent>
        {footer && <DialogActions sx={{ px: 3, py: 1.5, flexWrap: "wrap", gap: 1, "& > :not(style) ~ :not(style)": { ml: 0 } }}>{footer}</DialogActions>}
        </Box>
      </MuiDialog>
      <DiscardPrompt
        open={asking}
        message={typeof confirmDiscard === "string" ? confirmDiscard : undefined}
        onKeep={() => setAsking(false)}
        onDiscard={() => {
          setAsking(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}

/**
 * The second question before typed work is thrown away. Focus starts on "Keep editing";
 * on "Keep editing" MUI returns it to the field the person was in.
 */
function DiscardPrompt({
  open,
  message,
  onKeep,
  onDiscard,
}: {
  open: boolean;
  message?: string;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  return (
    <MuiDialog
      open={open}
      onClose={onKeep}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      slotProps={{ paper: { sx: { maxWidth: 384, m: 2 } } }}
    >
      <DialogTitle sx={{ px: 3, pt: 2.5, pb: 0.5 }}>
        Discard what you&apos;ve entered?
      </DialogTitle>
      <DialogContent sx={{ px: 3, pb: 1 }}>
        <Box id={descId} sx={{ typography: "body2", color: "text.secondary" }}>
          {message ?? "Nothing here has been saved yet. Closing throws it away."}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, "& > :not(style) ~ :not(style)": { ml: 0 } }}>
        <Button variant="secondary" onClick={onKeep} autoFocus>
          Keep editing
        </Button>
        <Button variant="danger" onClick={onDiscard}>
          Discard
        </Button>
      </DialogActions>
    </MuiDialog>
  );
}

/** The consequence of a confirm: what will happen, to whom, and whether it can be undone. */
function Consequence({ children }: { children: ReactNode }) {
  return <Box sx={{ typography: "body2", color: "text.primary" }}>{children}</Box>;
}

/**
 * Confirm an action that needs a reason (cancel, void, refund, amendment...): 3 to 500
 * characters (guide 8). `onConfirm` rejects with the API error, which is shown in place.
 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  consequence,
  label = "Reason",
  confirmLabel,
  cancelLabel = "Go back",
  tone = "danger",
  onConfirm,
  returnFocusTo,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** What happens, to whom, and whether it can be undone. First thing in the body, in ink. */
  consequence?: ReactNode;
  label?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  onConfirm: (reason: string) => Promise<unknown>;
  returnFocusTo?: () => HTMLElement | null;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [touched, setTouched] = useState(false);
  const trimmed = reason.trim();
  const invalid = trimmed.length < 3 ? "Give a reason of at least 3 characters." : trimmed.length > 500 ? "Keep it under 500 characters." : null;

  const close = (o: boolean) => {
    if (!o) {
      setReason("");
      setError(null);
      setTouched(false);
    }
    onOpenChange(o);
  };

  const submit = async () => {
    setTouched(true);
    if (invalid) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(trimmed);
      close(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={title}
      description={description}
      size="sm"
      dismissable={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={submit} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        {consequence && <Consequence>{consequence}</Consequence>}
        {children}
        <FormError error={error} />
        <Field label={label} htmlFor="reason-text" error={touched && invalid ? invalid : undefined} hint="3 to 500 characters." required>
          <Textarea
            {...fieldAria("reason-text", touched && invalid ? invalid : undefined, true)}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            maxLength={500}
            rows={3}
            autoFocus
          />
        </Field>
      </Box>
    </Dialog>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  consequence,
  children,
  confirmLabel,
  cancelLabel = "Go back",
  tone = "primary",
  onConfirm,
  returnFocusTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Under the title, e.g. `<PatientIdentity size="sm" />`. */
  description?: ReactNode;
  /** What happens, to whom, and whether it can be undone. First thing in the body, in ink. */
  consequence?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  onConfirm: () => Promise<unknown>;
  returnFocusTo?: () => HTMLElement | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const close = (o: boolean) => {
    if (!o) setError(null);
    onOpenChange(o);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={title}
      description={description}
      size="sm"
      dismissable={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                close(false);
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, typography: "body2", color: "text.secondary" }}>
        {consequence && <Consequence>{consequence}</Consequence>}
        <FormError error={error} />
        {children}
      </Box>
    </Dialog>
  );
}
