# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

Next.js 16 changes APIs your training data knows (for example, middleware is now `src/proxy.ts` exporting `proxy`). Read `node_modules/next/dist/docs/` before using a Next API you're not sure of.

## What this is

The staff web app for a hospital ERP backend (a separate FastAPI repo, `~/Desktop/Healthcare_erp`). Next.js 16 App Router, React 19, TanStack Query, react-hook-form + zod, MUI (`@mui/material`, Emotion, Material icons; theme in `src/theme/`), sonner, MSW for the mock API.

Three documents rule the code. Read the relevant part before changing behaviour:

- `frontend-guide.md` is the **API contract** and product spec: screens (section 3), auth (4), permissions (5), API conventions (6), state machines (7), form validation rules (8), freshness and retry rules (9). Code comments cite it as "guide 4.3" and so on.
- `DESIGN.md` holds the **design tokens, UI rules, accessibility rules and code conventions**. Follow it; don't restate it here.
- `README.md` maps each guide rule to the file that implements it.

## Commands

```bash
npm run dev          # needs the backend: API_PROXY_TARGET in .env.local (default http://localhost:8000)
npm run dev:mock     # no backend: in-browser MSW mock API with seeded demo data
npm run typecheck    # tsc --noEmit (strict, noUnusedLocals/Parameters)
npm run lint         # eslint (next core-web-vitals + typescript)
npm run build        # standalone output in .next/standalone
npm run api:types    # openapi.json -> src/api/schema.d.ts (needs openapi-typescript installed)
```

There is no test suite. Check changes with `typecheck`, `lint` and a run in the browser under `dev:mock` (the `next-dev-loop` project skill covers that).

Mock demo logins all use the password `demo-password`: `admin@`, `manager@`, `frontdesk@`, `doctor@`, `nurse@`, `pharmacist@`, `accountant@`, `auditor@demo.test`. The full list, demo tokens and codes are in the header of `src/mocks/browser.ts`. In the browser console, `__mockApi.reset()` reseeds and `__mockApi.db` shows the data. `.env.example` ships with `NEXT_PUBLIC_MOCK_API=true`. `npm run build` refuses to run with it on (`NEXT_PUBLIC_MOCK_API=false npm run build` overrides `.env.local`; `npm run build:mock` is the deliberate demo build).

`NEXT_PUBLIC_*` values are inlined at build time and must be referenced literally in `src/config.ts`. Read config from there, not from `process.env`.

## Architecture

**Routes are thin.** Each `src/app/**/page.tsx` is a server component that sets `metadata.title` and renders one client component from `src/features/<module>/<Name>Page.tsx` inside `<Suspense>`. Route groups: `(public)` for auth pages, `(app)` for everything behind `AppShell`. All the real code lives in `src/features/<module>/`, with that module's query keys and hooks in its `api.ts`.

**Request path.** `src/api/client.ts` (`api.get/post/patch/put/delete`, `downloadFile`) is the only way to call the backend. It attaches the bearer token and on a 401 refreshes once, with a single refresh at a time across tabs (Web Locks, `refreshSession`). It retries the one safe 409 automatically and turns every failure into `ApiError` (verbatim `detail`, request ID, 422 field errors, extra `body`). Tokens live in `src/api/session.ts`, in localStorage or memory depending on `NEXT_PUBLIC_REFRESH_TOKEN_STORAGE`. `src/lib/queryClient.ts` sets the policy: reads retry only on 503 or a network error, writes never retry, and a 403 "Missing permission" refetches the current user.

**Data shared by several modules has one cache** under `src/api/` (`lookups.ts` for reference data, `prescriptions.ts`). Feature folders don't import from each other's `api.ts` for shared data. Shared helpers go in `src/lib/`, never in another feature's folder.

**Permissions drive the UI, never role names.** `src/auth/AuthProvider.tsx` loads `/users/me` and the linked staff record and exposes `useAuth().can(...)` and `<Can>`. The sidebar (`src/components/shell/nav.ts`) and page access (`<Guard all any doctor orDoctor>` in `src/components/shell/Guard.tsx`) are declared with permission codes. `doctor` means the account has an active linked doctor record. The server is still the authority, so pages handle 403s too.

**Mock API (`src/mocks/`).** In mock mode `src/components/Providers.tsx` dynamically imports `mocks/browser.ts` and holds rendering until the MSW worker is running. The pieces:

- `store.ts`: row types, which are the API types with references kept as ids and calculated fields dropped.
- `seed.ts` / `fixtures.ts`: data seeded relative to today in the hospital time zone.
- `views.ts`: turns rows back into the exact response shapes.
- `handlers/*.ts`: one file per domain, registered in `handlers/index.ts`. Order matters there: fixed segments like `/staff/me` come before `/staff/:staffId`.
- `handlers/guards.ts` and `lib/`: permission checks, error bodies and validation.
- `persist.ts`: saves data to sessionStorage and auth to localStorage.

