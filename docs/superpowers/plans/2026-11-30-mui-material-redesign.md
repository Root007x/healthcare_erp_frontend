# Material Design redesign with MUI: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the staff app into a compact, Material 3-leaning MUI app without
changing behaviour, first by rebuilding the shared UI layer and shell (phase 1, ending in
an owner checkpoint), then by moving screens module by module (phase 2), then by
removing Tailwind (phase 3).

**Architecture:** One theme in `src/theme/` built from a single token file whose
contrast is checked by a script. The rebuilt `src/components/ui/*` keep their exported
names and props, so feature files compile unchanged. During phases 1 and 2 the old
Tailwind colour tokens point at the MUI CSS variables, and a CSS layer order
(`theme, base, mui, components, utilities`) lets un-migrated Tailwind classes keep working.

**Tech stack:** Next.js 16.4 App Router, React 19.3, MUI 9.6.0 (`@mui/material`,
`@mui/material-nextjs` `v16-appRouter`, `@mui/icons-material`), Emotion 11.14, Roboto
and Roboto Mono via fontsource, Tailwind 4 (transition only), Node 26 (runs `.ts`
scripts natively).

**Spec:** `docs/superpowers/specs/2026-11-30-mui-material-redesign-design.md`

## Global constraints

- All work is in `~/Desktop/healthcare_erp_frontend`. Never push; one local commit per task.
- Pin exact versions: `@mui/material@9.6.0`, `@mui/material-nextjs@9.6.0`,
  `@mui/icons-material@9.6.0`, `@emotion/react@11.14.0`, `@emotion/styled@11.14.0` (or the
  newest 11.14.x), `@emotion/cache@11.14.0`, `@emotion/server@11.11.0` or newer 11.x,
  plus the current `@fontsource/roboto` and `@fontsource/roboto-mono`.
- No behaviour changes: no edits to `src/api/`, `src/auth/`, `src/mocks/`, `src/lib/`
  (except `cn` removal in phase 3), query hooks, zod schemas or guards.
- Phase 1 keeps every export of `src/components/ui/index.ts` with the same props.
  Every primitive also accepts `sx?: SxProps<Theme>` and keeps `className`.
- Density is compact: MUI `size="small"` by default. Fields about 40px, buttons 32/36/40px
  for `sm`/`md`/`lg`, table rows about 36px.
- Contrast: text 4.5:1 or more, control boundaries and meaningful marks 3:1 or more, on every
  surface they sit on (enforced by `npm run check:contrast`).
- Copy rules from DESIGN.md stay: sentence case (`textTransform: "none"`), "Go back"
  beside irreversible actions, server `detail` shown verbatim, status chips always contain the word.
- No new third-party origins: fonts are self-hosted, and the CSP in `src/proxy.ts` is unchanged.
- Every task's check: `npm run typecheck`, `npm run lint` and (for tasks that touch
  `src/`) `npm run build` all pass, plus the browser checks the task lists, under
  `npm run dev:mock` (password `demo-password` for every demo login).

## Review focus

1. **react-hook-form refs on rebuilt fields.** `register()` must still reach the native
   `<input>`/`<select>`/`<textarea>`. Submitting a form sends the typed values, and a
   failed submit focuses the first invalid field. *Pinned in Task 4.*
2. **Disabled-with-reason buttons stay usable.** They are focusable, show the tooltip on
   focus and tap, ignore clicks, and stay readable. *Pinned in Task 3.*
3. **390px width.** No sideways page scroll with the drawer closed, a dialog open or a
   wide table on screen (`document.documentElement.scrollWidth <= 390`). *Pinned in Tasks 6, 7 and 9.*
4. **Print.** The shell (AppBar, Drawer, toaster) and `print:hidden` content disappear
   in print media, so invoices, receipts and prescriptions print as today. *Pinned in Task 9.*
5. **Tailwind classes passed into MUI primitives still apply** (`<Section className="mt-6 print:hidden">`):
   the layer order must let utilities win over MUI. *Pinned in Task 2 and Task 8.*

