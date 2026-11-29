# Design and conventions

The product: one hospital's ERP, used all day at desks by front desk, doctors, nurses,
cashiers, pharmacists and administrators. Its job is to move patients through the day
without mistakes. The look takes its cues from the ward and the paper record, not from
SaaS dashboards.

## Tokens (src/app/globals.css)

| Token | Hex | Use |
|---|---|---|
| `paper` | `#F3F5F2` | Page background, sidebar |
| `surface` | `#FFFFFF` | Panels, inputs, dialogs |
| `ink` / `ink-2` / `ink-3` | `#17201C` / `#46524D` / `#5F6A65` | Text, secondary text, meta |
| `rule` / `rule-strong` | `#D9DFDB` / `#B9C3BE` | Hairlines and table rules; never a control's only boundary |
| `control` | `#858F8A` | Borders of inputs, selects, checkboxes and secondary buttons |
| `scrub` | `#0E5A4A` | Primary actions, active nav, focus ring |
| `marker` | `#F4D35E` | Only for "with the doctor now" |
| `marker-ink` | `#A88412` | The marker as a small status dot (`StatusMark tone="marker"`) |
| `alert` | `#B3261E` | Allergies, destructive actions, unpaid, errors |
| `caution` | `#8A5100` | Waiting, low stock, partly paid, warnings |
| `calm` | `#2F5D8A` | Booked, informational notices |

Contrast is part of the token, not of the call site. Every text token passes WCAG AA
(4.5:1) on `paper`, `paper-2` and `surface`: `ink-3` is 5.1 on paper, 4.75 on paper-2,
5.6 on surface. `control` gives a control's boundary 3:1 (WCAG 1.4.11): 3.3 on surface,
3.0 on paper. `marker-ink` is 3.5:1 on surface; the marker block itself is a background
behind `ink` text. Check a new token against all three backgrounds before adding it.

Type: **Atkinson Hyperlegible Next** for everything; **Atkinson Hyperlegible Mono** only
for identifiers (`P-000123`, `INV-000042`, batch numbers, ICD-10 codes, request IDs)
through `<Ident>`. Tabular figures in tables, money and times.

Weights: 400 body, 500 for emphasis, 600 for headings and buttons. Hierarchy comes
from size and colour, not heavier weights. The only exception is the queue numerals,
the product's one bold element (800 for the board's numerals, 700 for the smaller ones
in lists). Printed documents (prescriptions, invoices, receipts) use the same weights:
600 for headings and totals, never 700. `font-bold` anywhere else is drift.

Radii: 4px small marks, 6px controls, 10px panels and dialogs.

## Rules

1. **The record is the interface.** Ruled tables (`Table`, `TR`, `TD`) with hairlines.
   Use a `Section` panel only when the grouping is real. No grids of identical cards, no
   big-number stat tiles with gradients.
2. **One bold thing.** The queue numbers and the marker highlight for the patient with
   the doctor. Nothing else competes with them.
3. **Status is text first.** `StatusMark` (small square plus the word). Never colour alone.
4. **Identifiers are never truncated** and use `<Ident>`; add `copy` where people need to
   read them out or paste them.
5. **The server's sentence is the message.** Show `error.detail` verbatim via
   `ErrorNotice`/`FormError`; it carries the request reference. Never invent hints the
   API deliberately withholds (login, forgot password).
6. **Copy:** sentence case, plain verbs, no ALL CAPS labels, no eyebrow labels, no
   emoji, no arrows appended to buttons. A button says what happens ("Take payment"), and
   the toast echoes it ("Payment taken").
7. **Motion:** only in response to an action, plus the single marker sweep on the queue.

### Decisions

- **Balance due is ink, `font-semibold`, labelled "Balance due".** Red money means a
  negative amount (`MoneyText` does it); a red positive balance read as a refund owed.
- **Status tones on clinical records.** "Active" is scrub, as for every record, but an
  active allergy is alert (the allergy token). A draft consultation is neutral: it is a
  state, not a warning, and caution already means "Waiting".
- **"Deactivated", never "inactive",** for reference records and accounts that are
  switched off (`activeStatusLabel`), in marks, filters, hints and notices alike.

## Interaction and accessibility

- **Focus.** Every control shows a visible focus indicator: the global 2px scrub outline,
  or for text controls a 2px scrub boundary (alert when invalid). Never remove one
  without a replacement. The shell has a "Skip to content" link to `<main id="main">`.
