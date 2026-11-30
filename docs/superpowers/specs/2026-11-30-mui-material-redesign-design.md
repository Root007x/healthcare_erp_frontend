# Material Design redesign with MUI

Date: 2026-11-30. Status: draft for approval.

## Intent

Change the staff web app's look from the current "ward and paper record" style
(Tailwind 4 + Radix, `DESIGN.md`) to **Material Design**, built with **MUI (Material UI)**.
The owner wants the app to look and feel like Material Design. Behaviour stays as it is:
API calls, permissions, forms, retry rules and the mock API are untouched.

## Goals

- Every screen looks like a Material Design app: Material components, elevation and
  surfaces, Material typography, Material icons, Material motion for state changes.
- Lean toward **Material 3** (MUI's defaults are Material 2): rounder shapes, tonal
  surface colours, pill-shaped buttons, a navigation drawer whose active item is a filled pill.
- At the end, MUI is the only styling and component system. Tailwind, Radix, lucide-react
  and the Atkinson fonts are removed.
- The app works and can be shipped after every step. No long broken period.

## Non-goals

- No behaviour changes. That covers data fetching, validation, error handling, guards,
  the safe-409 retry and the "never blind-retry" rules (guide 9.3).
- No dark mode for now. The theme is set up with CSS variables, so it can be added later.
- No MUI X (DataGrid, Date Pickers, Charts). Lists are server-paged, so MUI `Table` plus
  `TablePagination` is enough. Dates keep the native date input (see DateInput below).
  Report charts keep their own drawing code and only change colours.
- No change to the backend repo.

## Anti-goals (would count as failure even if it "works")

- Losing the hospital safety signals: allergies in red, the "with the doctor now"
  highlight, status shown as text plus colour (never colour alone), patient identity at
  the moment of action, "Go back" beside irreversible actions, server error text shown
  verbatim.
- Contrast going below WCAG AA (4.5:1 text, 3:1 control boundaries and marks), or focus
  indicators disappearing.
- Horizontal page scroll at 390px width.
- A screen half in the old style and half in the new one *at the end*. A mix is fine
  between phases.

## Current state (what this touches)

- `src/components/ui/` has 9 primitive files exported through `index.ts`: button,
  combobox, data, dialog, feedback, form, layout, menu and table. Features use only
  these, never raw Radix.
- `src/components/shell/AppShell.tsx` (sidebar, mobile drawer, top bar, patient search,
  account menu) uses Radix Dialog directly. `nav.ts` holds lucide icons.
- About 77 feature files in `src/features/*` with about 1,400 Tailwind `className` uses.
- `src/app/globals.css` defines the tokens as Tailwind `@theme` variables (`paper`,
  `ink`, `scrub`, `alert`, ...) and imports the Atkinson fonts.
- `src/components/Providers.tsx` mounts TanStack Query, auth and the sonner `Toaster`.
- `src/proxy.ts` sets a nonce CSP. `style-src` already allows `'unsafe-inline'`, so
  Emotion's injected styles work. `font-src 'self'` means fonts must be self-hosted.
- Print layouts (prescription, invoice, receipt) use print-only classes.
- There are no tests. Checks are `typecheck`, `lint`, `build` and a browser run under
  `npm run dev:mock`.

## Approaches considered

1. **Replace everything at once.** Rebuild the primitives and all ~77 screens with MUI,
   then drop Tailwind. This gives the cleanest result, but the app is half-broken until
   the end and the risk piles up in the money, dispensing and consultation screens.
2. **MUI primitives only, keep Tailwind for layout permanently.** This is fast and touches
   few files, but leaves two styling systems in the app for good.
3. **Staged (chosen).** First rebuild the primitives and the shell on MUI and remap the
   old colour tokens, so the whole app turns Material in one step. Then migrate screens
   to pure MUI one module at a time, and remove Tailwind last. This shows the result early,
   keeps the app working at every step, and ends where approach 1 ends.

The owner asked for my preference and I chose approach 3.

## Design

### Packages

Add `@mui/material`, `@mui/material-nextjs`, `@emotion/react`, `@emotion/styled`,
`@emotion/cache`, `@emotion/server`, `@mui/icons-material`, `@fontsource/roboto` and
`@fontsource/roboto-mono`. Pin exact versions as the existing `package.json` does
(current: `@mui/*` 9.6.0, `@emotion/*` 11.14.x). Remove `tailwindcss`,
`@tailwindcss/postcss`, `radix-ui`, `lucide-react`, the Atkinson fontsource packages and
probably `clsx` in phase 3, once nothing imports them.

### Theme (`src/theme/`)

- `createTheme({ cssVariables: true, ... })`, light scheme only.
- **Palette (my call):** Material 3 tonal palette from a teal seed, so it stays
  recognisably "clinical" while reading as Material.
  - `primary`: teal, about `#00696B`; `primary.container` is a light teal tone.
  - `secondary`: blue-grey.
  - `error`: `#B3261E` (Material 3's own error colour, already the app's `alert`).
  - `warning`: amber, dark enough for text, about `#8A5100`.
  - `info`: blue, about `#2F5D8A`.
  - `success`: = primary family.
  - Custom `marker` and `markerContainer` (yellow, Material 3 tertiary-container style) for
    "with the doctor now", added through module augmentation.
  - Surfaces: `background.default` and the Material 3 surface-container steps
    (lowest/low/container/high) as custom palette keys.

  Every text and boundary colour is checked against every surface it sits on, as
  `DESIGN.md` does today, with a small script in `scripts/` that prints the ratios.
- **Typography:** Roboto (self-hosted via fontsource) with the Material 3 type scale
  mapped onto MUI variants (display/headline/title/body/label). Roboto Mono is for
  identifiers (`Ident`), with tabular figures for money, times and quantities. Sentence
  case everywhere: `button.textTransform = "none"` (Material 3 does this too).
  *My call*: Atkinson Hyperlegible was chosen for legibility. Roboto is the Material
  default. Swapping back is a one-line theme change if the owner prefers Atkinson.
- **Shape:** base radius 12px (cards, dialogs 28px as in Material 3), text fields 4px
  (Material 3 outlined field), buttons fully rounded (pill), chips 8px.
- **Density: compact everywhere (owner's decision).** MUI `size="small"` is the default
  for every field, select, autocomplete and button: about 40px fields, 32-36px buttons and
  about 36px table rows. Public pages use the same size. Touch targets on phones still
  reach 40px or more through padding.
- **Component defaults** (`theme.components`): `MuiButton` disableElevation, pill,
  small; `MuiTextField`/`MuiFormControl` outlined, small; `MuiCard`
  outlined variant by default; `MuiTableCell` dense padding; `MuiTooltip` arrow;
  `MuiAppBar` flat (elevation 0, surface colour, elevation on scroll).
- **Focus:** keep a visible focus ring on every control (MUI's `focusVisible` styles plus
  a 2px primary outline where MUI shows only a ripple).

### Next.js integration

- Root `layout.tsx` wraps the app in `AppRouterCacheProvider` from
  `@mui/material-nextjs/v16-appRouter` (confirmed in 9.6.0; it also needs `@emotion/server`)
  with `options={{ enableCssLayer: true, nonce }}`, then `ThemeProvider` and `CssBaseline`
  (inside `Providers`, a client component).
- **CSS layer order during the transition**, in `globals.css`:
  `@layer theme, base, mui, components, utilities;`. Tailwind's reset sits under MUI, and
  Tailwind utilities still beat MUI, so un-migrated screens keep their layout. This
  line goes away in phase 3.
- `viewport.themeColor` becomes the theme's surface colour.

### Primitives keep their public API

The rebuilt `src/components/ui/*` keep the **same exports and props** (`Button` variants,
`loading`, `disabledReason`, `Field`, `Combobox` `settled`, `ConfirmDialog` `consequence`,
`StatusMark` `tone`, and so on). Features compile unchanged after phase 1. Mapping:

| Today | MUI |
|---|---|
| `Button`, `ButtonLink`, `IconButton` | `Button` (contained = primary, outlined = secondary, text = quiet, error colour = danger), `IconButton`; `ButtonLink` uses `component={Link}` |
| `WithReason` / `disabledReason` | Same behaviour (focusable, `aria-disabled`, reason as description, tooltip on hover/focus/click/tap) using MUI `Tooltip`, drawn as a Material disabled-tonal button |
| `TextLink` | `Link` (MUI) with `component={NextLink}`, underlined |
| `Input`, `Textarea`, `Select`, `Field`, `FormError`, `SearchInput` | `TextField`/`OutlinedInput`, `FormControl`, `FormLabel`, `FormHelperText`, `Select` (native for simple lists), `Alert` for `FormError`. `fieldAria` keeps the ids wired |
| `Checkbox` | `FormControlLabel` + `Checkbox`, hint as helper text |
| `DateInput` | `TextField type="date"`, still saying the day back in words under the box |
| `Combobox` | `Autocomplete`, keeping `settled` (no choosing from stale results) and the live result count |
| `Dialog`, `ConfirmDialog`, `ReasonDialog` | `Dialog` (full screen on phones), `DialogTitle/Content/Actions`, keeping `confirmDiscard` and the "Go back" cancel |
| `Menu`, `MenuItem`, `MenuLabel`, `MenuSeparator` | `Menu`, `MenuItem`, `ListSubheader`, `Divider` |
| `Table`, `THead`, `TBody`, `TR`, `TH`, `TD`, `Pagination` | `TableContainer` (keyboard-scrollable, labelled), `Table size="small"`, `TableHead/Body/Row/Cell`, `TablePagination` with the same offset/limit props |
| `PageHeader`, `Section`, `Toolbar`, `KeyValues`, `StickyActionBar` | `Typography` headline + actions `Stack`; `Card` (outlined) with `CardHeader`; `Stack`; a definition-list `Box`; a bottom `Paper` with elevation that still pads the page while visible |
| `Tabs`, `TabList`, `Tab`, `TabPanel`, `LinkTabs` | `Tabs`/`Tab` with a small panel wrapper; `LinkTabs` with `component={NextLink}` |
| `Notice`, `ErrorNotice`, `EmptyState`, `Spinner`, `LoadingBlock`, `Skeleton`, `RequestRef` | `Alert` (live-region props kept), an empty-state `Box` with an icon, `CircularProgress`, `Skeleton` |
| `StatusMark` and the per-status variants | `Chip` (small, tonal fill, coloured dot + the word). Tones map to palette keys: scrub → primary, alert → error, caution → warning, calm → info, marker → marker, muted/neutral → default |
| `Ident`, `MoneyText`, `DateTimeText`, `DayText`, `Person`, `PatientIdentity` | Same logic, `Typography`/`Box` styling (mono for `Ident`, error colour only for negative money) |

**Disabled with a reason (my call, from the anti-goals):** the button keeps a Material
tonal *shape*, but its colours stay at AA (text 4.5:1 or more on its fill), not Material 3's
38%-opacity disabled style (about 2:1). It is focusable and explains itself, so it must
be readable. Plain `disabled` and `loading` may use the standard faded look.

**What features may import (my call).** This rule replaces the CLAUDE.md line
"use `src/components/ui` rather than raw Radix".
- Features may use MUI's layout and plain display pieces directly: `Box`, `Stack`,
  `Grid`, `Typography`, `Divider`, `Card`/`CardContent` for simple grouping, and
  `Link` only through `TextLink`.
- Anything that carries a hospital rule still goes through `@/components/ui`: buttons
  (disabled-with-reason, loading), fields and forms (aria wiring, 422 mapping), dialogs
  ("Go back", discard guard), status chips, tables (labelled scroll box), money, time,
  identifiers and patient identity.
- Every shared component gains an `sx` prop and keeps `className` (print CSS and the odd
  CSS module still need it).
- During phase 2 a module moves its own layout to `sx`/MUI layout pieces and drops its
  Tailwind classes. The shared components don't change shape mid-migration.

`apiErrorToast` and the toaster: **keep sonner** (my call), restyled as a Material
snackbar (inverse surface, 4px radius, Roboto), with the same placement rules. Replacing
it would touch every call site for no visible gain.

### Shell

- `AppBar` (flat, surface colour) with the menu button (below `lg`), the hospital name,
  patient search (`TextField` with a search icon), the hospital clock and an account
  `Menu`.
- Navigation: a permanent `Drawer` from `lg` and a temporary `Drawer` below it, built
  from `nav.ts` as `List` + `ListSubheader` per group + `ListItemButton` per item. The
  active item is a Material 3 pill (`primary.container` fill, `aria-current="page"`).
  The longest-matching-href rule stays.
- `nav.ts` icons switch to `@mui/icons-material` (Rounded variants).
- "Skip to content" link and `<main id="main">` stay.

### Hospital-specific rules carried into Material

- **The queue board** keeps its large, bold numerals (`display` variants, weight 700/800)
  and the marker highlight for the patient with the doctor (`markerContainer` row fill).
- **Allergies** use `error`. An active allergy chip is error-tonal.
- **Status is text first**: chips always contain the word.
- **Patient identity, verbatim errors, "Go back", red money only for negatives,
  placeholders only in search boxes, dates said back in words**: unchanged.
- **Cards are now allowed** (Material uses them). The dashboard may use Material cards
  for its figures. Still no gradients.

### Phases

1. **Foundation (one step, whole app turns Material).**
   - Install packages; add `src/theme/`; wire the cache provider, `ThemeProvider` and
     `CssBaseline`; set the layer order; switch fonts.
   - Rebuild `src/components/ui/*` and the shell on MUI with unchanged APIs.
   - **Remap the old Tailwind tokens** in `globals.css` to the new palette (for example
     `--color-scrub: var(--mui-palette-primary-main)`,
     `--color-paper: var(--mui-palette-background-default)`, `--font-sans:` Roboto), so
     the remaining Tailwind classes in feature files already render in Material colours
     and type.
   - Done when `typecheck`, `lint` and `build` pass and every route renders under
     `dev:mock` for each demo login.
   - **Checkpoint (my call):** stop here and show the owner screenshots (dashboard,
     patient chart, queue board, an invoice, a form dialog, at desktop and phone width).
     Palette, font and density are cheap to change in the theme now and expensive after
     phase 2 has built layouts around them.
2. **Screens to pure MUI, one module per commit**, in this order:
   - public auth pages
   - home/dashboard
   - patients
   - appointments, queue, schedules and doctors
   - clinical (consultation, prescriptions, history)
   - pharmacy
   - billing (including print layouts)
   - reports
   - admin
   - audit
   - account

   Each module replaces Tailwind classes with `Box`/`Stack`/`Grid`/`Typography`/`sx` and
   lucide icons with Material icons. Done for a module when it has no `className`
   Tailwind utilities left (except `print:` handling, which moves to `@media print` in
   `sx` or a small CSS module), and the module's screens pass the checks below.
3. **Cleanup.**
   - Remove Tailwind (config, PostCSS, `@import "tailwindcss"`, the layer line), Radix,
     lucide, the Atkinson fonts, `cn`/`clsx` if unused, and the token remapping.
   - Rewrite `DESIGN.md` for the Material system (palette with measured contrast, type
     scale, shapes, component rules, the hospital rules above).
   - Update the `CLAUDE.md` lines that name Tailwind/Radix and the `ui-ux-designer` agent's
     description.

### Checks for every step

- `npm run typecheck`, `npm run lint`, `npm run build`.
- In `dev:mock`, the changed screens at 1280px and at 390px (no sideways scroll), using
  the logins that can reach them (`admin@`, `doctor@`, `pharmacist@`, `accountant@`, ...).
- Keyboard pass: tab order, visible focus, dialogs trap and return focus, disabled-with-
  reason tooltips open on focus.
- Contrast script over the palette after any palette change.
- Print preview for prescription, invoice and receipt when billing/clinical migrate.
- One local commit per phase-1 step and per module. Never pushed (the owner pushes).

## Left to the builder

- Exact tonal values for the palette (generate from the teal seed with the Material 3
  algorithm, then adjust only to pass contrast).
- Internal structure of `src/theme/` and how `sx` styles are shared (constants vs.
  `styled`).
- Which Material icon replaces each lucide icon.
- Whether `Select` uses MUI's native or menu mode in each place, as long as keyboard and
  screen-reader behaviour holds.
- Splitting a large module (clinical, billing) into more than one commit.