---

## Phase 1: foundation

### Task 1: Palette tokens and contrast check

**Files:**
- Create: `src/theme/tokens.ts`
- Create: `scripts/check-contrast.ts`
- Modify: `package.json` (script `"check:contrast": "node scripts/check-contrast.ts"`)

**Interfaces:**
- Produces: `export const tokens` (plain object of `#RRGGBB` strings, no imports, no
  path aliases, so Node can run it) with these keys: `primary`, `primaryHover`,
  `onPrimary`, `primaryContainer`, `onPrimaryContainer`, `secondary`, `onSecondary`,
  `error`, `errorHover`, `onError`, `errorContainer`, `warning`, `onWarning`,
  `warningContainer`, `info`, `onInfo`, `infoContainer`, `marker`, `markerContainer`,
  `markerInk`, `background`, `surface`, `surfaceContainerLow`, `surfaceContainer`,
  `surfaceContainerHigh`, `onSurface`, `onSurfaceVariant`, `onSurfaceMuted`, `outline`,
  `outlineVariant`, `outlineStrong`, `inverseSurface`, `inverseOnSurface`.
- Produces: `export const legacyTokenMap: Record<string, keyof typeof tokens>`, mapping
  each old `--color-*` name to a token: `paper→background`, `paper-2→surfaceContainerHigh`,
  `surface→surface`, `ink→onSurface`, `ink-2→onSurfaceVariant`, `ink-3→onSurfaceMuted`,
  `rule→outlineVariant`, `rule-strong→outlineStrong`, `control→outline`,
  `scrub→primary`, `scrub-hover→primaryHover`, `scrub-soft→primaryContainer`,
  `scrub-ink→onPrimaryContainer`, `marker→marker`, `marker-soft→markerContainer`,
  `marker-ink→markerInk`, `alert→error`, `alert-hover→errorHover`,
  `alert-soft→errorContainer`, `caution→warning`, `caution-soft→warningContainer`,
  `calm→info`, `calm-soft→infoContainer`.

- [ ] **Step 1: Write `scripts/check-contrast.ts`.** It imports `tokens` from
  `../src/theme/tokens.ts` and computes the WCAG 2.x ratio for each pair. It prints a
  table and exits 1 if any pair is under its floor. Pairs (fg on bg ≥ floor):
  - Text 4.5 on each of `background`, `surface`, `surfaceContainerLow`,
    `surfaceContainerHigh`: `onSurface`, `onSurfaceVariant`, `onSurfaceMuted`,
    `primary`, `error`, `warning`, `info`.
  - Text 4.5 on containers: `onPrimaryContainer` on `primaryContainer`; `onSurfaceMuted`,
    `error`, `warning` and `info` on `errorContainer`, `warningContainer`,
    `infoContainer` and `markerContainer`; `onSurface` on `marker`.
  - Text 4.5 on filled colours: `onPrimary` on `primary` and `primaryHover`; `onError`
    on `error` and `errorHover`; `onWarning` on `warning`; `onInfo` on `info`;
    `inverseOnSurface` on `inverseSurface`.
  - Disabled-with-reason look: `onSurfaceMuted` on `surfaceContainerHigh` 4.5.
  - Boundaries and marks 3.0: `outline` on `background`, `surface` and
    `surfaceContainerLow`; `onSurfaceMuted` on every `*Container` (the boundary on tinted
    fills); `markerInk` on `background` and `surface`; `primary` on `surface` (focus ring).
- [ ] **Step 2: Create `src/theme/tokens.ts` with every key set to `"#FFFFFF"`. Run
  `npm run check:contrast`.** Expected: a table, many FAIL rows, exit code 1.
