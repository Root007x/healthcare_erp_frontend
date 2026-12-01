# Design and conventions

The product: one hospital's ERP, used all day at desks by front desk, doctors, nurses,
cashiers, pharmacists and administrators. Its job is to move patients through the day
without mistakes. The look is **Material Design** (Material 3-leaning) built with
**MUI**, at compact density, with the hospital's safety signals kept on top.

## Palette (src/theme/tokens.ts)

One file holds every colour; `src/theme/theme.ts` turns it into the MUI palette.
Contrast is part of the token, not of the call site: `npm run check:contrast` measures
every pair below (WCAG 2.x) and fails under the floor. Text needs 4.5:1; a control's
boundary or a meaningful mark needs 3:1. Add a token only together with its pairs in
`scripts/check-contrast.ts`, and change this table with it.

| Token | Hex | Palette key | Use | On `background` / `surface` / `surfaceContainerLow` / `surfaceContainerHigh` |
|---|---|---|---|---|
| `background` | `#F4FBFA` | `background.default` | Page background, navigation drawer | (background) |
| `surface` | `#FFFFFF` | `background.paper` | Cards, inputs, dialogs, menus | (background) |
| `surfaceContainerLow` / `surfaceContainer` / `surfaceContainerHigh` | `#EEF5F4` / `#E9EFEE` / `#E3EAE9` | `surfaces.low` / `.container` / `.high` | Quiet fills; `high` is the disabled-with-reason fill | (background) |
| `onSurface` | `#161D1D` | `text.primary` | Text | 16.31 / 17.11 / 15.48 / 14.02 |
| `onSurfaceVariant` | `#3F4948` | `text.secondary` | Secondary text | 8.87 / 9.30 / 8.42 / 7.62 |
| `onSurfaceMuted` | `#5A6463` | `text.muted` | Meta, placeholders, hints; a control boundary on a tinted fill | 5.83 / 6.11 / 5.53 / 5.01 |
| `outline` | `#6F7979` | `outline.main` | Boundaries of inputs, selects, outlined buttons | 4.27 / 4.48 / 4.05 / – |
| `outlineVariant` | `#D5DEDD` | `divider`, `outline.variant` | Hairlines between rows; never a control's only boundary | (hairline) |
| `outlineStrong` | `#B4BFBE` | `outline.strong` | Table header rule, disabled-with-reason inset | (hairline) |
| `primary` | `#00696B` | `primary.main` | Primary actions, active navigation, focus ring, links | 6.19 / 6.50 / 5.88 / 5.32 |
| `primaryHover` | `#00585A` | `primary.dark` | Filled button hover | white on it 8.26 |
| `primaryContainer` / `onPrimaryContainer` | `#CCE8E7` / `#004F51` | `primary.container` / `.onContainer` | Active nav pill, highlighted option, "completed" chip | 7.27 between them |
| `error` | `#B3261E` | `error.main` | Allergies, destructive actions, unpaid, errors, negative money | 6.23 / 6.54 / 5.91 / 5.36 |
| `warning` | `#8A5100` | `warning.main` | Waiting, low stock, partly paid, a draft consultation, an amount still owed, warnings | 6.15 / 6.45 / 5.83 / 5.28 |
| `info` | `#2F5D8A` | `info.main` | Booked, informational notices | 6.56 / 6.88 / 6.22 / 5.64 |
| `errorContainer` / `warningContainer` / `infoContainer` | `#F9DEDC` / `#FFE3C4` / `#DCE8F7` | `*.container` | Notice, chip and banner fills | (background) |
| `marker` | `#F4D35E` | `marker.main` | Only "with the doctor now" (behind `onSurface`, 11.4:1) | (background) |
| `markerContainer` | `#FBEFC0` | `marker.container` | Rows of the patient with the doctor | (background) |
| `markerInk` | `#A88412` | `marker.ink` | The marker as a small status dot (3.05 on `markerContainer`) | 3.35 / 3.52 / – / – |
| `inverseSurface` / `inverseOnSurface` | `#2B3231` / `#ECF2F1` | `surfaces.inverse` / `.onInverse` | Snackbars, tooltips | 11.56 between them |

