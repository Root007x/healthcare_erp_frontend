"use client";

import NextLink from "next/link";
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
import MuiButton, { type ButtonProps as MuiButtonProps } from "@mui/material/Button";
import MuiIconButton from "@mui/material/IconButton";
import MuiLink from "@mui/material/Link";
import Tooltip from "@mui/material/Tooltip";
import type { SxProps, Theme } from "@mui/material/styles";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "quiet-danger";
type Size = "sm" | "md" | "lg";

/** Our variants as Material buttons: filled, outlined and text. */
const look: Record<Variant, Pick<MuiButtonProps, "variant" | "color">> = {
  primary: { variant: "contained", color: "primary" },
  secondary: { variant: "outlined", color: "primary" },
  ghost: { variant: "text", color: "inherit" },
  danger: { variant: "contained", color: "error" },
  "quiet-danger": { variant: "text", color: "error" },
};

/** Compact density: 32 / 36 / 40px. */
const sizes: Record<Size, SxProps<Theme>> = {
  sm: { height: 32, px: 1.5, fontSize: "0.875rem" },
  md: { height: 36, px: 2, fontSize: "0.875rem" },
  lg: { height: 40, px: 3, fontSize: "0.95rem" },
};

const ghostSx: SxProps<Theme> = { color: "text.secondary", "&:hover": { color: "text.primary" } };
const outlinedSx: SxProps<Theme> = { borderColor: "outline.main", "&:hover": { borderColor: "primary.main" } };

/**
 * Two kinds of "can't use it": `disabled` (and `loading`) fades the button, which is
 * fine for a moment; `aria-disabled` (a disabled-with-reason button, meant to be read
 * along with its reason) keeps AA contrast instead of Material's 38% fade: muted text on
 * the high surface with a strong inset hairline, the one look for "not now", no hover.
 */
const reasonSx: SxProps<Theme> = {
  '&[aria-disabled="true"], &[aria-disabled="true"]:hover': {
    bgcolor: "surfaces.high",
    color: "text.muted",
    borderColor: "transparent",
    boxShadow: (theme) => `inset 0 0 0 1px ${theme.palette.outline.strong}`,
    cursor: "not-allowed",
  },
};

function sxList(...parts: (SxProps<Theme> | false | undefined)[]): SxProps<Theme> {
  return parts.flatMap((p) => (!p ? [] : Array.isArray(p) ? p : [p])) as SxProps<Theme>;
}

function buttonSx(variant: Variant, size: Size, sx?: SxProps<Theme>) {
  return sxList(
    sizes[size],
    variant === "ghost" && ghostSx,
    variant === "secondary" && outlinedSx,
    reasonSx,
    sx,
  );
}

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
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
  sx?: SxProps<Theme>;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, children, disabled, disabledReason, type = "button", sx, ...rest },
  ref,
) {
  if (disabledReason && !loading) {
    return (
      <ReasonButton ref={ref} reason={disabledReason} type={type} variant={variant} size={size} icon={icon} sx={sx} {...rest}>
        {children}
      </ReasonButton>
    );
  }
  return (
    <MuiButton
      ref={ref}
      type={type}
      {...look[variant]}
      disabled={disabled}
      loading={loading}
      loadingPosition={loading ? "start" : undefined}
      startIcon={icon}
      aria-busy={loading || undefined}
      sx={buttonSx(variant, size, sx)}
      {...rest}
    >
      {children}
    </MuiButton>
  );
});

const ReasonButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, "disabledReason" | "loading"> & { reason: string; variant: Variant; size: Size }
>(function ReasonButton({ reason, children, variant, size, icon, sx, disabled: _disabled, ...rest }, ref) {
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  // Swallow the click (and with it a form submit), and show the reason: on touch there
  // is no hover, and a keyboard user pressing Enter gets the same answer.
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setOpen(true);
  };
  return (
    <>
      <Tooltip
        title={reason}
        describeChild
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        enterDelay={150}
        placement="top"
      >
        <MuiButton
          ref={ref}
          {...look[variant]}
          startIcon={icon}
          disableRipple
          sx={buttonSx(variant, size, sx)}
          {...rest}
          aria-disabled="true"
          aria-describedby={[rest["aria-describedby"], reasonId].filter(Boolean).join(" ")}
          onClick={onClick}
        >
          {children}
        </MuiButton>
      </Tooltip>
      {/* Hidden but still read as the description (aria-describedby reads hidden nodes). */}
      <span id={reasonId} hidden>
        {reason}
      </span>
    </>
  );
});

export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  icon,
  children,
  sx,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "color"> & {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  sx?: SxProps<Theme>;
}) {
  return (
    <MuiButton component={NextLink} href={href} {...look[variant]} startIcon={icon} sx={buttonSx(variant, size, sx)} {...rest}>
      {children}
    </MuiButton>
  );
}

/**
 * A link inside text or a meta line ("Open the visit", the patient's name above an
 * invoice): primary with an underline, so it reads as a link without hovering. Record
 * names in table rows stay plain text (the row is the link's context).
 */
export function TextLink({
  href,
  children,
  sx,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "color"> & { href: string; sx?: SxProps<Theme> }) {
  return (
    <MuiLink
      component={NextLink}
      href={href}
      underline="always"
      sx={sxList({ textUnderlineOffset: "4px" }, sx)}
      {...rest}
    >
      {children}
    </MuiLink>
  );
}

export function IconButton({
  label,
  children,
  sx,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> & { label: string; sx?: SxProps<Theme> }) {
  const button = (
    <MuiIconButton
      type="button"
      aria-label={label}
      sx={sxList({ width: 36, height: 36, color: "text.secondary", "&:hover": { color: "text.primary" } }, sx)}
      {...rest}
    >
      {children}
    </MuiIconButton>
  );
  // MUI can't attach a tooltip to a disabled button (it gets no pointer events).
  if (rest.disabled) return button;
  return (
    <Tooltip title={label} enterDelay={400}>
      {button}
    </Tooltip>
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
    <Tooltip title={reason} describeChild enterDelay={150} placement="top">
      <span tabIndex={0} role="group" aria-describedby={reasonId} style={{ display: "inline-flex", borderRadius: 999 }}>
        {children}
        <span id={reasonId} hidden>
          {reason}
        </span>
      </span>
    </Tooltip>
  );
}
