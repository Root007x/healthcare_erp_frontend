# Public pages split screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every public page gets a split screen: a teal branded panel beside a white form side.

**Architecture:** Only `AuthFrame` changes. Its props stay the same, so the five public pages pick the frame up untouched.

**Tech Stack:** MUI 9 `sx` and the theme, with inline SVG.

**Spec:** `docs/superpowers/specs/2026-12-01-auth-split-screen-design.md`

## Global Constraints
- No gradients, no remote or third-party images, and no hex colours in the feature. Use palette roles (`primary.main`, `primary.contrastText`, `background.paper`).
- The signature stays `AuthFrame({ title, intro?, children })`.
- Use the panel copy exactly as written: "Staff workspace", "Appointments, records, pharmacy and billing in one place.", "Every access to patient records is logged."
- The page passes `npm run typecheck`, `npm run lint` and `npm run check:contrast`.

## Review Focus
1. **A tall form** (register, about 7 fields) on a 768px-high laptop: the form side scrolls, the panel stays full height, and nothing gets clipped.
2. **Phone at 390px:** no sideways scroll. The strip shows the logo, the name and the clock without overlapping.
3. **A long hospital name** (`NEXT_PUBLIC_HOSPITAL_NAME`, about 40 characters): it wraps on the panel and in the strip.
4. **Keyboard:** the first tab stop is the first form field or link. The decorative SVG is `aria-hidden` and not focusable.
5. **Form-level errors** (wrong password, a 429 lockout): `FormError` still shows inside the form block, unchanged.

---

### Task 1: Split-screen `AuthFrame`

**Files:** Modify `src/features/auth/AuthFrame.tsx`

- [ ] **Layout:**
  - From `md` up, a grid `minmax(0, 45fr) minmax(0, 55fr)` at `minHeight: 100dvh`. The panel is `position: sticky; top: 0; height: 100dvh`.
  - Below `md`, a single column: a strip (logo 32px, name, `Clock`) on `primary.main`, then the form.
- [ ] **Panel content:**
  - Mark at 48px, inverted: a `primary.contrastText` tile with a `primary.main` cross.
  - The name; "Staff workspace" (`typography: h1`, about 2rem); the sentence; a `LockRounded` icon with the logged note.
  - An `aria-hidden` SVG pattern of a pulse line and crosses, using `stroke="currentColor"` at opacity 0.12 to 0.18.
- [ ] **Form side:**
  - `Clock` sits at the top right from `md` up.
  - The form block: `maxWidth: 400`, centred on both axes, `title` as `h1`, `intro`, then `children`.
  - Below `md`, the logged note goes under the form in `text.muted`.
- [ ] **Browser checks** on `/login` and `/register`, at 1440×900, 1280×768 and 390×844:
  - Review Focus 1 to 3 and 5: submit a wrong password and see the error.
  - Measure `scrollWidth` against `clientWidth`.
- [ ] Run `npm run typecheck`, `npm run lint` and `npm run check:contrast`. Expect them to pass.
- [ ] **Commit:** "Auth: split screen with a branded panel".