A new backend endpoint usually needs a matching mock handler and view so `dev:mock` keeps working.

**Types.** `src/api/types.ts` is written by hand from the guide. When the backend's `openapi.json` is available, generate `schema.d.ts` and reconcile the two.

**Security.** `src/proxy.ts` sets a per-request nonce CSP (the root layout reads `x-nonce`, so every page renders dynamically). When `API_PROXY_TARGET` is set it also forwards `/api/*` and `/health/*` to the backend, keeping the app and API on one origin (not `rewrites` in `next.config.ts`: a build fixes those). `next.config.ts` adds the other security headers. No third-party scripts, and no clinical text in localStorage or URLs.

## Rules that are easy to break

- **No idempotency keys, so check before resending a lost write** (guide 9.3, which has the full table). Never retry blindly:
  - payments and refunds: they record money twice;
  - issuing an invoice, dispensing, stock adjustments;
  - issuing a prescription, adding a clinical note or history entry, adding a staff member: each creates a duplicate.

  A patient registration with only name and sex creates a second patient. On `error.networkError`, reload what the write would have changed and let the person decide. `src/features/billing/UnconfirmedWrite.tsx` shows the pattern. Only the exact 409 "Another change to the same records got in the way. Please try again." is safe to repeat, and `client.ts` already does that.
- **Never branch on `detail` text** except that one 409 (guide 6.3) and the 403 "Set up two-factor login first", which guide 3.1 says to catch globally (`client.ts` does). Show `ApiError.detail` verbatim through `ErrorNotice`/`FormError`/`apiErrorToast`. Structured 409s carry `body.matches` (duplicate patient, resend with `confirm_new: true`), `body.current_version` (stale clinical save) or `body.appointments` (leave clashes).
- **Forms:** map 422s with `applyServerErrors` from `src/lib/forms.ts`. `loc: ["body"]` errors go at the top of the form. Build PATCH bodies with `changedFields`, because sending the whole form trips per-field permission checks (medicine price) and own-account rules. In a PATCH, `null` clears a field and omitting it keeps it.
- **A doctor's id is their staff id**, not their user id. "Being the doctor" means `GET /staff/me` returns an active record whose `id` matches. Some 403s depend on data, not permissions: consultation author, prescription issuer, note author, the escalation rule, not changing yourself, system roles (guide 5.3). Predict them in the UI and still handle the 403.
- **Money** is always a string, in requests too. Use `src/lib/money.ts` (`toCents`/`fromCents`) and `<MoneyText>` from `@/components/ui`. Never use floats or a hard-coded currency. Totals and balances come from the server.
- **Time:** display and "today" come from `src/lib/time.ts` (`useHospitalToday`, `setHospitalZone`), in the hospital's time zone, not the browser's. Timestamps sent to the API need an offset. For bookings, send the slot's `start_at` string back unchanged.
- **Only `Authorization`, `Content-Type` and `Accept` headers.** The API runs behind CORS, and a custom header fails the preflight (guide 6.2).
- **Lists:** paged endpoints return `{items, total}` with `limit` from 1 to 200. Walk them with `fetchAllPages`. Reference data is deactivated, never deleted: keep inactive rows out of pickers and show them greyed out in admin screens.
- **Quirks:** guide section 11 lists current backend behaviour the UI must warn about. For example, replacing a schedule ignores existing bookings, and a partly dispensed prescription can still be cancelled.
- UI primitives come from `src/components/ui` (barrel `index.ts`). Anything that carries a hospital rule (buttons, fields, dialogs, status chips, tables, money, time, identifiers, patient identity) goes through them; features may use MUI layout and display pieces (`Box`, `Stack`, `Typography`, `Card`) directly. Styling is `sx` and the theme only (DESIGN.md, code conventions). `npm run check:contrast` checks the palette.

When the backend adds an endpoint the guide doesn't cover, read its API docs (`/docs`, or `openapi.json`) and add the types to `src/api/types.ts` and a mock handler.

## Project agents and skills

- `.claude/agents/senior-frontend-ux.md`: builds, reviews and verifies screens against `DESIGN.md` and the guide.
- `.claude/agents/ui-ux-designer.md`: audits visual design (hierarchy, typography, colour, spacing, density, visual accessibility) in the running app and owns the design system: the palette in `src/theme/tokens.ts` and the theme, the look of `src/components/ui`, `DESIGN.md`. Audits by default; applies presentation-only fixes when asked.
- `.claude/agents/frontend-architect.md`: covers what crosses modules: the data layer, client, auth and security, the API contract and types, mock API parity, and Next config. It plans new modules before screens are built.
- `.claude/skills/next-dev-loop`: checks runtime behaviour in a running `next dev`.
- `.claude/skills/next-bundle-optimizer`: client bundle audits.