- **Sticky things never hide focus.** The page keeps `scroll-padding-top` clear of the
  sticky header; a bottom save bar is `StickyActionBar`, which sets the bottom padding
  while it is on screen.
- **Disabled with a reason.** `<Button disabledReason="...">` (or `<WithReason>` around a
  Button): the button stays focusable with `aria-disabled`, the reason is its
  description, and the tooltip opens on hover, focus, click and tap.
- **Patient identity at the moment of action.** Wherever a patient is booked, checked
  in, prescribed for, dispensed to or charged, show `PatientIdentity` (name, number,
  sex, age, phone), not the name alone. Dialog titles name the patient; descriptions
  carry `PatientIdentity size="sm"`.
- **Irreversible actions.** A confirm states the consequence in `consequence`: what
  happens, to whom, and whether it can be undone. The cancel button says "Go back".
  Forms whose submit creates a permanent record use `onKeyDown={preventEnterSubmit}`.
  Dialogs holding typed work pass `confirmDiscard={isDirty}`; pages holding it call
  `useUnsavedChangesGuard(dirty)`.
- **Search-and-choose** is `Combobox`: it can't choose from results that don't answer
  the text in the box (`settled`), and announces the result count.
- **Live regions.** Field errors are not live (focus moves to the first one). Form-level
  errors are `FormError` (alert). A notice that appears after an action uses
  `Notice live`: "assertive" when the person must act first (a write that may or may
  not have gone through), "polite" otherwise.
- **Toasts** echo the button and sit bottom-left, lifted clear of a sticky bar (top on
  phones), away from right-aligned actions. Errors use `apiErrorToast(err)`: the
  server's sentence, the full reference, 10 seconds, a close button.
- **Narrow widths.** Nothing scrolls the page sideways at 390px. `Section` has
  `min-w-0`; feature grids say `grid-cols-1` before their `lg:` template; wide tables
  scroll in their own box (`<Table label="...">` makes that box keyboard-scrollable).

## Code conventions

- Every route file in `src/app/**/page.tsx` is a server component that renders one client
  component from `src/features/<module>/<Name>Page.tsx`. Feature files start with
  `"use client"`.
- Wrap each page in `<Guard all={[...]} any={[...]} doctor orDoctor={id}>` from
  `@/components/shell/Guard` (`orDoctor`: also allowed for that doctor themself). Inside, hide controls the user can never use
  (`useAuth().can`, `<Can>`), and disable with `<WithReason reason="...">` what they
  can't use right now (guide 5.2, 5.3).
- Data: TanStack Query. Each module keeps its keys and hooks in
  `src/features/<module>/api.ts`. Use `api.get/post/patch/put/delete` from
  `@/api/client`; it handles tokens, refresh, the safe 409 retry and error shapes.
  Shared reference data lives in `@/api/lookups` (including `useAllUsers`); data read by
  more than one module has one cache in `src/api` (`@/api/prescriptions`). Walk a paged
  list with `fetchAllPages` from `@/api/paging`.
- Forms: react-hook-form + zod, rules from guide section 8. Map 422s with
  `applyServerErrors` (or `serverFormError` for a `FormError`), all in `@/lib/forms`.
  PATCH bodies come from `changedFields`. Disable submit while sending (`loading`).
  Use `useWatch({ control, name })`, not `watch()`.
- Shared helpers live in `src/lib`, never in another feature's folder: `hooks`
  (`useCooldown`, `useMeasuredWidth`, `useUnsavedChangesGuard`), `medicine`
  (`medicineLabel`, `durationText`, `formatDosage`), `time` (`isValidDay`, `ageText`),
  `url` (`safeNext`), `labels` (`permissionMeaning`, `areaLabel`, `stockStatusLabel`).
- **Never blind-retry money, dispensing or stock writes** (guide 9.3). On
  `error.networkError`, tell the user to reload and check, and refetch.
- Money stays a string. Previews use `toCents`/`fromCents`; display with `<MoneyText>`
  and the response's `currency`; before a response has one, `config.currency`
  (`NEXT_PUBLIC_CURRENCY`, the default of `formatMoney`). Never write "BDT".
- Date entry is `<DateInput>` (repeats the day in words under the box); a link in text or a meta line is `<TextLink>`.
- Time: display with `<DateTimeText>`, `<DayText>`, `formatTime`; "today" is
  `useHospitalToday(serverToday)`. Call `setHospitalZone(response.timezone)` when a
  response reports it.
- Polling (`refetchInterval`) only where guide 9.1 says; TanStack pauses it in hidden tabs.
- No clinical text in localStorage or URLs.