- [ ] **Step 3: Fill in the values.**
  - Generate the Material 3 tonal palette from a teal seed (`#00696B` as `primary`).
    Take container tones near tone 90 and on-container tones near tone 10. Surfaces
    are the neutral palette's very light tones, with `surface` `#FFFFFF`.
  - `error` `#B3261E`, `errorHover` `#951F18`, `warning` about `#8A5100`, `info` about
    `#2F5D8A`, `marker` `#F4D35E`, `markerContainer` `#FBEFC0`, `markerInk` `#A88412` or
    darker if it fails.
  - Adjust a tone only when a pair fails.
- [ ] **Step 4: Run `npm run check:contrast`.** Expected: every row PASS, exit 0.
- [ ] **Step 5: Commit** with the message "Theme: Material palette tokens with contrast check".

### Task 2: MUI theme and app wiring (whole app turns Material)

**Files:**
- Modify: `package.json`, `package-lock.json` (install the packages from Global constraints)
- Create: `src/theme/theme.ts`, `src/theme/augment.d.ts`
- Modify: `src/app/layout.tsx`, `src/components/Providers.tsx`, `src/app/globals.css`

**Interfaces:**
- Consumes: `tokens`, `legacyTokenMap` (Task 1).
- Produces: `export const theme: Theme` from `src/theme/theme.ts`. Palette keys
  `primary/secondary/error/warning/info/success` (success = primary family), plus the
  custom palette entries `marker: { main, container, ink }` and `surfaces: { low,
  container, high }` declared in `augment.d.ts` (`Palette`/`PaletteOptions` module
  augmentation). Typography variants used by later tasks: `h1` (page title, about 1.75rem,
  weight 500), `h2` (section/dialog title, about 1.125rem, weight 500), `subtitle1`
  (patient name/totals, about 1.35rem), `body1` (0.95rem), `body2` (0.875rem), `caption`
  (0.78rem), `button` (0.875rem, 500, `textTransform: "none"`), and custom variants
  `numeral` (2.25rem→3rem from `sm`, 800), `numeralNow` (3.75rem→4.5rem, 800) and `mono`
  (Roboto Mono, 0.92em).
- Produces: the CSS variables `--mui-palette-*`, which globals.css references.

- [ ] **Step 1: Install packages** (exact versions, `npm install --save-exact`). Run
  `npm ls @mui/material @emotion/react`. Expected: 9.6.0 / 11.14.x, no peer errors.
- [ ] **Step 2: Write `theme.ts`.**
  - `createTheme({ cssVariables: true, palette, typography, shape: { borderRadius: 12 }, components })`.
  - Font family: `"Roboto", system-ui, sans-serif`; `fontFeatureSettings` tabular-nums
    on table, money and time variants.
  - Component defaults:
    - `MuiButton`: `{ disableElevation: true, size: "small" }`, `borderRadius: 999`.
    - `MuiTextField`/`MuiFormControl`/`MuiOutlinedInput`/`MuiSelect`/`MuiAutocomplete`:
      `size: "small"`, input radius 4px.
    - `MuiCard`: `{ variant: "outlined" }`. `MuiDialog`: paper radius 28px.
    - `MuiTableCell`: `size: "small"`. `MuiTooltip`: `{ arrow: true }`.
    - `MuiAppBar`: `{ elevation: 0, color: "inherit" }`. `MuiChip`: radius 8px.
  - `MuiButtonBase` `focusVisible` gets a 2px `primary` outline with a 2px offset.
  - `MuiCssBaseline` `styleOverrides`: carry over the base rules from globals.css
    (`scroll-padding-top: 4.5rem`, `::selection` marker, `text-wrap` balance/pretty,
    table tabular-nums, the reduced-motion block, `cursor: pointer` rules).
- [ ] **Step 3: Wire the providers.**
  - `layout.tsx`: wrap `<Providers>` in
    `<AppRouterCacheProvider options={{ enableCssLayer: true, nonce }}>` from
    `@mui/material-nextjs/v16-appRouter`. Set `viewport.themeColor` to `tokens.background`.
  - `Providers.tsx`: wrap the tree (mock-worker gate included) in
    `<ThemeProvider theme={theme}><CssBaseline />…</ThemeProvider>`.