White on `primary`, `error`, `warning` and `info` is 6.50, 6.54, 6.45 and 6.88.

**On the tinted fills** (`*Container`, `markerContainer`) text keeps AA: `text.muted` is
4.73 to 5.30, and `error`, `warning` and `info` text 5.1 or more. But `outline` is under
3:1 there, so a bordered control on a tinted fill takes the `text.muted` boundary.
`Notice` does this for anything inside it, and so do the marker rows. Don't put bordered
controls on `surfaceContainerHigh`.

## Type (src/theme/theme.ts)

**Roboto** for everything; **Roboto Mono** only for identifiers (`P-000123`,
`INV-000042`, batch numbers, ICD-10 codes, request IDs) through `<Ident>` (the `mono`
variant, 0.92em of the text around it). Both are self-hosted (fontsource; the CSP allows
fonts from `self` only). Tabular figures in tables, money, times and quantities.

| Variant | Size / line height | Use |
|---|---|---|
| `caption` | 0.78rem / 1.1rem | Table headers, hints, meta under a value |
| `body2` | 0.875rem / 1.3rem | Tables, labels, buttons, secondary text |
| `body1` | 0.95rem / 1.45rem | Body, inputs |
| `h2` | 1.125rem / 1.5rem | Section, card and dialog titles |
| `subtitle1` | 1.35rem / 1.8rem | The patient a screen is about, totals |
| `h1` | 1.75rem / 2.2rem, -0.01em | Page titles |
| `numeral` | 2.25rem (3rem from `sm`), 800 | Waiting numbers on the queue |
| `numeralNow` | 3.75rem (4.5rem from `sm`), 800 | The number with the doctor now |

No other sizes. Print layouts use points (`fontSize: "10pt"`) inside the print views only.

Weights: 400 body, 500 for emphasis, headings and buttons (Material's Medium; Roboto has
no 600). Hierarchy comes from size and colour, not heavier weights. The only exception
is the queue numerals, the product's one bold element (800).

## Shape, density and spacing

- **Density is compact:** every field, select and button defaults to `size="small"`
  (fields about 40px, buttons 32 / 36 / 40px for `sm` / `md` / `lg`, table rows about
  36px). Touch targets on phones still reach 40px through padding.
- **Shapes:** buttons are pills; text fields 4px (Material outlined); chips and menu
  items 8px; cards and notices 12px; dialogs 28px (full screen on phones).
- **Spacing:** MUI's 8px unit (`sx={{ p: 2 }}` is 16px; half steps for 4px). Between
  fields 2 (16px); panel padding 2, 2.5 from `sm`; between sections 2.5; page header to
  content 3; page gutter 2 / 3 / 4.
- In `sx`, a number for `borderRadius` is multiplied by the 12px theme radius: write
  pixel strings (`"8px"`). A number up to 1 for `width`/`height` is a fraction (`1` is
  100%): write `"1px"`.
- Breakpoints: `sm` 640, `md` 768, `lg` 1024, `xl` 1280.

## Rules

1. **The record is the interface.** Ruled tables (`Table`, `TR`, `TD`) with hairlines.
   Cards (`Section`) group what belongs together; the dashboard's figures may be cards.
   No gradients.
2. **One bold thing.** The queue numbers and the marker highlight for the patient with
   the doctor (its sweep is the only orchestrated motion). Nothing else competes. In a
   table, that patient's row is `<TR marker>`: the marker container, `text.muted`
   boundaries on its controls, and its status chip on the surface.
3. **Status is text first.** `StatusMark` is a small tonal chip with a dot and the word,
   rendered as a `<span>` so it fits in a sentence. Never colour alone.
4. **Identifiers are never truncated** and use `<Ident>`; long ones (a UUID) may wrap.
   Add `copy` where people need to read them out or paste them.
