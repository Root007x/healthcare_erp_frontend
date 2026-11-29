"use client";

import Link from "next/link";
import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { Tooltip } from "radix-ui";
import { cn } from "@/lib/cn";
import { Spinner } from "./feedback";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "quiet-danger";
type Size = "sm" | "md" | "lg";

/**
 * Two kinds of "can't use it": `disabled` (and `loading`) fades the button, which is
 * fine for a moment; `aria-disabled` (a disabled-with-reason button, meant to be read
 * along with its reason) uses tokens instead of opacity, so its label stays legible:
 * every variant becomes ink-3 on paper-2 (4.75:1), the one look for "not now".
 */
const base =
  "inline-flex items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap select-none " +
  "transition-colors duration-150 disabled:opacity-55 disabled:pointer-events-none " +
  "aria-disabled:cursor-not-allowed";

/** Filled buttons under aria-disabled: a quiet paper-2 block with a hairline, no hover. */
const filledReason =
  "aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:ring-1 aria-disabled:ring-inset " +
  "aria-disabled:ring-rule-strong aria-disabled:hover:bg-paper-2 aria-disabled:active:bg-paper-2";

/** Hover colours are reset under aria-disabled, so a disabled-with-reason button doesn't react. */
const variants: Record<Variant, string> = {
  primary: `bg-scrub text-white hover:bg-scrub-hover active:bg-scrub-ink ${filledReason}`,
  secondary:
    "bg-surface text-ink border border-control hover:border-ink-3 hover:bg-paper active:bg-paper-2 " +
    "aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:border-rule-strong " +
    "aria-disabled:hover:border-rule-strong aria-disabled:hover:bg-paper-2 aria-disabled:active:bg-paper-2",
  ghost:
    "text-ink-2 hover:text-ink hover:bg-paper-2 aria-disabled:bg-paper-2 aria-disabled:text-ink-3 " +
    "aria-disabled:hover:text-ink-3",
  danger: `bg-alert text-white hover:bg-alert-hover ${filledReason}`,
  "quiet-danger": "text-alert hover:bg-alert-soft aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:hover:bg-paper-2",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-2.5 text-sm",
  md: "h-10 px-3.5 text-sm",
  lg: "h-12 px-5 text-base",
};

export function buttonClass(variant: Variant = "secondary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  /**
   * Why the button can't be used right now (guide 5.2). When set, the button is
   * disabled but stays focusable (`aria-disabled`), clicks do nothing, the reason is its
   * accessible description, and a tooltip shows it on hover, focus, click or tap.
   * Takes precedence over `disabled`; `loading` still wins.
   */
  disabledReason?: string | null;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, disabledReason, type = "button", ...rest },
  ref,
) {
  if (disabledReason && !loading) {
    return (
      <ReasonButton
        ref={ref}
        reason={disabledReason}
        type={type}
        className={buttonClass(variant, size, className)}
        {...rest}
      >
        {icon}
        {children}
      </ReasonButton>
    );
  }
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  );
});

const ReasonButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { reason: string }
>(function ReasonButton({ reason, children, ...rest }, ref) {
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  // Swallow the click (and with it a form submit), and show the reason: on touch there
  // is no hover, and a keyboard user pressing Enter gets the same answer.
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setOpen(true);
  };
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger asChild>
          <button
            ref={ref}
            {...rest}
            aria-disabled="true"
            aria-describedby={[rest["aria-describedby"], reasonId].filter(Boolean).join(" ")}
            onClick={onClick}
          >
            {children}
          </button>
        </Tooltip.Trigger>
        {/* Hidden but still read as the description (aria-describedby reads hidden nodes). */}
        <span id={reasonId} hidden>
          {reason}
        </span>
        <Tooltip.Portal>
          <Tooltip.Content
            side="top"
            sideOffset={6}
            aria-hidden
            className="z-50 max-w-72 rounded-md bg-ink px-2.5 py-1.5 text-xs text-white shadow-pop"
          >
            {reason}
            <Tooltip.Arrow className="fill-ink" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
});

export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  icon,
  className,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}

/**
 * A link inside text or a meta line ("Open the visit", the patient's name above an
 * invoice): scrub with an underline, so it reads as a link without hovering. Record
 * names in table rows stay plain ink (the row is the link's context).
 */
export function TextLink({
  href,
  className,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "text-scrub underline decoration-scrub/40 underline-offset-4 hover:decoration-scrub",
        className,
      )}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink transition-colors",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * A control the user can't use right now, with the reason (guide 5.2: hide what they
 * can never do, disable with a reason what they can't do now). Passes the reason to a
 * child `Button` as `disabledReason`; prefer that prop in new code.
 */
export function WithReason({ reason, children }: { reason?: string | null; children: ReactNode }) {
  if (!reason) return <>{children}</>;
  const only = Children.count(children) === 1 ? Children.toArray(children)[0] : null;
  if (isValidElement(only) && only.type === Button) {
    return cloneElement(only as ReactElement<ButtonProps>, { disabledReason: reason });
  }
  // Anything else: a focusable, described wrapper (the old behaviour).
  return <ReasonWrapper reason={reason}>{children}</ReasonWrapper>;
}

function ReasonWrapper({ reason, children }: { reason: string; children: ReactNode }) {
  const reasonId = useId();
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span tabIndex={0} role="group" aria-describedby={reasonId} className="inline-flex rounded-md">
            {children}
            <span id={reasonId} hidden>
              {reason}
            </span>
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="top"
            sideOffset={6}
            aria-hidden
            className="z-50 max-w-72 rounded-md bg-ink px-2.5 py-1.5 text-xs text-white shadow-pop"
          >
            {reason}
            <Tooltip.Arrow className="fill-ink" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