- [ ] **Step 4: Rewrite `globals.css` for the transition.**
  - First line: `@layer theme, base, mui, components, utilities;`.
  - Replace the Atkinson imports with `@fontsource/roboto` 400/500/700/800 (if 800 is
    missing, 900) and `@fontsource/roboto-mono` 400/500.
  - In `@theme`, set every `--color-*` from `legacyTokenMap` to the matching
    `var(--mui-palette-…)` variable, and point `--font-sans`/`--font-mono` at Roboto.
  - Keep the text sizes, radii (change `--radius-md` to 4px and `--radius-lg` to 12px)
    and the `marker-sweep` animation.
  - Delete the base rules that moved into `MuiCssBaseline`, except
    `:focus-visible` (keep it until phase 3; it covers non-MUI controls).
- [ ] **Step 5: Verify.**
  - `npm run typecheck && npm run lint && npm run build` pass.
  - In `dev:mock`, `/login` shows Roboto (DevTools computed `font-family`), a teal
    primary button and no console errors.
  - DevTools shows `@layer mui` rules present.
  - On `/patients/new` (as `frontdesk@demo.test`), an element with Tailwind `mt-*`
    keeps its margin, so utilities still win (Review focus 5).
- [ ] **Step 6: Commit** with the message "Wire MUI theme; old tokens now follow the Material palette".

### Task 3: Buttons and links (`src/components/ui/button.tsx`)

**Files:** Modify `src/components/ui/button.tsx`.

**Interfaces:**
- Keeps: `Button` (`variant: "primary"|"secondary"|"ghost"|"danger"|"quiet-danger"`,
  `size: "sm"|"md"|"lg"`, `loading`, `icon`, `disabledReason`, `type` default
  `"button"`, forwarded ref to `HTMLButtonElement`), `ButtonLink`, `TextLink`,
  `IconButton`, `WithReason`, and `buttonClass` (keep it working until Task 9; delete it
  if `grep -rn buttonClass src` finds no caller after that).
- Mapping:
  - `primary` → MUI `variant="contained"`. `secondary` → `"outlined"` with an `outline`
    border. `ghost` → `"text" color="inherit"`. `danger` → `"contained" color="error"`.
    `quiet-danger` → `"text" color="error"`.
  - Heights: `sm` 32, `md` 36, `lg` 40. `icon` → `startIcon`. `loading` → MUI `loading` prop.
  - `ButtonLink` → `Button component={NextLink}`. `TextLink` → MUI `Link component={NextLink}
    underline="always"`. `IconButton` → MUI `IconButton` with a required `label` (as today) and a `Tooltip`.
  - `disabledReason` / `WithReason`: keep the current logic (`aria-disabled`, click
    swallowed, reason as `aria-describedby`, tooltip opens on hover, focus, click and
    tap) using MUI `Tooltip` with controlled `open`. The look is `surfaceContainerHigh`
    fill, `onSurfaceMuted` text and an `outlineStrong` 1px inset, with no opacity.

- [ ] **Step 1: Rebuild the file** with the interfaces above.
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check** (Review focus 2). As `frontdesk@demo.test`, open an
  appointment or invoice screen that shows a disabled-with-reason button (`grep -rn
  disabledReason src/features` to pick one).
  - Tab to the button: the tooltip opens and the focus ring is visible.
  - Press Enter: nothing happens.
  - At 390px (touch emulation), a tap shows the tooltip.
  - Computed text/background contrast is 4.5:1 or more.
  - Primary, secondary and danger buttons render as pills.
- [ ] **Step 4: Commit** with the message "UI: buttons and links on MUI".

### Task 4: Form controls (`src/components/ui/form.tsx`)

**Files:** Modify `src/components/ui/form.tsx`.