5. **The server's sentence is the message.** Show `error.detail` verbatim via
   `ErrorNotice`/`FormError`; it carries the request reference. Never invent hints the
   API deliberately withholds (login, forgot password).
6. **Copy:** sentence case (buttons are not uppercased), plain verbs, no ALL CAPS labels,
   no emoji, no arrows appended to buttons. A button says what happens ("Take payment"),
   and the toast echoes it ("Payment taken").
7. **Motion:** Material transitions in response to an action, plus the marker sweep.
8. **Placeholders only in search boxes.** Examples go in the `Field` hint.
9. **Dates people type are said back in words.** `<DateInput>` repeats the day under the
   box ("Sunday, 3 April 1988").
10. **Links in text look like links.** `<TextLink>`: primary, underlined. Record names in
    table rows stay plain text; the row is the context.
11. **"Go back" beside an action that can't be undone** (payment, refund, stock
    adjustment, receiving stock, any `ConfirmDialog`).
12. **Red money means a negative amount.** `MoneyText` colours negatives; nothing else
    makes money red. Amber money means an amount still owed (`MoneyText owed`).
13. **Charts are MUI X Charts in a card.** One chart per `ChartCard` (dashboard) with a
    heading and a one-line subtitle. Colours come from `theme.palette`, never hex in
    features; status charts reuse the status tones (the marker as `marker.ink`, cancelled
    as `outline.main`, so a slice shows on white). Every series is named in a legend with
    its value, the drawing has an `aria-label` summary, and the same numbers sit in a
    visually hidden table. Money is plotted from `toCents` and every label is formatted
    from the string with `formatMoney`. A chart says its empty state in a sentence
    instead of drawing an empty axis.

### Decisions

- **An amount still owed is caution (amber), weight 500.** The headline "Balance due" or
  "Still owed" figure is `<MoneyText owed>`: amber above zero, body colour at zero, so
  "nothing owed" reads calm. The test is `toCents(amount) > 0n`, never a float, and a
  void invoice is never owed. Red stays for negative amounts (rule 12), because a red
  positive balance read as a refund owed. In tables the status chip carries the tone and
  the balance column is only weight 500 when owed; an amber figure beside a red "Unpaid"
  chip would send two signals. Print views stay black.
- **Status tones on clinical records.** "Active" is primary, but an active allergy is
  alert (error) everywhere: the history chip, and every allergy name in the allergy
  banner and the consultation's sticky line, whatever its severity. Severity stays
  visible as words after the name ("(mild)"). A draft consultation is caution until it is
  signed.
- **"Inactive", never "Deactivated",** for the state of a record or account that is
  switched off: `activeStatusLabel`, "Include inactive" / "Show inactive" filters,
  "(inactive)" after a name, "This medicine is inactive". The verb stays on the action:
  the button says "Deactivate", and its toast echoes it ("Service deactivated").
- **Disabled with a reason keeps AA**, not Material's 38% fade: `text.muted` on
  `surfaceContainerHigh` (5.01:1) with an `outline.strong` inset. Plain `disabled` and
  `loading` fade, which is fine for a moment. Disabled menu items stay at full opacity in
  `text.muted`.
- **The search box is a Material-styled combobox** (`Combobox`), not MUI Autocomplete:
  its own logic keeps a fast typist from choosing a result of an earlier query.
- **Checkboxes are real inputs under Material icons** (`Checkbox`), so react-hook-form can
  set them directly; radios in forms are native inputs with the primary accent colour.

## Interaction and accessibility

- **Focus.** Every focusable element shows a visible ring: MUI controls their own (2px
  primary outline), everything else the baseline `:focus-visible` rule. Inside clipping
  strips (tabs) it is drawn inset. The shell has a "Skip to content" link to
  `<main id="main">`.
- **Sticky things never hide focus.** The page keeps `scroll-padding-top` clear of the
  sticky app bar; a bottom save bar is `StickyActionBar`, which sets the bottom padding
  while it is on screen.
- **Disabled with a reason.** `<Button disabledReason="...">` (or `<WithReason>`): the
  button stays focusable with `aria-disabled`, the reason is its description, and the
  tooltip opens on hover, focus, click and tap.
