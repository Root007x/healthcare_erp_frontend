"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertDialog as AD, Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Field, FormError, Textarea, fieldAria } from "./form";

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
  const widths = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };
  const [asking, setAsking] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const askedFromRef = useRef<HTMLElement | null>(null);

  const requestClose = () => {
    if (!dismissable) return;
    if (confirmDiscard) {
      askedFromRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setAsking(true);
    } else onOpenChange(false);
  };

  return (
    <D.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : requestClose())}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/35" />
        <D.Content
          className={cn(
            "fixed left-1/2 top-[6vh] z-50 flex max-h-[88vh] w-[calc(100vw-2rem)] -translate-x-1/2 flex-col",
            "rounded-lg border border-rule bg-surface shadow-pop focus:outline-none",
            widths[size],
          )}
          // Without a description, say so explicitly rather than repeating the title.
          {...(description ? {} : { "aria-describedby": undefined })}
          ref={contentRef}
          onOpenAutoFocus={() => {
            // Remember who opened it (ignore a second call from inside, in Strict Mode).
            const active = document.activeElement;
            if (active instanceof HTMLElement && !contentRef.current?.contains(active)) openerRef.current = active;
          }}
          onCloseAutoFocus={(e) => {
            // Return focus ourselves: to the opener while it's still on the page, else
            // to `returnFocusTo`, else let the browser have it.
            const opener = openerRef.current;
            const target = opener && opener.isConnected ? opener : (returnFocusTo?.() ?? null);
            if (target) {
              e.preventDefault();
              target.focus();
            }
          }}
          onPointerDownOutside={(e) => !dismissable && e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (!dismissable) return e.preventDefault();
            // Escape in an open combobox closes its list, not the dialog.
            const t = e.target;
            if (t instanceof HTMLElement && t.getAttribute("aria-expanded") === "true") e.preventDefault();
          }}
        >
          <div className="flex items-start justify-between gap-4 border-b border-rule px-5 pb-3 pt-4">
            <div className="min-w-0">
              <D.Title className="text-lg font-semibold text-ink">{title}</D.Title>
              {description && <D.Description className="mt-0.5 text-sm text-ink-2">{description}</D.Description>}
            </div>
            {dismissable && (
              <D.Close
                className="-mr-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink"
                aria-label="Close"
              >
                <X className="size-4" aria-hidden />
              </D.Close>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-rule px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
      <DiscardPrompt
        open={asking}
        message={typeof confirmDiscard === "string" ? confirmDiscard : undefined}
        returnTo={askedFromRef}
        onKeep={() => setAsking(false)}
        onDiscard={() => {
          setAsking(false);
          onOpenChange(false);
        }}
      />
    </D.Root>
  );
}

/** The second question before typed work is thrown away. Focus starts on "Keep editing". */
function DiscardPrompt({
  open,
  message,
  returnTo,
  onKeep,
  onDiscard,
}: {
  open: boolean;
  message?: string;
  /** The field the person was in, to go back to on "Keep editing". */
  returnTo: RefObject<HTMLElement | null>;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  return (
    <AD.Root open={open} onOpenChange={(o) => !o && onKeep()}>
      <AD.Portal>
        <AD.Overlay className="fixed inset-0 z-50 bg-ink/20" />
        <AD.Content
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const el = returnTo.current;
            if (el?.isConnected) el.focus();
          }}
          className="fixed left-1/2 top-[18vh] z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 rounded-lg border border-rule bg-surface p-5 shadow-pop focus:outline-none">
          <AD.Title className="text-lg font-semibold text-ink">Discard what you&apos;ve entered?</AD.Title>
          <AD.Description className="mt-1 text-sm text-ink-2">
            {message ?? "Nothing here has been saved yet. Closing throws it away."}
          </AD.Description>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <AD.Cancel asChild>
              <Button variant="secondary">Keep editing</Button>
            </AD.Cancel>
            <AD.Action asChild>
              <Button variant="danger" onClick={onDiscard}>
                Discard
              </Button>
            </AD.Action>
          </div>
        </AD.Content>
      </AD.Portal>
    </AD.Root>
  );
}

/** The consequence of a confirm: what will happen, to whom, and whether it can be undone. */
function Consequence({ children }: { children: ReactNode }) {
  return <div className="text-sm text-ink">{children}</div>;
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
      <div className="space-y-3">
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
      </div>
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
      <div className="space-y-3 text-sm text-ink-2">
        {consequence && <Consequence>{consequence}</Consequence>}
        <FormError error={error} />
        {children}
      </div>
    </Dialog>
  );
}