**Interfaces:**
- Keeps: `Input`, `DateInput`, `Textarea`, `Select` (forwardRef to the **native**
  element, so `register()` keeps working), `Checkbox` (`label`, `hint`), `Field`,
  `fieldAria`, `FormError`, `SearchInput`, `FormActions`, and `controlClass` (until
  Task 9 removes its last caller).
- Mapping:
  - `Input`/`DateInput`/`Textarea` → `OutlinedInput` (`size="small"`, `inputRef` = the
    forwarded ref, native attributes spread onto the inner element via
    `slotProps.input`; `multiline` for `Textarea`).
  - `Select` → `OutlinedInput` with `inputComponent="select"`-style native select
    (`NativeSelect` + `input={<OutlinedInput/>}`), so the ref is an `HTMLSelectElement`.
  - `Checkbox` → `FormControlLabel` + MUI `Checkbox` with `inputRef`; the hint is a
    `FormHelperText`.
  - `Field` → `FormControl fullWidth` + `FormLabel` + child + `FormHelperText` (hint, or
    the error in `error` colour). `fieldAria` ids stay unchanged.
  - `FormError` → `Alert severity="error"` (not live; keep its current role/props).
  - `SearchInput` → `OutlinedInput` with a Material search icon adornment.
  - `DateInput` still says the day back in words on the 20px line under the box.

- [ ] **Step 1: Rebuild the file.**
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check** (Review focus 1). As `frontdesk@demo.test`, on `/patients/new`:
  - Press Save with empty required fields: focus lands in the first invalid field, and
    its error text shows in red under it.
  - Fill name, sex and date of birth (the day is said in words under the date box) and
    save. The new patient's chart opens with the typed values.
  - Open `/account` and check that a checkbox toggles with Space.
- [ ] **Step 4: Commit** with the message "UI: form controls on MUI".

### Task 5: Combobox (`src/components/ui/combobox.tsx`)

**Files:** Modify `src/components/ui/combobox.tsx`.

**Interfaces:**
- Keeps `Combobox<T>` with every current prop (`value`, `onValueChange`, `items`,
  `getKey`, `renderItem`, `onChoose`, `settled`, `loading`, `error`, `onRetry`,
  `minChars`, `label`, `hideLabel`, `id`, `placeholder`, `hint`, `autoFocus`,
  `disabled`, `emptyText`, `countText`, `autoHighlight`, …).
- Built on MUI `Autocomplete` with `freeSolo={false}`, `filterOptions={(x) => x}`
  (the server filters), `inputValue`/`onInputChange` bound to `value`/`onValueChange`,
  and `options={settled ? items : []}`. The point of `settled` is that stale results can't
  be chosen. `loading` and `loadingText` come from the props. `noOptionsText` is
  `emptyText`, or an error row with a retry button. The live result-count region stays
  as it is today. The highlighted option uses `primaryContainer` with a 3px `primary`
  left bar.

- [ ] **Step 1: Rebuild.**
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check.** As `frontdesk@demo.test` on `/appointments/new`:
  - Type a patient name, then quickly change the text and press Enter before the new
    results arrive. Nothing is chosen.
  - When the results settle, arrow down and press Enter to choose. The screen reader
    region reads "N results".
- [ ] **Step 4: Commit** with the message "UI: combobox on MUI Autocomplete".

### Task 6: Dialogs and menus (`dialog.tsx`, `menu.tsx`)

**Files:** Modify `src/components/ui/dialog.tsx`, `src/components/ui/menu.tsx`.

**Interfaces:**
- Keeps:
  - `Dialog` (`open`, `onOpenChange`, `title`, `description`, `footer`, `size:
    "sm"|"md"|"lg"|"xl"` → `maxWidth` `xs`/`sm`/`md`/`lg`, `dismissable`, `confirmDiscard`,
    `returnFocusTo`).
  - `ReasonDialog`, `ConfirmDialog` (`consequence`, "Go back").
  - `Menu` (`trigger: ReactNode`, `align`), `MenuItem` (`onSelect`, `danger`,
    `disabled`, `icon`), `MenuLabel`, `MenuSeparator`.
