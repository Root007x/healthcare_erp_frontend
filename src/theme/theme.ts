"use client";

import { createTheme, alpha } from "@mui/material/styles";
import { tokens as t } from "./tokens";

export const fontSans = '"Roboto", system-ui, -apple-system, "Segoe UI", sans-serif';
export const fontMono = '"Roboto Mono", ui-monospace, SFMono-Regular, monospace';

const tabular = { fontVariantNumeric: "tabular-nums" } as const;

/**
 * The Material theme. Compact density (owner's decision): every field, select and
 * button defaults to `size="small"`. Colours come only from ./tokens, whose contrast
 * `npm run check:contrast` checks. Breakpoints match Tailwind's while both systems are
 * in use (sm 640, md 768, lg 1024, xl 1280), so layouts switch at the same widths.
 */
export const theme = createTheme({
  cssVariables: true,
  breakpoints: { values: { xs: 0, sm: 640, md: 768, lg: 1024, xl: 1280 } },
  shape: { borderRadius: 12 },
  palette: {
    mode: "light",
    primary: {
      main: t.primary,
      dark: t.primaryHover,
      light: t.primaryContainer,
      contrastText: t.onPrimary,
      container: t.primaryContainer,
      onContainer: t.onPrimaryContainer,
    },
    secondary: { main: t.secondary, contrastText: t.onSecondary },
    error: {
      main: t.error,
      dark: t.errorHover,
      light: t.errorContainer,
      contrastText: t.onError,
      container: t.errorContainer,
      onContainer: t.error,
    },
    warning: {
      main: t.warning,
      light: t.warningContainer,
      contrastText: t.onWarning,
      container: t.warningContainer,
      onContainer: t.warning,
    },
    info: {
      main: t.info,
      light: t.infoContainer,
      contrastText: t.onInfo,
      container: t.infoContainer,
      onContainer: t.info,
    },
    success: {
      main: t.primary,
      dark: t.primaryHover,
      light: t.primaryContainer,
      contrastText: t.onPrimary,
      container: t.primaryContainer,
      onContainer: t.onPrimaryContainer,
    },
    marker: { main: t.marker, container: t.markerContainer, ink: t.markerInk },
    surfaces: {
      low: t.surfaceContainerLow,
      container: t.surfaceContainer,
      high: t.surfaceContainerHigh,
      inverse: t.inverseSurface,
      onInverse: t.inverseOnSurface,
    },
    outline: { main: t.outline, variant: t.outlineVariant, strong: t.outlineStrong },
    text: {
      primary: t.onSurface,
      secondary: t.onSurfaceVariant,
      muted: t.onSurfaceMuted,
      disabled: alpha(t.onSurface, 0.38),
    },
    divider: t.outlineVariant,
    background: { default: t.background, paper: t.surface },
    action: {
      hover: alpha(t.onSurface, 0.06),
      selected: alpha(t.primary, 0.12),
      focus: alpha(t.primary, 0.12),
    },
  },
  typography: {
    fontFamily: fontSans,
    htmlFontSize: 16,
    fontSize: 14,
    fontWeightRegular: 400,
    fontWeightMedium: 500,
    fontWeightBold: 600,
    // Page title (one per page).
    h1: { fontSize: "1.75rem", lineHeight: "2.2rem", fontWeight: 500, letterSpacing: "-0.01em" },
    // Section and dialog titles.
    h2: { fontSize: "1.125rem", lineHeight: "1.5rem", fontWeight: 500, letterSpacing: 0 },
    h3: { fontSize: "1rem", lineHeight: "1.4rem", fontWeight: 500, letterSpacing: 0 },
    h4: { fontSize: "0.95rem", lineHeight: "1.4rem", fontWeight: 500, letterSpacing: 0 },
    h5: { fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, letterSpacing: 0 },
    h6: { fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, letterSpacing: 0 },
    // The patient a screen is about; totals.
    subtitle1: { fontSize: "1.35rem", lineHeight: "1.8rem", fontWeight: 500, letterSpacing: 0 },
    subtitle2: { fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, letterSpacing: 0 },
    body1: { fontSize: "0.95rem", lineHeight: "1.45rem", letterSpacing: 0 },
    body2: { fontSize: "0.875rem", lineHeight: "1.3rem", letterSpacing: 0 },
    caption: { fontSize: "0.78rem", lineHeight: "1.1rem", letterSpacing: "0.01em" },
    overline: { fontSize: "0.78rem", lineHeight: "1.1rem", textTransform: "none", letterSpacing: 0 },
    button: { fontSize: "0.875rem", lineHeight: "1.25rem", fontWeight: 500, textTransform: "none", letterSpacing: "0.01em" },
    // The queue's numerals: the product's one bold element.
    numeral: { fontSize: "2.25rem", lineHeight: 1, fontWeight: 800, ...tabular },
    numeralNow: { fontSize: "3.75rem", lineHeight: 1, fontWeight: 800, ...tabular },
    // Identifiers: P-000123, INV-000042, batch numbers, ICD-10 codes, request ids.
    mono: { fontFamily: fontMono, fontSize: "0.92em", letterSpacing: 0, whiteSpace: "nowrap" },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: {
          colorScheme: "light",
          WebkitTextSizeAdjust: "100%",
          // Keep focused fields clear of the sticky app bar when tabbing backwards.
          // StickyActionBar sets scroll-padding-bottom while it is on screen.
          scrollPaddingTop: "4.5rem",
        },
        body: { fontFeatureSettings: '"kern"' },
        // The base Tailwind's preflight gave the screens they were designed on, kept now
        // that it is gone: no default margins, padding or borders, links and form
        // controls inherit text, lists unstyled. MUI components style themselves with
        // classes, which win over these element rules.
        "*, ::before, ::after": { margin: 0, padding: 0, borderWidth: 0, borderStyle: "solid" },
        "h1, h2, h3, h4, h5, h6": { fontSize: "inherit", fontWeight: "inherit" },
        "ul, ol, menu": { listStyle: "none" },
        a: { color: "inherit", textDecoration: "inherit" },
        "b, strong": { fontWeight: "bolder" },
        "img, svg, video, canvas, audio, iframe, embed, object": { display: "block", verticalAlign: "middle" },
        "img, video": { maxWidth: "100%", height: "auto" },
        "button, input, select, optgroup, textarea": {
          font: "inherit",
          letterSpacing: "inherit",
          color: "inherit",
          borderRadius: 0,
          backgroundColor: "transparent",
          opacity: 1,
        },
        "::placeholder": { opacity: 1, color: t.onSurfaceMuted },
        textarea: { resize: "vertical" },
        hr: { height: 0, color: "inherit", borderTopWidth: 1 },
        summary: { display: "list-item" },
        "[hidden]:not([hidden='until-found'])": { display: "none !important" },
        "::selection": { background: t.marker, color: t.onSurface },
        // A visible focus ring for every focusable element; MUI controls draw their own.
        ":focus-visible": { outline: `2px solid ${t.primary}`, outlineOffset: 2 },
        "h1, h2, h3": { textWrap: "balance" },
        p: { textWrap: "pretty" },
        table: { ...tabular, textIndent: 0, borderColor: "inherit", borderCollapse: "collapse" },
        "button, [role='button'], a[href], summary, label[for], select": { cursor: "pointer" },
        "button:disabled": { cursor: "not-allowed" },
        "@keyframes marker-sweep": { from: { backgroundSize: "0% 100%" }, to: { backgroundSize: "100% 100%" } },
        // Toasts never print (the shell's bars hide themselves with displayPrint).
        "@media print": { "[data-sonner-toaster]": { display: "none !important" } },
        "@media (prefers-reduced-motion: reduce)": {
          "*, *::before, *::after": {
            animationDuration: "0.01ms !important",
            animationIterationCount: "1 !important",
            transitionDuration: "0.01ms !important",
            scrollBehavior: "auto !important",
          },
        },
      },
    },
    MuiButtonBase: {
      styleOverrides: {
        root: {
          "&.Mui-focusVisible": { outline: `2px solid ${t.primary}`, outlineOffset: 2 },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true, size: "small" },
      styleOverrides: {
        root: { borderRadius: 999, whiteSpace: "nowrap", minWidth: 0 },
        outlined: { borderColor: t.outline },
      },
    },
    MuiIconButton: { defaultProps: { size: "small" } },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiFormControl: { defaultProps: { size: "small" } },
    MuiSelect: { defaultProps: { size: "small" } },
    MuiNativeSelect: { defaultProps: { size: "small" } },
    MuiAutocomplete: { defaultProps: { size: "small" } },
    MuiInputBase: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: { fontSize: "0.95rem" },
        // Classes and sx land on the root: let alignment and case reach the typed text.
        input: { textAlign: "inherit", textTransform: "inherit", "&::placeholder": { color: t.onSurfaceMuted, opacity: 1 } },
      },
    },
    MuiOutlinedInput: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: {
          borderRadius: 4,
          backgroundColor: t.surface,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: t.outline },
          "&:hover:not(.Mui-disabled):not(.Mui-error):not(.Mui-focused) .MuiOutlinedInput-notchedOutline": { borderColor: t.onSurface },
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: { root: { color: t.onSurface, fontSize: "0.875rem", fontWeight: 500 } },
    },
    MuiFormHelperText: {
      styleOverrides: { root: { marginLeft: 0, marginRight: 0, fontSize: "0.78rem", color: t.onSurfaceMuted } },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: { root: { borderRadius: 12, borderColor: t.outlineVariant, minWidth: 0 } },
    },
    MuiPaper: {
      styleOverrides: { outlined: { borderColor: t.outlineVariant } },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 28 }, paperFullScreen: { borderRadius: 0 } },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontSize: "1.125rem", lineHeight: "1.5rem", fontWeight: 500 } },
    },
    MuiTableCell: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: { borderBottomColor: t.outlineVariant, fontSize: "0.875rem", ...tabular },
        head: {
          color: t.onSurfaceVariant,
          fontSize: "0.78rem",
          fontWeight: 500,
          borderBottomColor: t.outlineStrong,
          whiteSpace: "nowrap",
        },
        sizeSmall: { padding: "8px 12px" },
      },
    },
    MuiTooltip: {
      defaultProps: { arrow: true },
      styleOverrides: {
        tooltip: { backgroundColor: t.inverseSurface, color: t.inverseOnSurface, fontSize: "0.78rem", lineHeight: "1.1rem", maxWidth: 320 },
        arrow: { color: t.inverseSurface },
      },
    },
    MuiAppBar: {
      defaultProps: { elevation: 0, color: "inherit" },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 12, fontSize: "0.875rem" } },
    },
    MuiMenu: {
      styleOverrides: { paper: { borderRadius: 8, minWidth: 192 } },
    },
    MuiMenuItem: {
      styleOverrides: { root: { fontSize: "0.875rem", minHeight: 36 } },
    },
    MuiTab: {
      // Inside a scrolling tab strip an outside outline is clipped: draw it inset.
      defaultProps: { disableFocusRipple: true },
      styleOverrides: {
        root: {
          textTransform: "none",
          fontSize: "0.875rem",
          fontWeight: 500,
          minHeight: 44,
          "&.Mui-focusVisible": { outlineOffset: -2, borderRadius: 4 },
        },
      },
    },
    MuiTabs: {
      styleOverrides: { root: { minHeight: 44 } },
    },
    MuiLink: {
      defaultProps: { underline: "always" },
    },
  },
});
