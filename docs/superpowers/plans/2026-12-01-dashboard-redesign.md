# Dashboard redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-width dashboard with larger figure cards and MUI charts: today's appointments, each doctor's load today, and 7-day revenue and patient trends.

**Architecture:** `/dashboard` keeps its 60s poll and feeds the figures, the donut and today's money. Three report queries (today's appointments by doctor, 7-day revenue, 7-day patients) go through a report cache shared with the Reports page, which moves to `src/api/reports.ts`. Every report-backed card owns its own loading, error, empty and forbidden states.

**Tech Stack:** Next 16, React 19, MUI 9.6, `@mui/x-charts` 9.18.1 (new), TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-01-dashboard-redesign-design.md`

## Global Constraints

- No test suite. Every task passes `npm run typecheck`, `npm run lint` and `npm run check:contrast`, plus a browser check under `npm run dev:mock` (running on http://localhost:3100).
- Styling is `sx` and the theme only. Chart colours come from `theme.palette`, never from hex values in feature code.
- Money stays a string. Convert it with `Number(fromCents(toCents(x)))` only to plot, and format every label with `formatMoney` (`src/lib/money.ts`). The currency is `config.currency`.
- "Today" and the 7 days (today minus 6 through today) come from `useHospitalToday(data?.today)` and `addDays` (`src/lib/time.ts`).
- Permissions: money cards and revenue only with `reports:financial`. Doctor load and patients need `reports:operational`, which the page already requires.
- Report queries aren't polled. Refresh refetches `/dashboard` and the three reports.
- Install with `npm install --save-exact @mui/x-charts@9.18.1`.

## Review Focus

1. **A quiet day or week** (0 appointments, all-zero days): each card shows its empty sentence, never an empty axis or a blank donut. Check by setting `__mockApi.db` appointments to `[]`.
2. **`reports:operational` without `reports:financial`** (`manager@` or `doctor@`, check `src/mocks/fixtures.ts`): no money cards, no revenue card, no `/reports/revenue` request in the network log.
3. **One report fails** (503 or offline, by temporarily returning 503 from the mock handler): only that card shows `ErrorNotice` with retry, and the figures and the other charts stay.
4. **Negative net collected** (refunds above collections): the revenue axis goes below zero and the labels show the minus sign from `formatMoney`.
5. **Many doctors or long names** (8+ rows): the doctor chart grows in height (about 36px a row) instead of squashing, and names aren't cut off mid-word without a tooltip.

---

### Task 1: Shared report cache and the chart library

**Files:**
- Create: `src/api/reports.ts`, holding what `src/features/reports/api.ts` holds today, unchanged.
- Delete: `src/features/reports/api.ts`
- Modify: `src/features/reports/ReportsPage.tsx` (import path), `package.json`, `package-lock.json`

**Interfaces:**
- Produces: `useReport<N extends ReportName>(name, from, to, enabled)`, `reportKeys`, `ReportName`, `ReportMap` from `@/api/reports`.

- [ ] Install `@mui/x-charts@9.18.1` exactly.
- [ ] Move the module and update the import. Then `grep -rn "features/reports/api" src` returns nothing.
- [ ] Run typecheck, lint and `npm run build`. Expect them to pass.
- [ ] Browser: `/reports` as `admin@` still renders all four reports.
- [ ] Commit: "Reports: share the report cache under src/api; add @mui/x-charts".

### Task 2: Full-width layout, figure cards, chart card frame

**Files:**
- Modify: `src/features/dashboard/DashboardPage.tsx`. Remove `maxWidth: 768`. Keep the header and the `Guard`. Lay out the grid from the spec.
- Create: `src/features/dashboard/FigureCards.tsx`. It holds one row of cards in a responsive grid (6 across at `lg` with money, 5 without, 3 at `sm`, 2 at `xs`). Each card has an icon (`@mui/icons-material` Rounded), a one-line label and a number at about 2rem. The low-stock and expiring cards keep their links and warning tone. "Collected today" (`money.collected`) appears only when `money` is present.
- Create: `src/features/dashboard/ChartCard.tsx`.
- Move today's money ledger (`MoneyPart`, `Ledger`, `LedgerRow`) into `src/features/dashboard/MoneyToday.tsx` unchanged.

**Interfaces:**
- Produces: `ChartCard({ title, subtitle?, query?, isEmpty?, emptyText?, summary, table, children })`.
  - With `query` (a TanStack result), it renders `LoadingBlock` while pending and `ErrorNotice` with retry on error.
  - It renders **nothing** on an `ApiError` with status 403.
  - It renders `emptyText` when `isEmpty`.
  - Otherwise it renders `children` in a `role="img"` box with `aria-label={summary}`, followed by `table` inside `visuallyHidden` (from `src/theme/visuallyHidden.ts`).
- Produces: `DashboardRefresh`: the Refresh button calls `refetch()` on `/dashboard` and `qc.invalidateQueries({ queryKey: reportKeys.all })`.

- [ ] Build the layout, then check it at 1440, 1280 and 390px. There must be no empty right-hand band at 1440 and no sideways scroll at 390.
- [ ] Run typecheck and lint.
- [ ] Commit: "Dashboard: full-width layout and figure cards".

### Task 3: Today's charts

**Files:**
- Create: `src/features/dashboard/AppointmentsDonut.tsx`, a `PieChart` with `innerRadius`. The total sits in the centre. Segments are in `STATUS_ORDER` and use the existing status colours, except two swaps so a segment edge stays visible on white: `markerInk` replaces `marker`, and `outline` replaces `outlineStrong`. The legend lists every status with its count, including zeros, which are muted. `isEmpty` when the total is 0, with the text "No appointments for today yet."
- Create: `src/features/dashboard/DoctorLoadChart.tsx`. Use `useReport("appointments", today, today, true)` and draw a horizontal stacked `BarChart` per doctor with the series completed (`primary`), open (`info`), no-show (`error`) and cancelled (`outline`). The height is `max(160, rows * 36 + 56)`. `isEmpty` when there are no rows, with the text "No doctor has appointments today."

**Interfaces:**
- Consumes: `ChartCard`, `useReport`, `Dashboard["appointments_by_status"]`.

- [ ] Build both and place them in row 2 (donut 5/12, doctors 7/12 at `md`+).
- [ ] Browser: as `admin@`, the counts match the old legend (10/9/2/14/2/3 in the seed). Check Review Focus 1 and 5.
- [ ] Commit: "Dashboard: appointments donut and doctors' load today".

### Task 4: 7-day trends

**Files:**
- Create: `src/features/dashboard/RevenueTrend.tsx`. Use `useReport("revenue", addDays(today, -6), today, can("reports:financial"))` and draw a `LineChart` with collected as an area (`primary`) and invoiced as a line (`info`). The x axis is the weekday and day (`formatWeekdayDay`). Y ticks and tooltips use `formatMoney`. Render it only with `reports:financial`. `isEmpty` when every day is 0 in both series, with the text "No invoices or payments in the last 7 days."
- Create: `src/features/dashboard/PatientsTrend.tsx`. Use `useReport("patients", addDays(today, -6), today, true)` and draw a `BarChart` of visits (`primary`) with a line series for new registrations (`warning`), on an integer y axis. `isEmpty` when all are 0, with the text "No visits or new patients in the last 7 days."
- Modify: `DashboardPage.tsx`. Row 3 is revenue (7/12) beside `MoneyToday` (5/12), shown only with money. Row 4 is patients at full width. Without money, row 3 is left out.

- [ ] Build them and check Review Focus 2, 3 and 4.
- [ ] Commit: "Dashboard: revenue and patients over the last 7 days".

### Task 5: Sweep and docs

- [ ] Walk `/dashboard` as `admin@`, `manager@`, `doctor@`, `accountant@` and `frontdesk@`. Each role sees only the cards its permissions allow, and no request returns 403 unhandled. Check at 1280 and 390px.
- [ ] The console shows no CSP violations from the charts.
- [ ] Run `npm run check:contrast`, typecheck, lint and `npm run build`. Expect them to pass.
- [ ] Add a "Charts" rule to `DESIGN.md`: MUI X Charts, palette colours, a legend with values, a hidden table, a card per chart, and no colour-only identity. In `README.md`, map guide 9.1 to the dashboard's reports refreshing only on demand.
- [ ] Commit: "Docs: dashboard charts in DESIGN.md and README".