- `Dialog` → MUI `Dialog` with `fullScreen` below `sm` (`useMediaQuery`),
  `DialogTitle`, `DialogContent`, `DialogActions`. When `dismissable` is false, Escape
  and backdrop clicks are ignored. The `confirmDiscard` and `returnFocusTo` logic is kept.
- `Menu` keeps the `trigger` API. Clone the trigger element to attach `onClick`
  (setting `anchorEl`) and `aria-haspopup`/`aria-expanded`. `align` →
  `anchorOrigin`/`transformOrigin` horizontal. `MenuLabel` → `ListSubheader`,
  `MenuSeparator` → `Divider`. The highlighted item uses `primaryContainer` with a 3px
  `primary` bar.

- [ ] **Step 1: Rebuild both files.**
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check.**
  - As `accountant@demo.test`, open an invoice and start "Take payment". Type an amount
    and press Escape: "Discard what you've entered?" appears. Choose to discard: focus
    returns to the opener.
  - Open a `ConfirmDialog` (for example void an invoice): the cancel button reads "Go back".
  - At 390px the dialog fills the screen and `scrollWidth <= 390` (Review focus 3).
  - The account menu in the shell opens with Enter and arrow keys, and closes with Escape.
- [ ] **Step 4: Commit** with the message "UI: dialogs and menus on MUI".

### Task 7: Tables, data display and feedback (`table.tsx`, `data.tsx`, `feedback.tsx`, toaster)

**Files:** Modify `src/components/ui/table.tsx`, `src/components/ui/data.tsx`,
`src/components/ui/feedback.tsx`, `src/components/Providers.tsx` (toaster styling only).

**Interfaces:**
- Keeps all current exports:
  - `Table` (`label` → labelled, keyboard-scrollable `TableContainer`), `THead`, `TBody`,
    `TR`, `TH`, `TD`, `Pagination` (same props, rendered with `TablePagination`;
    rows-per-page options as today).
  - `Ident`, `Tone`, `StatusMark`, `appointmentTone`, `AppointmentStatusMark`,
    `invoiceTone`, `InvoiceStatusMark`, `ActiveStatusMark`, `StockStatusMark`,
    `PatientIdentity`, `MoneyText`, `DateTimeText`, `DayText`, `Person`.
  - `Spinner`, `RequestRef`, `apiErrorToast`, `ErrorNotice`, `Notice` (`live`, tone),
    `EmptyState`, `LoadingBlock`, `Skeleton`.
- `StatusMark` → small MUI `Chip` with a 8px dot icon in the tone colour and the word
  as label. The tone→palette map is `neutral→onSurfaceVariant`, `scrub→primary`,
  `marker→marker.ink`, `alert→error`, `caution→warning`, `calm→info` and
  `muted→outlineStrong` (muted label in `onSurfaceMuted`). The chip fill is the tone's
  container (neutral/muted use `surfaces.container`).
- `Ident` uses the `mono` typography variant. `MoneyText` is `error` only for negatives.
- `Notice` → `Alert` (variant `standard`; tones map to severity, with `marker` as a
  custom colour). Bordered controls inside it use an `onSurfaceMuted` boundary (today's
  `[&_.border-control]` rule).
- `Spinner` → `CircularProgress` size 16/24. `Skeleton` → MUI `Skeleton`.
- Toaster: sonner `toastOptions` styled as a Material snackbar (`inverseSurface`
  background, `inverseOnSurface` text, 4px radius, Roboto). The position logic is unchanged.

- [ ] **Step 1: Rebuild the three files and restyle the toaster.**
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check.**
  - As `admin@demo.test`, on `/patients`: dense rows of about 36px, status chips contain
    words, pagination works (next page, page size).
  - On `/appointments` the status chips use the right tones.
  - As `pharmacist@demo.test`, on `/pharmacy` the low-stock chip is warning-toned.
  - Trigger an API error (`__mockApi` or a guarded action) and check that the toast
    shows the server sentence and request reference.
  - At 390px a wide table scrolls inside its own box and the page `scrollWidth <= 390`
    (Review focus 3).
