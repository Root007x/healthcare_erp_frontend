# Design and conventions

The product: one hospital's ERP, used all day at desks by front desk, doctors, nurses,
cashiers, pharmacists and administrators. Its job is to move patients through the day
without mistakes. The look takes its cues from the ward and the paper record, not from
SaaS dashboards.

## Tokens (src/app/globals.css)

Contrast is part of the token, not of the call site. The ratios below are measured
(WCAG 2.x) against the three backgrounds a token can sit on. Text needs 4.5:1; a
control's boundary or a meaningful mark needs 3:1. Check a new token against all three
before adding it, and change this table, `globals.css` and the primitives together.

| Token | Hex | Use | On `paper` / `paper-2` / `surface` |
|---|---|---|---|
| `paper` | `#F3F5F2` | Page background, sidebar | (background) |
| `paper-2` | `#E9EDE9` | Hover and quiet fills, the disabled-with-reason button | (background) |
| `surface` | `#FFFFFF` | Panels, inputs, dialogs | (background) |
| `ink` | `#17201C` | Text | 15.2 / 14.1 / 16.7 |
| `ink-2` | `#46524D` | Secondary text | 7.44 / 6.90 / 8.16 |
| `ink-3` | `#5F6A65` | Meta, placeholders, hints; a control boundary on a tinted fill | 5.13 / 4.75 / 5.62 |
| `rule` | `#D9DFDB` | Hairlines between rows; never a control's only boundary | 1.23 / 1.14 / 1.35 |
| `rule-strong` | `#B9C3BE` | Table header rule, empty-state dashes; never a control's boundary | 1.65 / 1.53 / 1.81 |
| `control` | `#858F8A` | Borders of inputs, selects, checkboxes, secondary and slot buttons | 3.04 / **2.82** / 3.34 |
| `scrub` | `#0E5A4A` | Primary actions, active nav, focus ring, links | 7.42 / 6.88 / 8.14 |
| `scrub-hover` / `scrub-ink` | `#0A4A3C` / `#0B4A3D` | Primary hover / pressed; scrub text on `scrub-soft` | white on them 10.2 |
| `scrub-soft` | `#E3EFEA` | Highlighted option or menu item (with a 3px scrub bar) | (background) |
| `marker` | `#F4D35E` | Only for "with the doctor now" (a background behind `ink`, 11.4:1) | (background) |
| `marker-soft` | `#FBEFC0` | Rows of the patient with the doctor in lists | (background) |
| `marker-ink` | `#A88412` | The marker as a small status square | 3.21 / **2.97** / 3.52 |
| `alert` | `#B3261E` | Allergies, destructive actions, unpaid, errors, negative money | 5.96 / 5.53 / 6.54 |
| `alert-hover` | `#951F18` | Danger button hover | white on it 8.44 |
| `caution` | `#8A5100` | Waiting, low stock, partly paid, warnings | 5.88 / 5.45 / 6.45 |
| `calm` | `#2F5D8A` | Booked, informational notices | 6.27 / 5.81 / 6.88 |
| `alert-soft` / `caution-soft` / `calm-soft` | `#FBE9E7` / `#FDF1DC` / `#E6EEF6` | Notice and banner fills | (background) |

White on `scrub`, `alert`, `caution` and `calm` is 8.14, 6.54, 6.45 and 6.88.

**On the soft fills** (`*-soft`, `marker-soft`) text keeps AA: `ink-3` is 4.76 to 5.03,
`ink-2` 6.9 or more, and `alert`, `caution` and `calm` text 5.4 or more. But `control` is
2.83 to 2.99 there, under 3:1, so a secondary button or field on a tinted fill takes an
`ink-3` boundary (4.76 or more). `Notice` does this for anything inside it
(`[&_.border-control]:border-ink-3`), and so do the marker-soft rows. `control` is also
2.82 on `paper-2`: don't put bordered controls on `paper-2`. `marker-ink` is 2.97 on
`paper-2`, fine on its own rows (3.05 on `marker-soft`) and on paper or surface.

### Type

**Atkinson Hyperlegible Next** for everything; **Atkinson Hyperlegible Mono** only for
identifiers (`P-000123`, `INV-000042`, batch numbers, ICD-10 codes, request IDs) through
`<Ident>` (0.92em of the text around it). Tabular figures in tables, money, times and
quantities.

