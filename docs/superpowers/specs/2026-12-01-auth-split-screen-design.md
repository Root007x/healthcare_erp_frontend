# Public pages: split screen with a branded panel

**Intent:** the owner doesn't like the login page. It is a small card on a pale background,
and most of a desktop screen is empty. The owner chose a split screen with a branded panel
beside the form.

**Goals:**
- A teal branded panel (about 45% width) beside a white form side.
- All five public pages share it, because they all render through `AuthFrame`: login,
  forgot password, register, reset password and accept invite.

**Non-goals:** changing the forms, copy inside the forms, or auth behaviour.

**Anti-goals:**
- gradients (DESIGN.md rule 1);
- third-party or remote images (the CSP);
- white-on-teal text under 4.5:1.

**Approaches considered:**
- **Split screen with a drawn SVG pattern (chosen).** It is self-contained and stays calm.
- Split screen with a photo or illustration. Rejected: the asset must ship inside the app,
  and it reads less clinical.
- Polishing the centred card. Rejected: the owner wants the split.

**Design:**
- **Panel, `md` and up:**
  - `primary.main` background with `primary.contrastText` text.
  - Top: the logo mark (48px) and the hospital name.
  - Middle: "Staff workspace" (h1 size) and "Appointments, records, pharmacy and billing in
    one place." in body text.
  - Behind it: a faint pulse line and cross pattern as inline SVG, decorative and
    `aria-hidden`.
  - Bottom: a lock icon and "Every access to patient records is logged."
- **Form side:**
  - White (`background.paper`), with the hospital clock at the top right.
  - The form block is centred vertically, at most 400px wide, with no card border.
  - The title, intro and children render as today.
- **Below `md`:**
  - The panel becomes a teal header strip with the logo, name and clock.
  - The form follows on white.
  - The "logged" note goes under the form, in muted text.
- The `AuthFrame({ title, intro, children })` signature is unchanged.

**Left to the builder:** exact pattern geometry, panel padding, and the opacity of the
pattern (decorative, so no contrast floor).