- [ ] **Step 4: Commit** with the message "UI: tables, status chips and notices on MUI".

### Task 8: Page layout pieces (`src/components/ui/layout.tsx`)

**Files:** Modify `src/components/ui/layout.tsx`.

**Interfaces:**
- Keeps: `PageHeader`, `Section` (→ outlined `Card`; title → `CardHeader` with `h2`),
  `StickyActionBar` (`status`, `context`; → bottom `Paper` elevation 3, keeping the
  `scrollPaddingBottom` effect), `Toolbar`, `KeyValues`, `Tabs`, `TabList`, `Tab`,
  `TabPanel` and `LinkTabs`.
- The tab family keeps the **Radix-style API**: `<Tabs value onValueChange
  defaultValue className>`, `<Tab value>`, `<TabPanel value>`. Implement `Tabs` as a
  small context provider and `TabList` as MUI `Tabs` reading that context. `TabPanel`
  renders only when its value is active, with `role="tabpanel"` and ids that
  `aria-controls` points to. `LinkTabs` uses MUI `Tabs` with
  `Tab component={NextLink}`.

- [ ] **Step 1: Rebuild.**
- [ ] **Step 2: Typecheck, lint, build.**
- [ ] **Step 3: Browser check.**
  - `/reports` (as `admin@`): the tabs switch report and arrow keys move between tabs.
  - A patient chart (`/patients/[id]`) shows sections as outlined cards.
  - On a section passed `className="print:hidden"`, emulate print media: it is hidden
    (Review focus 5).
  - The consultation editor's sticky bar sits at the bottom and doesn't cover the
    focused field when tabbing.
- [ ] **Step 4: Commit** with the message "UI: page layout pieces and tabs on MUI".

### Task 9: App shell (`AppShell.tsx`, `nav.ts`)

**Files:** Modify `src/components/shell/AppShell.tsx`, `src/components/shell/nav.ts`;
remove `controlClass` and `buttonClass` from the ui barrel if they have no callers left.

**Interfaces:**
- `NavItem.icon` type changes from `LucideIcon` to `SvgIconComponent` (from
  `@mui/icons-material`). Pick Rounded icons with the same meaning (DashboardRounded,
  PeopleRounded, EventRounded, LocalPharmacyRounded, ReceiptLongRounded,
  BarChartRounded, …).
- Shell layout:
  - Top bar: `AppBar position="sticky"`, 56px high, with the menu button (below `lg`),
    patient search (`SearchInput`-style `OutlinedInput`, mono text, keeps the current
    submit logic), the hospital clock and the account `Menu`.
  - Navigation: a permanent `Drawer` 264px wide from `lg` and a temporary `Drawer`
    below `lg`.
  - Navigation list: `List` per group with a `ListSubheader`, `ListItemButton
    component={Link}` per item, `aria-current="page"` on the active item. The active
    item is a pill (`borderRadius: 999`, `primaryContainer` fill, `onPrimaryContainer` text).
  - Keep the longest-match rule, the "Skip to content" link, `<main id="main">` and
    the mock-mode banner if there is one.
- Print: the AppBar, Drawer and toaster get `displayPrint: "none"`.

- [ ] **Step 1: Rebuild both files.**
- [ ] **Step 2: Typecheck, lint, build.** `grep -rn "radix-ui" src` now lists only
  files that phase 3 cleans up (should be none).
- [ ] **Step 3: Browser check.**
  - Sign in as each of the 8 demo logins. The drawer shows exactly the groups and items
    it showed before Task 9; compare against `visibleNav`, which is unchanged.
  - `/billing/invoices/[id]` lights up "Invoices", not "Billing".
  - At 390px the menu button opens the drawer, choosing an item closes it, and
    `scrollWidth <= 390`.
  - Emulate print media on an invoice: no AppBar or Drawer (Review focus 4).
