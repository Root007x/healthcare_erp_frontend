/**
 * The Material palette: one source for the MUI theme, the transition mapping of the old
 * Tailwind tokens, and `npm run check:contrast`. Teal seed (#00696B), Material 3 tonal
 * roles. Containers are softened from the generated tones so tinted fills stay calm in a
 * clinical screen. Change a value only together with a passing contrast check.
 *
 * Plain values only (no imports, no aliases): Node runs the contrast script on this file.
 */
export const tokens = {
  primary: "#00696B",
  primaryHover: "#00585A",
  onPrimary: "#FFFFFF",
  primaryContainer: "#CCE8E7",
  onPrimaryContainer: "#004F51",

  secondary: "#4A6363",
  onSecondary: "#FFFFFF",

  error: "#B3261E",
  errorHover: "#951F18",
  onError: "#FFFFFF",
  errorContainer: "#F9DEDC",

  warning: "#8A5100",
  onWarning: "#FFFFFF",
  warningContainer: "#FFE3C4",

  info: "#2F5D8A",
  onInfo: "#FFFFFF",
  infoContainer: "#DCE8F7",

  /** "With the doctor now": the one highlight. */
  marker: "#F4D35E",
  markerContainer: "#FBEFC0",
  /** The marker as a small status dot, where #F4D35E would be too faint. */
  markerInk: "#A88412",

  background: "#F4FBFA",
  surface: "#FFFFFF",
  surfaceContainerLow: "#EEF5F4",
  surfaceContainer: "#E9EFEE",
  surfaceContainerHigh: "#E3EAE9",

  onSurface: "#161D1D",
  onSurfaceVariant: "#3F4948",
  /** Meta text, hints, placeholders; the boundary of a control on a tinted fill. */
  onSurfaceMuted: "#5A6463",

  /** Boundaries of inputs, selects, checkboxes and outlined buttons (3:1). */
  outline: "#6F7979",
  /** Hairlines between rows; never a control's only boundary. */
  outlineVariant: "#D5DEDD",
  /** Table header rule, the disabled-with-reason inset. */
  outlineStrong: "#B4BFBE",

  inverseSurface: "#2B3231",
  inverseOnSurface: "#ECF2F1",
} as const;

export type TokenName = keyof typeof tokens;

/** Old Tailwind token (`--color-<name>`) → Material token, for the transition (phases 1–2). */
export const legacyTokenMap: Record<string, TokenName> = {
  paper: "background",
  "paper-2": "surfaceContainerHigh",
  surface: "surface",
  ink: "onSurface",
  "ink-2": "onSurfaceVariant",
  "ink-3": "onSurfaceMuted",
  rule: "outlineVariant",
  "rule-strong": "outlineStrong",
  control: "outline",
  scrub: "primary",
  "scrub-hover": "primaryHover",
  "scrub-soft": "primaryContainer",
  "scrub-ink": "onPrimaryContainer",
  marker: "marker",
  "marker-soft": "markerContainer",
  "marker-ink": "markerInk",
  alert: "error",
  "alert-hover": "errorHover",
  "alert-soft": "errorContainer",
  caution: "warning",
  "caution-soft": "warningContainer",
  calm: "info",
  "calm-soft": "infoContainer",
};
