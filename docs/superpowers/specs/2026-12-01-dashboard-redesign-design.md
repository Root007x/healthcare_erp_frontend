# Dashboard redesign: full width, today plus a 7-day trend

## Intent
The owner finds the dashboard cramped. It sits in a 768px column and leaves about 40% of a
desktop screen empty, and its one graph (a thin stacked bar) doesn't look professional.
The goal is an operations dashboard that uses the screen width and has real charts.

## Goals
- Use the full content width on desktop, with more room inside each block.
- Figure cards with a one-line label, an icon and a large number.
- Professional charts:
  - today's appointments by status;
  - each doctor's load today;
  - revenue over the last 7 days;
  - patients over the last 7 days.
- Keep everything the page shows today: the figures, the stock links, money today, refresh,
  the "updates every minute" line, and the queue and appointments buttons.

## Non-goals
- A period picker. That's what Reports is for (approach C was rejected).
- Moving the Reports page's charts to the new library. They can follow later.
- New backend endpoints.

## Anti-goals
- A chart that tells things apart by colour alone, or that a screen reader gets nothing from.
- Money as floats, or a hard-coded currency.
- Showing a section to someone whose permissions don't cover it.

## Approaches
- A. Today only, redrawn. No extra data, but no trends.
- **B. Today plus a 7-day trend (chosen by the owner).** It adds 2–3 report requests per load.
- C. A selectable period. This duplicates Reports.

Chart library: `@mui/x-charts` 9.x, which matches MUI 9.6 and draws from the theme. This was
my call, not the owner's. Two alternatives were set aside: extending the hand-rolled SVG in
`reports/charts.tsx`, which costs more effort to reach a professional look, and Recharts,
which would be a second visual language next to MUI.

## Layout (1280px and up; it stacks to one column on a phone)
```
Tuesday, 1 December 2026                 [Queue board] [Today's appointments] [Refresh]
Updates every minute; last at 10:30

[Waiting now 9] [With a doctor 2] [New patients 4] [Low stock 6 !] [Expiring 7 !] [Collected today*]

+ Today's appointments ------+ + Doctors today ----------------------------+
|  donut: 40 in the centre   | |  horizontal stacked bars per doctor:      |
|  legend: status + count    | |  completed / open / no-show / cancelled   |
+----------------------------+ +-------------------------------------------+
+ Revenue, last 7 days* --------------------+ + Money today* --------------+
|  area: collected, line: invoiced, per day | | Invoiced / Collected /     |
|  y axis in currency                       | | Refunded / Net collected   |
+-------------------------------------------+ +----------------------------+
+ Patients, last 7 days ---------------------------------------------------+
|  columns: visits; line: new registrations; per day                     |
+------------------------------------------------------------------------+
* only with reports:financial
```

## Data
- `/dashboard` as now: polled every 60s, so the figures, donut and money stay live.
- `/reports/appointments?date_from=today&date_to=today` for doctor load (`reports:operational`).
- `/reports/revenue` over the 7 days ending today (`reports:financial`).
- `/reports/patients` over the 7 days ending today (`reports:operational`).
- The report requests aren't polled. They refresh with the Refresh button and are stale after 5
  minutes. "Today" and the 7 days come from the hospital time zone (`useHospitalToday`).
- Reports and the dashboard would share the report cache, so `useReport`/`reportKeys` move
  from `features/reports/api.ts` to `src/api/reports.ts` (CLAUDE.md rule on shared caches).
- Money axis and tooltips: values are converted only for plotting, and every label is
  formatted from the money string via `src/lib/money.ts`.

## Accessibility and states
- Each chart has a heading. Every series is in a legend with its value. The colours come from
  palette tokens with ≥3:1 non-text contrast (added to `check:contrast`). Each chart has an
  `aria-label` summary, and a visually hidden table carries the numbers.
- Each report-backed card loads, fails (`ErrorNotice` with retry) and empties ("No
  appointments today") on its own, so one failed report doesn't blank the page.
- A 403 on a report hides that card instead of showing an error.

## Left to the builder
Exact card spacing, chart heights, the icon picks, the order of the chart colours, and whether
the donut centre shows the total or the completed share.