- [ ] **Step 4: Commit** with the message "Shell: Material app bar and navigation drawer".

### Task 10: Phase 1 sweep and owner checkpoint

**Files:** none in `src/` unless the sweep finds breakage (fix it in the owning
primitive). Screenshots go to the session scratchpad.

- [ ] **Step 1: Route sweep.** Visit every route under `src/app/(app)` and
  `src/app/(public)` with a login that can open it, at 1280px and at 390px. Expected: no
  console errors, no React warnings about refs or `aria-*`, `scrollWidth` within the
  viewport, and no unstyled native controls left inside primitives.
- [ ] **Step 2: Contrast and checks.** `npm run check:contrast && npm run typecheck &&
  npm run lint && npm run build` all pass.
- [ ] **Step 3: Screenshots** at 1280px and 390px of `/dashboard` (`admin@`), a patient
  chart, `/queue` (with a patient with the doctor), an invoice, the "Take payment"
  dialog and the consultation editor (`doctor@`).
- [ ] **Step 4: STOP.** Show the owner the screenshots. Ask for changes to palette, font
  and density before phase 2. Apply theme-only changes, re-run Step 2 and commit. Do
  not start phase 2 without the owner's go-ahead.

---

## Phase 2: screens to pure MUI (outline; detail each module when it starts)

Each module is one task with the same shape:
1. In `src/features/<module>/`, replace Tailwind `className` utilities with MUI
   `Box`/`Stack`/`Grid`/`Typography`/`Divider`/`Card` and `sx` (spacing on MUI's 8px
   unit: use `0.5`/`1`/`1.5`/`2`/`2.5`/`3`, so 4–24px matches today's steps).
2. Replace lucide icons with `@mui/icons-material` Rounded icons.
3. Move `print:` classes to `sx={{ displayPrint: … }}` or `@media print` in `sx`.
4. Remove `cn`/`clsx` imports the module no longer needs.

Done when `grep -n 'className="' src/features/<module>` shows only intentional hooks
(none expected), typecheck, lint and build pass, the module's screens pass the browser
checks from Tasks 3–9 that apply, and it is committed as "Screens: <module> on MUI".

- Task 11: `auth` and `src/app/(public)` pages
- Task 12: `home`, `dashboard` (Material cards for the figures, no gradients)
- Task 13: `patients`
- Task 14: `appointments`, `queue`, `schedules`, `doctors`. The queue keeps the
  `numeral`/`numeralNow` variants and the marker sweep, which moves to a `keyframes`
  in `sx`.
- Task 15: `clinical` (may be split: consultation editor, prescriptions, history)
- Task 16: `pharmacy`
- Task 17: `billing`, including print layouts (print preview of invoice, receipt and
  prescription match today's content)
- Task 18: `reports` (`charts.tsx` colours come from `theme.palette`)
- Task 19: `admin`
- Task 20: `audit`
- Task 21: `account`

## Phase 3: cleanup (outline)

- Task 22: Remove `tailwindcss`, `@tailwindcss/postcss` (and `postcss.config.mjs` if
  nothing else uses it), `radix-ui`, `lucide-react`, the Atkinson fontsource packages,
  `clsx` and `src/lib/cn.ts` if unused, and the `@theme`/layer/legacy-token parts of
  `globals.css`. Check: `grep -rn "tailwind\|radix-ui\|lucide-react\|className=\"" src`
  finds nothing unintended, and typecheck, lint, build and a route sweep pass.
- Task 23: Rewrite `DESIGN.md` for the Material system:
  - the palette table with measured ratios (from `check:contrast` output), the type
    scale, shapes and density;
  - the component and import rule from the spec;
  - the hospital rules.

  Update the `CLAUDE.md` lines that mention Tailwind/Radix (stack line, "UI primitives
  come from …" rule) and the `ui-ux-designer` agent description. Commit.