- **Highlighted options.** A highlighted menu item, combobox option or picker result is
  `primary.container` with a 3px primary bar on its left.
- **Patient identity at the moment of action.** Wherever a patient is booked, checked
  in, prescribed for, dispensed to or charged, show `PatientIdentity`, not the name
  alone. Dialog titles name the patient; descriptions carry `PatientIdentity size="sm"`.
- **Irreversible actions.** A confirm states the consequence in `consequence`. The
  cancel button says "Go back" (a dialog that only edits says "Cancel"), left of the
  action, in the dialog's `footer`. A form dialog passes its buttons as `footer` and
  points the submit at the form (`<Button type="submit" form="adjust-form">`), so the
  actions sit pinned under the body like `ConfirmDialog`'s, at the foot of a phone's full
  screen, never mid-body. Forms whose submit creates a permanent record use
  `onKeyDown={preventEnterSubmit}`. Dialogs holding typed work pass
  `confirmDiscard={isDirty}`; pages holding it call `useUnsavedChangesGuard(dirty)`.
- **Dialogs** remember their opener as they open and return focus to it as they close
  (or to `returnFocusTo` when the opener is gone), also when the caller unmounts them.
- **Live regions.** Field errors are not live (focus moves to the first one). Form-level
  errors are `FormError` (alert). A notice that appears after an action uses
  `Notice live`, rendered once so its region exists before the message: "assertive" when
  the person must act first, "polite" otherwise. A quiet `Notice` is `role="note"`.
- **Toasts** are Material snackbars (inverse surface) bottom-left, lifted clear of a
  sticky bar (top on phones). Errors use `apiErrorToast(err)`.
- **Narrow widths.** Nothing scrolls the page sideways at 390px. Wide tables scroll in
  their own box (`<Table label="...">` makes that box keyboard-scrollable).

## Code conventions

- Every route file in `src/app/**/page.tsx` is a server component that renders one client
  component from `src/features/<module>/<Name>Page.tsx`. Feature files start with
  `"use client"`.
- **Styling is MUI only:** `sx` and the theme. No Tailwind, no CSS modules, no global
  classes (a few hook classes stay for CSS selectors: `billing-print-root`, `when-open`
  / `when-closed` in `<details>`). Colours come from palette keys (`"text.muted"`,
  `"primary.container"`), never hex values in features.
- **What features import:** MUI's layout and plain display pieces directly (`Box`,
  `Stack`, `Grid`, `Typography`, `Divider`, `Card` for simple grouping, `ButtonBase` for a
  custom choice). Anything that carries a hospital rule goes through `@/components/ui`:
  buttons (disabled-with-reason, loading), fields and forms, dialogs, status chips,
  tables, money, time, identifiers and patient identity. Shared components take `sx`.
- Icons are `@mui/icons-material`, the Rounded set, imported one per file
  (`import EditRounded from "@mui/icons-material/EditRounded"`).
- Wrap each page in `<Guard all={[...]} any={[...]} doctor orDoctor={id}>`. Inside, hide
  controls the user can never use (`useAuth().can`, `<Can>`), and disable with a reason
  what they can't use right now (guide 5.2, 5.3).
- Data: TanStack Query, keys and hooks in `src/features/<module>/api.ts`, requests through
  `api.get/post/patch/put/delete` from `@/api/client`; shared reference data in
  `@/api/lookups`; paged lists with `fetchAllPages`.
- Forms: react-hook-form + zod, rules from guide section 8. Map 422s with
  `applyServerErrors` (or `serverFormError`), PATCH bodies from `changedFields`. Use
  `useWatch({ control, name })`, not `watch()`.
- **Never blind-retry money, dispensing or stock writes** (guide 9.3).
- Money stays a string; display with `<MoneyText>` and the response's `currency`. Time:
  `<DateTimeText>`, `<DayText>`, `formatTime`; "today" is `useHospitalToday(serverToday)`.
- No clinical text in localStorage or URLs.