| Token | Size / line height | Use |
|---|---|---|
| `text-xs` | 12.48px / 17.6px | Table headers, hints, meta under a value |
| `text-sm` | 14px / 20.8px | Tables, labels, buttons, secondary text, generic names |
| `text-base` | 15.2px / 23.2px | Body, inputs |
| `text-lg` | 17.2px / 24px | Section and dialog titles |
| `text-xl` | 21.6px / 28.8px | The patient a screen is about, totals |
| `text-2xl` | 28px / 35.2px, -0.01em | Page titles (`h1`); the tracking is in the token |
| `text-numeral` / `-lg` | 36px / 48px, line height 1 | Waiting numbers on the queue (phone / from `sm`) |
| `text-numeral-now` / `-now-lg` | 60px / 72px, line height 1 | The number with the doctor now |

No other sizes. Print uses points (`text-[10pt]` and so on) inside the print layouts only.

Weights: 400 body, 500 for emphasis, 600 for headings and buttons. Hierarchy comes
from size and colour, not heavier weights. The only exception is the queue numerals,
the product's one bold element (800 for the board's numerals, 700 for the smaller ones
in lists and on the appointment page). Printed documents (prescriptions, invoices,
receipts) use the same weights: 600 for headings and totals, never 700. `font-bold`
anywhere else is drift.

### Spacing

A 4px scale (Tailwind steps). Use the step for the role, not the number that happens to
fit.

| Role | Step | px | Where it lives |
|---|---|---|---|
| Inline: icon to text, mark to word, label to control | `0.5`, `1`, `1.5`, `2` | 2 to 8 | Button `gap-1.5`, `StatusMark` `gap-1.5`, `Field` label `mb-1.5`, hint `mt-1` |
| Tight component step, never layout | `2.5` | 10 | `Notice` `gap-2.5`, `TD` `py-2.5`, menu items `px-2.5` |
| Control and cell padding | `3` | 12 | inputs and `TH`/`TD` `px-3` |
| Between fields; toolbar to table | `4` | 16 | form grids `gap-4`, `Toolbar` `mb-4` |
| Panel padding | `4`, `5` from `sm` | 16, 20 | `Section`, dialogs `px-5`, `StickyActionBar` |
| Between sections on a page | `5` | 20 | page stacks `space-y-5` / `gap-5`, `TabList` `mb-5` |
| Page header to content | `6` | 24 | `PageHeader` `mb-6` |
| Page gutter | `4`, `6`, `8` | 16 to 32 | `main` `px-4 sm:px-6 lg:px-8` |

Arbitrary values (`p-[13px]`, `mb-[1.375rem]`) are drift. A measure for prose is fine
(`max-w-[70ch]`), and so are print sizes in mm.

Radii: 2px the status square (`rounded-xs`), 4px small marks (`rounded-sm`), 6px controls
(`rounded-md`), 10px panels and dialogs (`rounded-lg`).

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

8. **Placeholders only in search boxes.** An example in a placeholder looks typed in
   (`ink-3` is AA on purpose). Examples go in the `Field` hint: "Like 1 tablet or 5 ml".
9. **Dates people type are said back in words.** `<DateInput>` repeats the day under the
   box ("Sunday, 3 April 1988"): the browser draws the box in its own locale's order.
10. **Links in text look like links.** `<TextLink>`: scrub, underlined. Record names in
    table rows stay plain ink; the row is the context.
11. **"Go back" beside an action that can't be undone** (payment, refund, stock adjustment,
    receiving stock, any `ConfirmDialog`). "Cancel" next to "Refund" reads as cancelling
    the payment.
12. **Red money means a negative amount.** `MoneyText` colours negatives; nothing else
    makes money red.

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
  description, and the tooltip opens on hover, focus, click and tap. It is drawn with
  tokens, not opacity: `ink-3` on `paper-2` (4.75:1), the one look for "not now". Plain
  `disabled` and `loading` fade, which is fine for a moment.
- **Highlighted options.** A highlighted menu item, combobox option or dropdown result is
  `scrub-soft` with a 3px scrub bar on its left (`Menu`, `Combobox`). A grey tint alone is
  about 1.2:1 and doesn't show.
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
  A prose column in a wide table keeps `min-w-56`, so it doesn't wrap a word per line.
- **Toolbars and date fields.** `DateInput` reserves a 20px line under its box for the
  day in words. In a bottom-aligned toolbar give the items beside it `pb-5` (a checkbox
  `pb-7.5`); a form whose hint may wrap is top-aligned instead, with the button at `mt-6.5`
  (level with the box under a label).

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
