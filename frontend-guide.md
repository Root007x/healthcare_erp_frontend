# Frontend guide

For whoever designs and builds the web frontend of this backend. Part A (sections 1 to 3)
explains the product: who uses it, for what, and the flows each screen supports. Part B
(sections 4 to 10) is the integration reference: authentication, permissions,
conventions, state machines, validation rules and examples. Use it together with the
interactive API docs at `/docs`, which list every field of every request and response.

**Paths.** Every API path in this guide is relative to the API prefix `/api/v1` (so
`POST /patients` means `POST /api/v1/patients`), except the health checks
`/health/live` and `/health/ready`, which sit at the root. Path parameters keep the
names `/docs` uses (`{patient_id}`, `{appointment_id}`, ...); they are UUIDs.

**Settings.** Names in capitals (`HOSPITAL_TIMEZONE`, `LOGIN_RATE_LIMIT`, ...) are
backend settings. Values given are the defaults; ask whoever runs the backend for the
real ones.

## Contents

- **Part A: the product**
  - [1. What the system is](#1-what-the-system-is)
  - [2. Who uses it](#2-who-uses-it)
  - [3. Screens and user flows](#3-screens-and-user-flows)
- **Part B: integration**
  - [4. Authentication](#4-authentication)
  - [5. Permissions-driven UI](#5-permissions-driven-ui)
  - [6. API conventions](#6-api-conventions)
  - [7. State machines and enums](#7-state-machines-and-enums)
  - [8. Validation rules for forms](#8-validation-rules-for-forms)
  - [9. Keeping data fresh, and retrying safely](#9-keeping-data-fresh-and-retrying-safely)
  - [10. Example payloads](#10-example-payloads)
  - [11. Current behaviour to warn users about](#11-current-behaviour-to-warn-users-about)
  - [12. Checklist before go-live](#12-checklist-before-go-live)

---

# Part A: the product

## 1. What the system is

An ERP for **one hospital** (a single facility: there are no branches or clinics to
choose between). Staff sign in with email and password; what each person may do comes
from their roles.

### Modules

| Module | What it covers | Main paths |
|---|---|---|
| Accounts and roles | Sign-in, invitations, password reset, roles and permissions | `/auth/...`, `/users`, `/roles`, `/permissions` |
| Hospital structure | Departments (Cardiology, Emergency, ...) and the list of medical specializations | `/departments`, `/specializations` |
| Staff and doctors | One staff register (everyone who works there); doctors are staff with a doctor profile | `/staff`, `/doctors` |
| Schedules and leave | Each doctor's weekly working hours and leave | `/doctors/{doctor_id}/schedule`, `/doctors/{doctor_id}/leaves` |
| Patients | Registration, search, contact details, and the medical history (allergies, conditions, ...) | `/patients`, `/patients/{patient_id}/medical-history` |
| Appointments and the queue | Booking free slots, rescheduling, cancelling, walk-ins, check-in and each doctor's queue for the day | `/appointments`, `/doctors/{doctor_id}/availability`, `/doctors/{doctor_id}/queue` |
| Consultations | The doctor's record of a visit (complaint, examination, diagnoses, plan), versioned and signed; clinical notes | `/appointments/{appointment_id}/consultation`, `/consultations/{consultation_id}` |
| Prescriptions | Medicines prescribed on a consultation; cancelled, never edited | `/consultations/{consultation_id}/prescriptions`, `/prescriptions/{prescription_id}` |
| Billing | Billable services, invoices, payments, refunds, receipts, patient balances | `/services`, `/invoices`, `/payments/{payment_id}`, `/patients/{patient_id}/balance` |
| Pharmacy | Medicine catalogue and prices, stock batches, the stock ledger, alerts, dispensing | `/medicines`, `/batches/{batch_id}`, `/pharmacy/...`, `/prescriptions/{prescription_id}/dispense` |
| Reports and dashboard | Revenue, appointments, patients and pharmacy reports (JSON or CSV); today's dashboard | `/reports/...`, `/dashboard` |
| Audit log | Who did what, when, to which record; every read of clinical data | `/audit-events` |

### Glossary

| Term | Meaning |
|---|---|
| **Account / user** | A login (email + password). Never deleted, only deactivated. |
| **Staff record** | An entry in the staff register (`EMP-000001`, ...). May exist without an account (e.g. a visiting consultant), and can be linked to one account. |
| **Doctor** | A staff record of type `doctor`, with a doctor profile (registration number, specializations, practice departments). "The doctor's id" in the API is always this **staff id**, not a user id. |
| **Linked account** | The login account attached to a staff record. A doctor's linked account is what lets that person act *as the doctor* (run their queue, write their consultations). |
| **Practice departments** | The departments a doctor sees patients in (schedules, slots and walk-ins use these). Different from the staff record's `department` (administrative home). |
| **Patient number** | `P-000123`: the number on the patient's card. The API's `patient_id` is a UUID; look a number up with `GET /patients/by-number/{patient_number}`. |
| **Slot** | A bookable time in a doctor's weekly schedule (e.g. 09:00-09:15). Free slots come from `GET /doctors/{doctor_id}/availability`. |
| **Walk-in** | A patient seen without an appointment: joins today's queue directly, takes no slot. |
| **Check-in** | A booked patient arriving on the day; they get a queue number. |
| **Queue number** | 1, 2, 3, ... per doctor per day, given at check-in or walk-in, in order of arrival (not of appointment time). |
| **Call in** | The doctor (or front desk) calls a waiting patient; the appointment becomes `in_consultation`. A doctor has one patient in consultation at a time. |
| **No-show** | A booked patient who never came, or a waiting one who left unseen. Earlier days' are marked automatically every hour. |
| **Hospital day** | A calendar day in the hospital's time zone (`HOSPITAL_TIMEZONE`). "Today" always means today there, not on the user's computer. |
| **Consultation** | The doctor's record of one appointment. One per appointment. |
| **Version** | Clinical records (consultations, medical history entries) are never overwritten: each save adds a version. Saves name the version they are based on (`based_on_version`). |
| **Draft / signed** | A consultation starts as a draft; signing finalises it. |
| **Amendment** | A change to a signed consultation. Needs a reason; it stays signed. |
| **Entered in error** | How a wrong medical history entry is withdrawn (a version with that status); it then can't be changed. |
| **Clinical note** | A short note on a consultation (doctor's, nursing or progress note). Corrected by a new note, never edited. |
| **Prescription item** | One medicine line of a prescription. The pharmacy dispenses against item ids. |
| **Dispensation** | One handover of medicines at the pharmacy against a prescription. Partial handovers are fine. Each one issues its own invoice. |
| **Batch** | One delivery of a medicine: batch number, expiry date, quantity. Stock is held per batch. |
| **Stock movement** | One line of the append-only stock ledger: `received`, `dispensed`, `adjustment` or `write_off`. |
| **FEFO** | First expiry, first out: dispensing takes stock from the unexpired batch that expires soonest. |
| **Reorder level** | Stock at or below this many usable units counts as "low stock". |
| **Billable service** | An item in the price list (consultation fee, X-ray, bed day, ...). Called "service" in the API. |
| **Invoice** | A bill for a patient. Complete when issued and never changed; its status and balance are calculated from payments and refunds. |
| **Void** | Cancelling a wrong invoice (with a reason) while nothing is paid on it. The invoice stays, marked void. |
| **Receipt** | What the API returns after a payment or refund, for printing: receipt number, amount, invoice total, balance after. |
| **Refund** | Money given back against one payment, as its own record (`RF-000001`). |
| **Audit event** | One line of the audit log. |

## 2. Who uses it

### Starter roles

A new installation has these roles. They are ordinary roles: an administrator can
rename them, change their permissions, or create others, so **never hard-code role
names in the UI**; use permissions (section 5).

| Role | Permissions |
|---|---|
| `super_admin` | Every permission, including future ones. A system role: can't be renamed, edited or deleted. Created with the backend's `manage create-admin` command. |
| `admin` | `users:read`, `users:manage`, `roles:read`, `roles:manage`, `departments:read`, `departments:manage`, `staff:read`, `staff:manage`, `schedules:read`, `schedules:manage`, `patients:read`, `patients:manage`, `appointments:read`, `appointments:manage`, `medicines:read`, `medicines:manage`, `medicines:price`, `services:read`, `services:manage`, `billing:read`, `reports:financial`, `reports:operational` |
| `doctor` | `departments:read`, `staff:read`, `schedules:read`, `patients:read`, `medical_history:read`, `medical_history:write`, `appointments:read`, `consultations:read`, `consultations:write`, `clinical_notes:write`, `medicines:read`, `prescriptions:read`, `prescriptions:write`, `pharmacy:read` |
| `nurse` | `departments:read`, `staff:read`, `schedules:read`, `patients:read`, `medical_history:read`, `medical_history:write`, `appointments:read`, `consultations:read`, `clinical_notes:write`, `medicines:read`, `prescriptions:read`, `pharmacy:read` |
| `receptionist` | `departments:read`, `staff:read`, `schedules:read`, `patients:read`, `patients:manage`, `appointments:read`, `appointments:manage`, `services:read`, `billing:read`, `billing:collect` |
| `pharmacist` | `medicines:read`, `medicines:manage`, `prescriptions:read`, `pharmacy:read`, `pharmacy:manage`, `pharmacy:dispense` |
| `accountant` | `services:read`, `services:manage`, `billing:read`, `billing:collect`, `billing:discount`, `billing:refund`, `reports:financial`, `medicines:price` |
| `auditor` | `audit:read` |

Things worth knowing when designing:

- **`admin` has no clinical access** (no medical history, consultations, notes or
  prescriptions) and doesn't handle money (no `billing:collect`).
- **Because of the escalation rule** (section 5.3), a user can only assign roles whose
  permissions they hold. With the starter roles, `admin` can assign only the `admin`
  role (or none): it lacks `billing:collect` (receptionist, accountant), the clinical
  permissions (doctor, nurse), the pharmacy permissions and `audit:read`. In practice
  a super admin invites most staff, or an admin role is given more permissions. For
  the same reason `admin` can't deactivate, edit or sign out an account that holds a
  permission `admin` lacks (a doctor's, for example). Show these refusals clearly.
- **Pharmacists have no `patients:read`**, so with the starter roles they can't search
  patients or look one up by number. See section 3.10.

### Personas and what they need

| Persona | Usual role | Main tasks | Screens |
|---|---|---|---|
| Front desk | `receptionist` | Find or register patients, book/reschedule/cancel, check in arrivals, add walk-ins, issue invoices and take payments | Patient search and record, booking, today's appointments, queue board, billing desk |
| Doctor | `doctor` + a staff record linked to their account | Run their own queue, write consultations, diagnoses and prescriptions, read and update medical history, add notes | My queue, consultation editor, patient chart (history, past consultations, prescriptions), my schedule and leave |
| Nurse | `nurse` | Read patient charts, record medical history, add nursing and progress notes, see queues | Queue view, patient chart, notes |
| Cashier / accountant | `receptionist` (collects) or `accountant` | Invoices, payments, receipts, refunds, voids, discounts, price list, revenue report | Billing desk, invoice detail, refunds, services catalogue, revenue report |
| Pharmacist | `pharmacist` | Receive deliveries, adjust and write off stock, watch low and expiring stock, dispense prescriptions, manage the medicine catalogue | Stock overview, batch detail and ledger, receive batch, dispensing, medicine catalogue, pharmacy report |
| Administrator | `admin` | Accounts and invitations, roles, departments, specializations, staff register, doctor schedules and leave, prices, reports | Admin area, reports, dashboard |
| Auditor | `auditor` | Review who did what, especially who looked at a patient's records | Audit log search |
| Super admin | `super_admin` | Everything an administrator does, for every role | Admin area |

### Doctors are staff records linked to accounts

A doctor's powers over *their own* work don't come from a permission alone:

1. The doctor has a **staff record** (`staff_type: "doctor"`) with a doctor profile.
2. That record is **linked** to their login account (`PUT /staff/{staff_id}/account`).
3. The record is **active**.

Then that account acts as the doctor: it sees the doctor's schedule, leave and queue,
calls patients in, completes and marks no-shows (even without `appointments:manage`),
and with `consultations:write` / `prescriptions:write` writes clinical records **for
that doctor's appointments only**. A deactivated doctor's account loses all of this.

After login, call `GET /staff/me`: `200` gives the user's staff record (its `id` is the
doctor id for "my queue" and "my schedule"; `doctor` is set for doctors); `404` means no
staff record is linked, which is normal for many accounts. Not even a super admin can
write a consultation for someone else's appointment.

## 3. Screens and user flows

Each flow is a sequence of API calls with the decisions the UI must handle. Errors are
`{"detail": "..."}` with a sentence meant for people (section 6.3); the flows name the
cases worth designing for. Any call can also return `401` (sign in again, section 4.6),
`403` (not allowed), `422` (form errors, section 6.4) and `503` (try later).

### 3.0 Screen inventory

| Screen | Needs | Main calls |
|---|---|---|
| Login | public | `POST /auth/login`, then `GET /users/me`, `GET /staff/me` |
| Forgot password / reset password / accept invitation | public | `POST /auth/password/forgot`, `POST /auth/password/reset` |
| My account | signed in | `GET /users/me`, `PATCH /users/me`, `POST /users/me/password`, `POST /auth/logout-all` |
| Dashboard | `reports:operational` | `GET /dashboard` |
| Patient search | `patients:read` | `GET /patients?search=`, `GET /patients/by-number/{patient_number}` |
| Register / edit patient | `patients:manage` | `POST /patients`, `PATCH /patients/{patient_id}` |
| Patient chart: details | `patients:read` | `GET /patients/{patient_id}` |
| Patient chart: medical history | `medical_history:read` (`:write` to edit) | `GET /patients/{patient_id}/medical-history`, `.../{entry_id}`, `POST` on both |
| Patient chart: consultations | `consultations:read` | `GET /patients/{patient_id}/consultations` |
| Patient chart: prescriptions | `prescriptions:read` | `GET /patients/{patient_id}/prescriptions` |
| Patient chart: billing | `billing:read` | `GET /patients/{patient_id}/balance`, `GET /invoices?patient_id=` |
| Doctor directory | `staff:read` | `GET /doctors` |
| Book appointment | `appointments:manage` (+ `appointments:read` for slots) | `GET /doctors/{doctor_id}/availability`, `POST /appointments` |
| Appointments list (by day, doctor, patient) | `appointments:read` | `GET /appointments` |
| Appointment detail | `appointments:read` | `GET /appointments/{appointment_id}` (with its event trail) |
| Queue board (front desk) | `appointments:read`; actions `appointments:manage` | `GET /doctors/{doctor_id}/queue`, check-in, walk-ins, call, complete, no-show |
| My queue (doctor) | linked doctor | `GET /staff/me`, `GET /doctors/{doctor_id}/queue`, `POST /doctors/{doctor_id}/queue/next` |
| Consultation editor | linked doctor + `consultations:write` | `POST /appointments/{appointment_id}/consultation`, `POST /consultations/{consultation_id}/versions`, `.../sign` |
| Consultation viewer | `consultations:read` | `GET /appointments/{appointment_id}/consultation`, `GET /consultations/{consultation_id}` |
| Clinical notes | `consultations:read`; add: `clinical_notes:write` | `GET`/`POST /consultations/{consultation_id}/notes` |
| Prescribe | linked doctor + `prescriptions:write` | `POST /consultations/{consultation_id}/prescriptions`, `POST /prescriptions/{prescription_id}/cancel` |
| Billing desk | `billing:collect` | `GET /services`, `POST /invoices`, `POST /invoices/{invoice_id}/payments` |
| Invoice detail / receipts | `billing:read` | `GET /invoices/{invoice_id}`, `GET /payments/{payment_id}` |
| Refund / void | `billing:refund` | `POST /payments/{payment_id}/refunds`, `POST /invoices/{invoice_id}/void` |
| Price list | `services:read` / `services:manage` | `GET`/`POST /services`, `PATCH /services/{service_id}` |
| Medicine catalogue | `medicines:read` / `medicines:manage` / `medicines:price` | `GET`/`POST /medicines`, `PATCH /medicines/{medicine_id}` |
| Stock overview | `pharmacy:read` | `GET /pharmacy/stock`, `GET /pharmacy/low-stock`, `GET /pharmacy/expiring` |
| Batches and ledger | `pharmacy:read`; changes `pharmacy:manage` | `GET`/`POST /medicines/{medicine_id}/batches`, `GET /batches/{batch_id}`, `GET /batches/{batch_id}/movements`, `POST /batches/{batch_id}/adjustments` |
| Dispensing | `pharmacy:dispense` (+ `pharmacy:read` and `prescriptions:read` for status) | `GET /prescriptions/{prescription_id}`, `GET /prescriptions/{prescription_id}/dispensing`, `POST /prescriptions/{prescription_id}/dispense` |
| Reports | `reports:financial` / `reports:operational` (pharmacy report also `pharmacy:manage`) | `GET /reports/revenue`, `/reports/appointments`, `/reports/patients`, `/reports/pharmacy` |
| Users and invitations | `users:read` / `users:manage` | `GET`/`POST /users`, `GET`/`PATCH /users/{user_id}`, `PUT /users/{user_id}/roles`, `POST /users/{user_id}/invitation`, `POST /users/{user_id}/sessions/revoke` |
| Roles | `roles:read` / `roles:manage` | `GET /permissions`, `GET`/`POST /roles`, `PATCH`/`DELETE /roles/{role_id}`, `PUT /roles/{role_id}/permissions` |
| Departments, specializations | `departments:read` / `departments:manage` | `/departments`, `/departments/{department_id}`, `/specializations`, `/specializations/{specialization_id}` |
| Staff register | `staff:read` / `staff:manage` | `GET`/`POST /staff`, `GET`/`PATCH /staff/{staff_id}`, doctor profile, specializations, departments, account link |
| Doctor schedule and leave | `schedules:read` / `schedules:manage` (or being the doctor, to view) | `GET`/`PUT /doctors/{doctor_id}/schedule`, `GET`/`POST /doctors/{doctor_id}/leaves`, `DELETE /doctors/{doctor_id}/leaves/{leave_id}` |
| Audit log | `audit:read` | `GET /audit-events` |

### 3.1 Signing in and account pages

**Log in**

1. `POST /auth/login` with `{"email", "password"}`.
   - `200`: tokens (section 4). Go to step 2.
   - `401` `Incorrect email or password`: show it as is. It is the same whether the
     email or the password is wrong; don't add hints such as "no account with this
     email".
   - `403` `Email not verified` or `Account disabled`: show the message. (Invited staff
     never see `Email not verified`: they can't log in at all until they accept the
     invitation.)
   - `429`: too many attempts; wait and try again (section 4.9).
2. `GET /users/me`: name, roles and `permissions` (build menus from these).
3. `GET /staff/me`: the linked staff record, or `404` if none (section 2).

**Accept an invitation** (page `{FRONTEND_URL}/accept-invite#token=...`)

1. Read the token from `location.hash` (it is after `#`, not in the query string), then
   remove it from the address bar (`history.replaceState`).
2. Ask for a new password (8 to 128 characters) and confirmation.
3. `POST /auth/password/reset` with `{"token", "new_password"}`.
   - `204`: the account is set up and the email confirmed. Send the user to the login
     page; no tokens are returned and the page doesn't know the email address, so the
     user types it.
   - `400` `This link is invalid or has expired. Please request a new one.`: the same
     message for every kind of failure (used, expired, replaced by a newer link,
     deactivated account). Offer "Forgot password" and say an administrator can send a
     new invitation.

**Forgot password** (page of your own, e.g. `/forgot-password`)

1. `POST /auth/password/forgot` with `{"email"}`.
2. Always `202` with the same `detail`
   (`If this email has an account, a link to reset the password is on its way.`).
   Show that sentence whatever the email; never suggest whether an account exists.

**Reset password** (page `{FRONTEND_URL}/reset-password#token=...`): exactly like
accepting an invitation (same endpoint, same messages). The link is valid for
`PASSWORD_RESET_EXPIRE_MINUTES` (30); invitations for `INVITATION_EXPIRE_HOURS` (72).
Using either signs out every existing session of that account.

**Change password** (My account)

1. `POST /users/me/password` with `{"current_password", "new_password"}`.
   - `204`: the user is signed out everywhere, **this session included**. Clear tokens
     and go to the login page with a confirmation message.
   - `400` `Current password is incorrect`.
   - `429`: rate-limited per session and per user.

**Edit my name:** `PATCH /users/me` with `{"full_name": "..."}` (`null` clears it).
Roles and active status are changed only by an administrator.

**Sign out everywhere:** `POST /auth/logout-all` (section 4.5).

**Public sign-up and email verification** exist only when the backend runs with
`PUBLIC_REGISTRATION_ENABLED=true` (off by default; staff are invited). No endpoint
says whether it is on, so make the sign-up pages a frontend configuration switch.
If enabled:

1. `POST /auth/register` with `{"email", "password", "full_name"?}`.
   - `201`: account created without roles; a six-digit code is emailed (it may take a
     few seconds).
   - `403` `Sign-up is closed. Ask an administrator to invite you.`
   - `409` `Email already registered`; `400` for a disposable or undeliverable email
     domain.
2. `POST /auth/verify-email` with `{"email", "code", "password"}` (the password chosen
   at sign-up). `200`, then log in. `400` `Invalid or expired verification code` for
   every failure (wrong, expired or used code, wrong password, unknown email); show it
   as is.
3. "Send a new code": `POST /auth/verify-email/resend` with `{"email"}`; always `202`
   with the same reply. Codes expire after `EMAIL_OTP_EXPIRE_MINUTES` (5).

### 3.2 Patient search and registration

**Search first.** Front desk should always search before registering.

1. `GET /patients?search=...` (part of the name, patient number or phone typed any
   way, or an exact national ID; newest registrations first, paged), or
   `GET /patients/by-number/{patient_number}` for a card number (case and spaces don't
   matter; `404` `Patient not found`).
2. Open the patient: `GET /patients/{patient_id}`. Responses include `age` (whole
   years, by the hospital's calendar; null without a birth date).

**Register**

1. `POST /patients` with the form (`full_name`, `sex` required; section 8 for rules).
   If only the age is known, send an estimated `date_of_birth` with
   `"dob_is_estimated": true`.
2. Possible outcomes:
   - `201`: the patient with their new `patient_number` (`P-000001`, ...).
   - `409` with `matches`: the patient may already be registered (same name and birth
     date, same phone and birth date, or same name and phone). Show the `matches` (up
     to five: number, name, sex, birth date, phone) and let the user either **open one
     of them** or **register anyway** by sending the same body again with
     `"confirm_new": true` (twins, common names).
   - `409` without `matches`:
     `This national ID is already registered to patient <number>`. This can't be
     overridden; offer to open that patient.
3. **Edit:** `PATCH /patients/{patient_id}` with only the changed fields; `null` clears
   an optional field. Patients are never deleted. (The duplicate check runs only at
   registration; the national ID check also runs on edits.)

Phone numbers are stored without separators (`+880 1700-000000` becomes
`+8801700000000`), so display what the API returns.

### 3.3 Booking, rescheduling, cancelling and walk-ins

Time zone first: every time in a response is in the hospital's time zone with its UTC
offset (`2030-01-07T09:00:00+06:00`), and every day (`date=`) is a hospital day. Show
times in the hospital's zone, not the browser's (section 6.9).

**Book an appointment**

1. Pick a doctor: `GET /doctors` (active doctors; filter by `specialization_id`,
   `department_id` where they practise, or `search`). Each has `departments` (their
   practice departments).
2. Pick a day: `GET /doctors/{doctor_id}/availability?date=YYYY-MM-DD`
   (`&department_id=` optional). The response has `timezone` and `slots`
   (`start_at`, `end_at`, `department`), free slots only: the weekly schedule minus
   leave, bookings and times already past.
   - `400` for a past day, a day more than `APPOINTMENT_BOOKING_DAYS_AHEAD` (60) days
     ahead, or a deactivated doctor. Limit the date picker to today (hospital day)
     through that many days.
   - An empty `slots` list: no schedule that day, on leave, or fully booked.
3. `POST /appointments` with `patient_id`, `doctor_id`, `department_id` (the slot's),
   `start_at` (send the slot's `start_at` string back unchanged) and optionally
   `reason_for_visit`.
   - `201`: the appointment (`status: "scheduled"`).
   - `409`: the slot is no longer free (taken a moment ago, off the schedule, on leave),
     or `The patient already has an appointment at that time (with <doctor>)`. Show
     the message and **reload the slots**.
   - `400`: `Unknown patient`, `Unknown doctor`, `This doctor is deactivated`,
     `Appointments can't start in the past`, or too far ahead.

**Reschedule** (only `scheduled` appointments, i.e. booked and not yet checked in)

1. Load slots for the same doctor as above.
2. `POST /appointments/{appointment_id}/reschedule` with `start_at`, optional
   `department_id` (another of the doctor's departments) and optional `note`. The
   appointment keeps its id; the move appears in its trail. Same `409`/`400` cases as
   booking, plus `Only booked appointments that haven't started can be moved`.
   Another doctor means cancelling and booking anew.

**Cancel**

- `POST /appointments/{appointment_id}/cancel` with `{"reason"}` (3 to 500
  characters). Allowed for `scheduled` and `checked_in` appointments whose day is today
  or later. Otherwise `400` (`A <status> appointment can't be cancelled`,
  `Past appointments can't be cancelled`). The slot becomes free again.

**Walk-in**

- `POST /appointments/walk-ins` with `patient_id`, `doctor_id`, `department_id` and
  optional `reason_for_visit`. The patient joins **today's** queue at once
  (`status: "checked_in"`, with a `queue_number`); no slot is used and the doctor
  doesn't need a schedule that day.
  - `409` `The doctor is on leave today` or
    `The patient is already in this doctor's queue today`.
  - `400` `The doctor doesn't practise in that (active) department`, unknown or
    deactivated doctor, unknown patient.

**Appointment detail:** `GET /appointments/{appointment_id}` includes `events`, the
trail of what happened (booked, rescheduled from/to, checked in, called, ...), with who
did it (`actor` is null when the system did it, e.g. the hourly no-show job).

### 3.4 The day's queue

Statuses on the day (section 7.1 has the full state machine):

| Where the patient is | Status | In `GET /doctors/{doctor_id}/queue` |
|---|---|---|
| Booked, not arrived | `scheduled` | Not in the queue; list them with `GET /appointments?date=&doctor_id=&status=scheduled` |
| Arrived, waiting | `checked_in` | `waiting`, by queue number |
| With the doctor | `in_consultation` | `in_consultation` (at most one) |
| Finished | `completed` | `done` |
| Didn't come / left unseen | `no_show` | `done` |
| Cancelled | `cancelled` | Not shown |

**Front desk**

1. Today's arrivals: `GET /appointments?date=<today>&doctor_id=...` (or without
   `doctor_id` for everyone), paged, by time.
2. Patient arrives: `POST /appointments/{appointment_id}/check-in`. Only on the
   appointment's day (`400` `Patients can only check in on the day of their
   appointment`) and only for `scheduled` ones. Returns the appointment with its
   `queue_number`: show or print it.
3. Walk-ins as in 3.3.
4. The queue board per doctor: `GET /doctors/{doctor_id}/queue` (today unless
   `?date=`). Its `date` field is the hospital's today, handy for date pickers.

**Doctor (or front desk with `appointments:manage`)**

1. "Next patient": `POST /doctors/{doctor_id}/queue/next` calls the lowest waiting
   number. `404` `Nobody is waiting`. `409` while someone is still in consultation
   (`Queue number <n> is still in consultation; complete it first`).
2. Or call a specific patient: `POST /appointments/{appointment_id}/call` (only
   `checked_in` patients in today's queue; same `409`).
3. Open and write the consultation (3.5).
4. `POST /appointments/{appointment_id}/complete` ends the visit (`completed`). The
   consultation can still be written afterwards.
5. `POST /appointments/{appointment_id}/no-show` for a patient who didn't come or
   left. Allowed for `scheduled` and `checked_in`, but not before a booking's start
   time and not for a future day (`400` ... `cancel it instead`).

Two people pressing "call" at the same moment can't put two patients in consultation:
one gets `409`. Refresh the queue after any `409`.

Every hour the backend marks earlier days' appointments that never arrived or were
never seen as `no_show` (with the note "Didn't arrive" or "Left without being seen").
It doesn't touch an appointment left `in_consultation`; complete those (section 11).

### 3.5 Consultation editor

Only the appointment's own doctor (linked account, active record, `consultations:write`)
writes the consultation, and after it is opened only **the account that opened it**.

1. Check for an existing one: `GET /appointments/{appointment_id}/consultation`.
   `404` `No consultation has been opened for this appointment` means none yet. (This
   read needs `consultations:read` and is recorded in the audit log, like every read
   of clinical data.)
2. **Open** (once the patient was called in, or after the visit was completed):
   `POST /appointments/{appointment_id}/consultation` with the content
   (`chief_complaint` required; `symptoms`, `examination`, `assessment_plan`,
   `diagnoses`, `follow_up_date`, `follow_up_instructions`). Returns the consultation
   with `current.version: 1`, `current.status: "draft"`.
   - `400` `Call the patient in before opening a consultation`, or
     `The follow-up date must be after the visit`.
   - `409` `This appointment already has a consultation`: load it instead.
   - `403`: not this appointment's doctor, or the doctor record is inactive.
3. **Save** (each save is a new version and a full snapshot: send every field, not
   just the changed ones): `POST /consultations/{consultation_id}/versions` with the
   content plus `based_on_version` = the `current.version` the user was editing.
   - `201`: the consultation with the new `current.version`. Keep it for the next save.
   - `400` `Nothing to change: the consultation already says this`: treat as saved.
   - `409` with `current_version`: someone (the same doctor in another tab, for
     example) saved meanwhile. Don't overwrite. Reload
     (`GET /consultations/{consultation_id}`), show what changed, let the user reapply
     their edits, and save with the new version. A `409` without `current_version`
     means a simultaneous save: reload the same way.
4. **Sign:** `POST /consultations/{consultation_id}/sign` with
   `{"based_on_version": <the version the doctor reviewed>}`. Needs at least one
   diagnosis (`400` `Add at least one diagnosis (a provisional one will do) first`).
   Signing adds a signed copy as the next version; `signed_at` is set.
5. **Amend** after signing: save as in step 3, now with a `change_reason` (3 to 500
   characters) and at least one diagnosis; it stays signed. Without a reason:
   `400` `This consultation is signed: say why it is being amended`.

Diagnoses: words (`description`), optional ICD-10 code (uppercased by the server), and
`kind` (`primary`, `secondary`, `provisional`; at most one `primary`). `kind` defaults
to `primary`, so always send it: two diagnoses without `kind` are two primaries (`422`).

Design notes:

- Each save creates a permanent version. Save on an explicit action (button, leaving
  the page), not on every keystroke.
- Show the version history (`GET /consultations/{consultation_id}` returns `versions`,
  oldest first, each with `recorded_by`, `recorded_at`, `status` and `change_reason`).
- Don't keep clinical text in `localStorage`; it outlives the session on shared
  computers.
- Patient's past consultations: `GET /patients/{patient_id}/consultations` (newest
  first, with `status` and `primary_diagnosis`).

### 3.6 Clinical notes

- List: `GET /consultations/{consultation_id}/notes`, oldest first. Notes that a later
  note corrects have `corrected: true`; show them struck through or collapsed, next to
  the correcting note (`corrects_note_id`).
- Add: `POST /consultations/{consultation_id}/notes` with `kind`, `text` (2 to 4000
  characters) and optional `corrects_note_id`. Needs `clinical_notes:write`, plus:
  - `doctor_note`: the account is linked to an active doctor's staff record.
  - `nursing_note`: linked to an active nurse's staff record.
  - `progress_note`: anyone with the permission.
- Notes can't be edited or deleted. To fix one, add a new note with
  `corrects_note_id`; only the author of the original can (`403`
  `You can only correct your own notes`).

Offer only the kinds the user may write: `doctor_note` if `GET /staff/me` returns an
active doctor record, `nursing_note` for an active nurse, `progress_note` always.

### 3.7 Medical history

- List: `GET /patients/{patient_id}/medical-history` (`category` filter;
  `include_entered_in_error=true` to show withdrawn entries). Each entry shows its
  latest version in `current`. Every view is audited.
- Detail and history: `GET /patients/{patient_id}/medical-history/{entry_id}` with
  `versions` (who changed what, when and why).
- Add: `POST /patients/{patient_id}/medical-history` (`category`, `title`; optional
  `details`, `severity`, `status` `active`/`resolved`, `onset_date`).
- Revise: `POST /patients/{patient_id}/medical-history/{entry_id}/versions` with only
  the changed fields, plus `change_reason` (required) and `based_on_version`. Same
  `409` + `current_version` handling as consultations.
- Withdraw a mistake: revise with `{"status": "entered_in_error", "change_reason": ...}`.
  The entry can't be changed afterwards.

### 3.8 Prescriptions

- Issue (from the consultation editor; same doctor and author rules as the
  consultation, with `prescriptions:write`):
  `POST /consultations/{consultation_id}/prescriptions` with 1 to 30 `items`
  (`medicine_id`, `dose`, `route`, `frequency`, `duration_days`, `quantity`,
  `instructions`) and optional `notes`. Medicine pickers use
  `GET /medicines?search=` (active medicines only). `400` names unknown or deactivated
  medicines.
- Prescriptions never change. To change one, **cancel** it and issue a new one:
  `POST /prescriptions/{prescription_id}/cancel` with `{"reason"}`. Only the account
  that issued it may cancel. A cancelled prescription keeps its items and shows
  `status: "cancelled"` and a `cancellation`.
- Read: `GET /consultations/{consultation_id}/prescriptions` (all, oldest first),
  `GET /prescriptions/{prescription_id}`, `GET /patients/{patient_id}/prescriptions`
  (active only unless `include_cancelled=true`). All audited.
- Issuing doesn't touch stock; only dispensing does (3.10). A prescription can be
  cancelled even after part of it was dispensed (section 11).

### 3.9 Billing desk

**Price list:** `GET /services` (active services by category and name; `search`,
`category`, `doctor_id` for a doctor's own consultation fee, `department_id`).

**Issue an invoice**

1. Choose the patient, optionally the visit (`appointment_id`, which must be this
   patient's), and lines (`service_id`, `quantity` 1 to 1000, 1 to 50 lines).
2. Optional discount: `discount_amount` with a `discount_reason`; needs
   `billing:discount`. Hide the discount fields without it.
3. `POST /invoices`. `201`: the invoice (`INV-000001`, ...) with lines priced from the
   catalogue at that moment, `subtotal`, `discount_amount`, `total`, `balance`,
   `status`.
   - `400`: unknown or inactive services, `A discount needs a reason`,
     `The discount can't be more than the subtotal`, total too large.
   - An invoice can't be edited. A mistake is voided and issued again.

Show a preview total while the user builds the invoice, but display the server's
figures once issued.

**Take a payment**

1. `POST /invoices/{invoice_id}/payments` with `amount` (at most the `balance`),
   `method` and optional `reference` (card slip or transaction id).
2. `201`: a receipt: `invoice_number`, `invoice_total`, `balance_after`, `currency`,
   and `payment` (`receipt_number` `RCPT-000001`, amount, method, who, when). The
   receipt has no patient details; take the name from the invoice you already have.
3. `400`: `This invoice is void`, `This invoice is already fully paid`, or
   `That's more than the <amount> still owed on this invoice`. Reload the invoice.

**Do not blind-retry a payment** after a network error or timeout: the first attempt
may have been recorded. Reload `GET /invoices/{invoice_id}` and check `payments` and
`balance` first (section 9.3).

**Patient balance:** `GET /patients/{patient_id}/balance`: `outstanding` across
invoices that aren't void, and `open_invoices` (number, total, balance). Invoices that
come from the pharmacy appear here too, ready to be paid.

**Refund** (`billing:refund`)

1. Open the payment: `GET /payments/{payment_id}` shows `refunded`, `refundable` and
   earlier `refunds`.
2. `POST /payments/{payment_id}/refunds` with `amount` (at most `refundable`),
   `method` and `reason`. `201`: a refund receipt (`RF-000001`) with the invoice's
   `balance_after` and the original `payment_receipt_number`.

**Void** (`billing:refund`): `POST /invoices/{invoice_id}/void` with `{"reason"}`.
Only while nothing is paid on it net of refunds (`400`
`Refund the payments on this invoice before voiding it`), and never for an invoice
that bills dispensed medicines (correct those with a refund). Void invoices are hidden
from `GET /invoices` unless `include_void=true`.

**Invoice list:** `GET /invoices` (newest first; `patient_id`, `issued_from`,
`issued_to`, `include_void`).

### 3.10 Pharmacy

**Catalogue:** `GET /medicines` (`search` in name or generic name, `form`,
`include_inactive`). Adding needs `medicines:manage`; setting or changing
`unit_price` needs `medicines:price` (held by `admin` and `accountant`, not by
`pharmacist`). In `PATCH /medicines/{medicine_id}` send only the fields that changed:
a pharmacist re-sending an unchanged price is fine, but a pricing user sending
catalogue fields gets `403`. A medicine needs a price before it can be dispensed.

**Receive a delivery:** `POST /medicines/{medicine_id}/batches` with `batch_number`
(new for this medicine, else `409`), `expiry_date` (after today, else `400`),
`quantity`, optional `unit_cost` and `supplier`.

**Look at stock**

- `GET /pharmacy/stock`: per active medicine, `usable` (unexpired) and `expired`
  units, `next_expiry`, `low`.
- `GET /pharmacy/low-stock`: usable units at or below the reorder level.
- `GET /pharmacy/expiring?days=`: batches with stock that expired or expire within
  `days` (default `PHARMACY_EXPIRY_WARNING_DAYS`, 90), with `days_left` (negative
  once expired). A batch counts as expired **on** its expiry date.
- `GET /medicines/{medicine_id}/batches`: batches with stock, earliest expiry first
  (`include_empty=true` for all); `GET /batches/{batch_id}/movements`: the ledger.

**Adjust or write off:** `POST /batches/{batch_id}/adjustments` with `kind`
(`adjustment`: a count differs, + or -; `write_off`: expired, damaged or lost, negative
only), `quantity` (not 0) and `reason`. `409` if stock would go below zero.

**Dispense**

1. Find the prescription and its item ids: `GET /prescriptions/{prescription_id}`.
   With the starter roles a pharmacist can't search patients (no `patients:read`), so
   either the prescription id reaches the pharmacy another way (for example printed as
   a barcode or QR code on the prescription), or the pharmacist role is given
   `patients:read` and uses patient search then
   `GET /patients/{patient_id}/prescriptions`. Agree on this with the hospital.
2. `GET /prescriptions/{prescription_id}/dispensing`: per item `prescribed`,
   `dispensed` and `remaining`, plus earlier handovers. (Needs `pharmacy:read` and
   `prescriptions:read`; audited.)
3. `POST /prescriptions/{prescription_id}/dispense` with
   `{"items": [{"prescription_item_id", "quantity"}]}` (partial is fine).
   - `201`: the dispensation: which batches were used (earliest expiry first, split
     across batches if needed) and the **invoice** issued for exactly what was handed
     over (`invoice.id`, `number`, `total`). Send the patient to the cashier, or show
     that invoice in the billing desk.
   - `400`: `This prescription was cancelled`, `That item isn't on this prescription`,
     `Only <n> of <medicine> remain to be dispensed`, `<medicine> has no selling price
     yet`.
   - `409`: `Only <n> units of <medicine> are in stock (unexpired)`, or `Stock changed
     while dispensing. Please try again.` Nothing was dispensed or billed.

### 3.11 Reports and dashboard

**Dashboard** (`reports:operational`): `GET /dashboard` gives the hospital's `today`,
`appointments_by_status` (only statuses that occur today appear; treat a missing key
as 0), `waiting`, `in_consultation`, `new_patients`, `low_stock_medicines`,
`expiring_batches`, and `money` (today's revenue figures), which is `null` unless the
user also has `reports:financial`. Front desk staff usually lack
`reports:operational`; give them a day view built from `GET /appointments` instead.

**Reports**

| Report | Needs | Rows (`rows`, also the CSV) | Also in JSON |
|---|---|---|---|
| `GET /reports/revenue` | `reports:financial` | Per day: invoices, invoiced, discounts, payments, collected, refunds, refunded, net_collected | `currency`, `totals`, `by_method`, `by_category` |
| `GET /reports/appointments` | `reports:operational` | Per doctor: total, walk_ins, completed, cancelled, no_show, open | `totals` |
| `GET /reports/patients` | `reports:operational` | Per day: registered, visits, patients_seen | `totals`, `registered_by_sex` |
| `GET /reports/pharmacy` | `reports:operational` or `pharmacy:manage` | Per medicine: received, dispensed, adjusted, written_off, dispensed_value | `currency`, `totals` |

- Filters: `date_from`, `date_to` (hospital days, both included). Defaults: `date_to`
  today, `date_from` the 1st of `date_to`'s month. At most 366 days, and `date_from`
  not after `date_to` (`400` otherwise). Every report returns its `period` (with
  `timezone`).
- Daily reports have a row for every day, quiet ones included.
- Amounts are strings with two decimals and can be negative (`net_collected` on a day
  of refunds).
- **CSV:** the same URL with `format=csv`. It needs the `Authorization` header, so a
  plain link won't work: fetch it, then save the blob (section 6.11).

### 3.12 Administration

**Users and invitations**

- List: `GET /users` (paged, oldest first; every account, active or not; no search or
  filters, see section 11). Each user has `roles`, `is_active`, `email_verified`.
- Invite: `POST /users` with `email`, `full_name`, `role_ids`. Creates the account and
  emails an invitation link to `{FRONTEND_URL}/accept-invite`. `409`
  `Email already registered`; `403` if a role grants permissions the inviter doesn't
  hold (offer only roles whose permissions are all in the inviter's `permissions`);
  `400` for unknown role ids or an undeliverable email domain.
- Pending invitation = `is_active: true` and `email_verified: false`. Show a
  "Resend invitation" action: `POST /users/{user_id}/invitation` (`202`; the old link
  stops working; `400` once set up or deactivated).
- Edit: `PATCH /users/{user_id}` with `full_name` and/or `is_active`. `false`
  deactivates and signs the user out at once. Nobody changes their own `is_active`
  (`400`): on the user's own row, don't send `is_active` at all.
- Roles: `PUT /users/{user_id}/roles` with the complete new `role_ids`. Nobody changes
  their own roles (`400`).
- "Sign out everywhere" for a lost device: `POST /users/{user_id}/sessions/revoke`.
- Accounts are never deleted.

All management actions on an account require holding every permission the account
holds (section 5.3); a `403` names what is missing.

**Roles**

- `GET /permissions`: every permission code with a description (build the role editor
  from it; group by the part before `:`).
- `GET /roles`, `POST /roles` (`name` lowercase like `front_desk`, `description`,
  `permissions`), `PATCH /roles/{role_id}` (name, description),
  `PUT /roles/{role_id}/permissions` (the complete new set),
  `DELETE /roles/{role_id}` (`409` while assigned to anyone).
- `is_system: true` (`super_admin`) can't be changed; disable its edit controls.
- Grant only permissions you hold: disable checkboxes for permissions missing from the
  current user's `permissions`, and the editing of roles that grant any.

**Departments and specializations**

- `GET /departments` (`include_inactive`, `search` in name or code), `POST`,
  `GET`/`PATCH /departments/{department_id}`. Code: 2 to 10 letters or digits, uppercased.
  `head_staff_id` must be an active staff member. Deactivate with
  `{"is_active": false}`; nothing is deleted.
- `GET /specializations`, `POST`, `PATCH /specializations/{specialization_id}`: same
  pattern.

**Staff register**

- `GET /staff` (paged; `include_inactive`, `staff_type`, `department_id`, `search` in
  name or employee number); `POST /staff`; `GET`/`PATCH /staff/{staff_id}`.
- Adding a doctor: `staff_type: "doctor"` **and** a `doctor` object (at least
  `medical_registration_number`; `specialization_ids`, `department_ids` for practice
  departments). Other types must not send `doctor`. A doctor's type can't be changed
  later, and nobody becomes a doctor by editing.
- Doctor details afterwards: `PATCH /staff/{staff_id}/doctor-profile`,
  `PUT /staff/{staff_id}/specializations`, `PUT /staff/{staff_id}/departments`
  (complete new sets; newly added ones must be active).
- Deactivate with `{"is_active": false}`. `409` while the person heads a department,
  or for a doctor with appointments still to happen (today or later); the message
  says how many.
- **Link an account:** `PUT /staff/{staff_id}/account` with `{"user_id": "..."}`, or
  `{"user_id": null}` to unlink. Rules: never your own account (`400`); you must hold
  every permission of the account being linked and of the one being unlinked; for a
  doctor also `schedules:read`, `appointments:read` and `appointments:manage`; an
  account belongs to at most one staff record (`409`); a doctor's link can't change
  while they have a patient in consultation (`409`).

**Doctor schedules and leave**

- `GET /doctors/{doctor_id}/schedule`: weekly `blocks` (`weekday` 1 = Monday ... 7 =
  Sunday, `start_time`, `end_time`, `slot_minutes`, `department`) and `timezone`.
  Times are wall-clock times in the hospital's zone.
- `PUT /doctors/{doctor_id}/schedule` with the **whole week** (`{"blocks": []}`
  clears it). Each block is in one of the doctor's active practice departments, a
  whole number of slots long, and doesn't overlap the doctor's other blocks that day
  (even in another department). Replacing the week doesn't move or check existing
  appointments (section 11); warn the user.
- `GET /doctors/{doctor_id}/leaves` (current and upcoming; `include_past=true` for
  all), `POST /doctors/{doctor_id}/leaves` with `start_date`, `end_date` (both
  included) and `reason`.
  - `409` `This overlaps leave from <start> to <end>. ...`
  - `409` with `appointments`: the doctor has appointments on those days; list them
    (patient number, day, start time) with links to reschedule or cancel, then retry.
    See the example in section 10.
- `DELETE /doctors/{doctor_id}/leaves/{leave_id}` cancels leave that hasn't ended yet
  (`400` once over).

### 3.13 Audit log

`GET /audit-events` (`audit:read`), newest first, paged. Filters: `actor_id` (a user
id), `patient_id` ("who touched this patient's records?"), `action` (one action such
as `payment.received`, or a whole area such as `payment`), `resource_type`,
`resource_id`, `occurred_from` / `occurred_to` (hospital days). Each event has `at`,
`actor` (null for the system and for failed logins), `action`, the resource,
`patient_id`, `details` (ids, numbers, amounts, field names only), `request_id` and
`ip`. Every search is itself recorded (`audit.searched`).

Action areas, for a filter dropdown: `appointment`, `audit`, `auth`, `clinical_note`,
`consultation`, `department`, `invoice`, `leave`, `medical_history`, `medicine`,
`patient`, `payment`, `prescription`, `refund`, `role`, `schedule`, `service`,
`specialization`, `staff`, `stock`, `user`.

---

# Part B: integration

## 4. Authentication

The API uses **bearer tokens in the `Authorization` header**. It sets no cookies and
reads none.

### 4.1 Login and tokens

`POST /auth/login` with `{"email", "password"}` returns:

| Field | Meaning |
|---|---|
| `access_token` | Send on every call: `Authorization: Bearer <access_token>`. A JWT; don't decode it for permissions (it has none). |
| `refresh_token` | Exchange it at `POST /auth/refresh` for a new pair. **Works once.** Also used by `POST /auth/logout`. |
| `token_type` | `"bearer"` |
| `expires_in` | Access token lifetime in seconds (`ACCESS_TOKEN_EXPIRE_MINUTES`, 15 minutes by default). |

Auth responses carry `Cache-Control: no-store`.

### 4.2 Where to keep the tokens

- **Access token: in memory** (a variable in your API client). It is short-lived and
  easy to get again.
- **Refresh token:** the API gives you no cookie option, so it lives in JavaScript
  storage, and anything that runs script on your origin (an XSS bug, a malicious
  dependency) can read it. Choose deliberately:
  - `localStorage` (or IndexedDB): survives reloads and is shared by tabs. Needs the
    cross-tab locking in 4.3.
  - Memory only: safest, but every reload or new tab means signing in again.
  - `sessionStorage`: per tab, but "duplicate tab" copies it, so two tabs then hold
    the same token and race (4.3). If you use it, still lock.
- Whatever you choose: a strict Content Security Policy, no third-party scripts on
  the app's origin, and clear the tokens on logout.

### 4.3 Refreshing: one refresh at a time

Each refresh returns a **new refresh token and invalidates the old one**. Presenting an
already-used refresh token is treated as **theft**: every token of that login is
revoked and **all the user's access tokens stop working at once** (on every device).
Two requests refreshing with the same token at the same moment trigger this too: one
wins, the other looks like a replay.

So the frontend must:

1. **Refresh in one place only.** Within a tab, concurrent requests that get `401`
   must share one refresh. Across tabs, use a browser-wide lock (the Web Locks API,
   `navigator.locks`; it needs HTTPS or `localhost`) or another single-flight scheme
   with `BroadcastChannel`.
2. **Re-read storage after taking the lock.** Another tab may already have refreshed;
   then use its tokens instead of refreshing again.
3. **Store the new refresh token immediately**, before anything else, and drop the old
   one.
4. **On `401` from `/auth/refresh`: the login is over.** Clear the tokens and go to the
   login page. Don't retry with the same token.
5. Don't run the refresh logic for `/auth/*` calls themselves.

A sketch (TypeScript):

```ts
type Session = { access: string; refresh: string; accessExpiresAt: number };
const KEY = "erp.session";
const load = (): Session | null => JSON.parse(localStorage.getItem(KEY) ?? "null");
const save = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s));

// Called when a request failed with 401 using `failedAccess`.
async function refreshSession(failedAccess: string | null): Promise<Session> {
  return navigator.locks.request("erp-token-refresh", async () => {
    const current = load(); // re-read under the lock
    if (!current) throw new SignedOut();
    if (current.access !== failedAccess && current.accessExpiresAt > Date.now() + 5_000) {
      return current; // another request or tab already refreshed
    }
    const res = await fetch(`${API}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: current.refresh }),
    });
    if (res.status === 401) {
      localStorage.removeItem(KEY);
      throw new SignedOut(); // go to the login page
    }
    if (!res.ok) throw new TemporaryFailure(res.status); // 429/503: keep tokens, retry later
    const t = await res.json();
    const next = {
      access: t.access_token,
      refresh: t.refresh_token,
      accessExpiresAt: Date.now() + t.expires_in * 1000,
    };
    save(next); // first thing: the old refresh token is already dead
    return next;
  });
}
```

Then, in your request wrapper: on `401` from a non-auth endpoint, call
`refreshSession(theAccessTokenYouUsed)` and repeat the request **once**. Optionally
refresh shortly before `accessExpiresAt` while the app is in use, through the same
function.

If a refresh request fails on the network after reaching the server, the token may
have been used up; the next attempt then gets `401` and the user signs in again. That
is expected.

### 4.4 Session limits

| Limit | Setting (default) | Effect |
|---|---|---|
| Access token | `ACCESS_TOKEN_EXPIRE_MINUTES` (15) | Refresh when it expires (`expires_in`). |
| Refresh token | `REFRESH_TOKEN_EXPIRE_DAYS` (7) | Not refreshed for this long: sign in again. |
| Whole login | `MAX_SESSION_DAYS` (30) | Absolute: however often it is refreshed, a login ends this many days after it started. The last refresh token is cut short to match. |
| Rate limit on refresh | `REFRESH_RATE_LIMIT` (30/minute per IP) | A refresh loop gets `429`. |

### 4.5 Logging out

| Action | Call | Effect |
|---|---|---|
| Log out (this device) | `POST /auth/logout` with `{"refresh_token"}`; no `Authorization` needed | Ends this login's refresh tokens. Always `204`. The access token keeps working until it expires, so also delete it from memory. |
| Log out everywhere (yourself) | `POST /auth/logout-all` with the access token | Every refresh and access token of the user stops working, this one included. `204`. |
| Sign someone else out | `POST /users/{user_id}/sessions/revoke` (`users:manage`) | Same, for another user (lost phone). |

Changing or resetting the password and being deactivated also end every session.

### 4.6 What 401 and 403 mean

| Status | Meaning | UI |
|---|---|---|
| `401` | Not signed in: the access token is missing, invalid or expired, or the account was deactivated or signed out everywhere. `detail` is `Could not validate credentials` (login itself: `Incorrect email or password`). | Refresh once (4.3); if that fails, go to the login page and keep the user's place. |
| `403` | Signed in but not allowed: `Missing permission: <code>` (or `<a> or <b>`), or a sentence naming the rule (not the appointment's doctor, escalation, system role, ...). | Don't refresh or log out. Show the sentence. If it says `Missing permission`, refetch `GET /users/me` (roles may have changed) and update the menus. |

### 4.7 The current user

`GET /users/me` returns `id`, `email`, `full_name`, `roles` (`id`, `name`),
`is_active`, `email_verified`, `created_at` and `permissions` (sorted codes; a super
admin gets every code). Permissions are read from the database on every request, so
role changes apply immediately on the server; refetch `/users/me` on app start, after
a `403 Missing permission`, and when the window regains focus after a while.

### 4.8 Pages the backend's emails link to

The backend emails links into the frontend. `FRONTEND_URL` is a backend setting (must
be `https://` in production); these routes must exist there:

| Route | Sent by | The page must |
|---|---|---|
| `{FRONTEND_URL}/accept-invite#token=<token>` | `POST /users`, `POST /users/{user_id}/invitation` | Read `token` from `location.hash`, ask for a password, `POST /auth/password/reset` with `{"token", "new_password"}`, then send the user to login. |
| `{FRONTEND_URL}/reset-password#token=<token>` | `POST /auth/password/forgot` | The same. |

The token is in the fragment (after `#`) so it never reaches a server or a `Referer`
header: read `location.hash` (e.g. `new URLSearchParams(location.hash.slice(1)).get("token")`),
not `location.search`, and don't send it to analytics or error trackers. Remove it
from the address bar once read. The email verification code (public sign-up only) is
typed by the user; there is no link for it.

### 4.9 Rate limits

| Endpoint | Setting (default) | Counted per |
|---|---|---|
| `POST /auth/login` | `LOGIN_RATE_LIMIT` (5/minute) | IP |
| `POST /auth/register` | `REGISTER_RATE_LIMIT` (10/hour) | IP |
| `POST /auth/refresh` | `REFRESH_RATE_LIMIT` (30/minute) | IP |
| `POST /auth/verify-email` | `VERIFY_EMAIL_RATE_LIMIT` (10/minute) | IP |
| `POST /auth/verify-email/resend` | `RESEND_VERIFICATION_RATE_LIMIT` (5/hour) | IP |
| `POST /auth/password/forgot` | `FORGOT_PASSWORD_RATE_LIMIT` (5/hour) | IP |
| `POST /auth/password/reset` | `RESET_PASSWORD_RATE_LIMIT` (10/hour) | IP |
| `POST /users/me/password` | `CHANGE_PASSWORD_RATE_LIMIT` (5/hour), `CHANGE_PASSWORD_USER_RATE_LIMIT` (20/hour) | login session, and user |

Over the limit: `429` with `{"detail": "Too many requests, try again later"}` and a
`Retry-After` header (seconds; exposed to cross-origin JavaScript): disable the button
and say "try again in N seconds". A whole hospital behind one IP address shares the
per-IP limits.

## 5. Permissions-driven UI

### 5.1 Permission codes

| Code | Meaning |
|---|---|
| `users:read` | View staff accounts |
| `users:manage` | Invite, update and deactivate accounts, assign their roles, resend invitations, sign users out |
| `roles:read` | View roles and the list of permissions |
| `roles:manage` | Create, rename and delete roles, change their permissions |
| `departments:read` | View departments and specializations |
| `departments:manage` | Create and change departments and specializations |
| `staff:read` | View staff records, doctor profiles and the doctor directory |
| `staff:manage` | Create and change staff records and doctor profiles, link accounts |
| `schedules:read` | View doctors' weekly schedules and leave |
| `schedules:manage` | Change schedules, record and cancel leave |
| `patients:read` | Find patients and view identity and contact details |
| `patients:manage` | Register patients and change their details |
| `medical_history:read` | View medical history (every view is audited) |
| `medical_history:write` | Record and revise medical history |
| `appointments:read` | View appointments, free slots and doctors' queues |
| `appointments:manage` | Book, reschedule, cancel, check in, add walk-ins; run any doctor's queue |
| `consultations:read` | View consultations, their versions and clinical notes (audited) |
| `consultations:write` | Write and sign consultations, for your own appointments as the doctor |
| `clinical_notes:write` | Add clinical notes |
| `medicines:read` | View the medicine catalogue |
| `medicines:manage` | Add and change medicines (not their price) |
| `medicines:price` | Set and change medicines' selling prices |
| `prescriptions:read` | View prescriptions (audited) |
| `prescriptions:write` | Issue and cancel prescriptions, for your own consultations as the doctor |
| `services:read` | View the price list |
| `services:manage` | Add services and change prices |
| `billing:read` | View invoices, payments, refunds and balances |
| `billing:collect` | Issue invoices and take payments |
| `billing:discount` | Give discounts on invoices |
| `billing:refund` | Refund payments and void invoices |
| `pharmacy:read` | View stock, batches, the ledger and stock alerts |
| `pharmacy:manage` | Receive stock, adjust and write off; see the pharmacy report; receive the daily stock alert email |
| `pharmacy:dispense` | Dispense against prescriptions |
| `audit:read` | Search the audit log |
| `reports:financial` | Revenue report and the dashboard's money figures |
| `reports:operational` | Appointments, patients and pharmacy reports, and the dashboard |

`GET /permissions` returns the same list with the backend's own descriptions.

### 5.2 Using permissions in the UI

- Build menus, routes and buttons from `GET /users/me` → `permissions`. Hide what the
  user can never do; disable (with a tooltip) what they can't do *right now*.
- Several endpoints accept any one of several permissions:
  `PATCH /medicines/{medicine_id}` (`medicines:manage` or `medicines:price`, checked per
  field) and `GET /reports/pharmacy` (`reports:operational` or `pharmacy:manage`).
  `GET /prescriptions/{prescription_id}/dispensing` needs both `pharmacy:read` and
  `prescriptions:read`.
- A super admin's `permissions` contains every code, but the rules below still apply
  to them.
- **The server is always the authority.** Permissions can change between page load and
  click, and some rules depend on data. Handle `403` everywhere gracefully.

### 5.3 Rules beyond permissions (predict the 403s)

| Rule | Where | How the UI can tell |
|---|---|---|
| **Being the doctor.** Only the doctor's linked, active account acts as the doctor. | Schedule and leave (view), queue (view, call, complete, no-show) without the permission; consultations and prescriptions always | `GET /staff/me` → its `id` equals the appointment's `doctor.id`, and `is_active` |
| **Consultation author.** After opening, only the account that opened the consultation can save, sign, amend or prescribe on it. | `POST /consultations/{consultation_id}/versions`, `.../sign`, `.../prescriptions` | The first version's `recorded_by.id` equals your user id (`versions[0]` in `GET /consultations/{consultation_id}`) |
| **Prescription issuer.** Only the issuing account cancels. | `POST /prescriptions/{prescription_id}/cancel` | `issued_by.id` equals your user id |
| **Note author.** Only the author corrects a note; kinds need a matching staff record. | `POST /consultations/{consultation_id}/notes` | `author.id`; `GET /staff/me` → `staff_type` and `is_active` |
| **Escalation.** You can only grant permissions you hold, assign or remove roles whose permissions you hold, and manage (edit, deactivate, re-invite, sign out, link) accounts holding nothing beyond your permissions. Message: `You can only grant or manage permissions you have yourself. Missing: ...` | Users, roles, staff account links | Compare the target's roles' permissions (from `GET /roles`) with your `permissions` |
| **Not yourself.** Nobody changes their own roles or `is_active`, or links/unlinks their own account. | `PUT /users/{user_id}/roles`, `PATCH /users/{user_id}`, `PUT /staff/{staff_id}/account` | Target id equals your id (these are `400`s) |
| **System roles** can't be changed or deleted. | `/roles/{role_id}` writes | `is_system: true` |
| **Discount** needs `billing:discount`; **price** needs `medicines:price`. | `POST /invoices`, medicines | Permission check per field |

## 6. API conventions

### 6.1 Base URL and documentation

- Base: `https://<api-host>/api/v1`. Health: `/health/live` (process up),
  `/health/ready` (database and Redis reachable; `503` names which is down).
- Interactive docs at `/docs` and `/redoc`, schema at `/api/v1/openapi.json`, while the
  backend setting `DOCS_ENABLED` is true (the default). Production may turn it off;
  keep a copy of `openapi.json` with the frontend source.
- Generate types from the schema, e.g.
  `npx openapi-typescript https://<api-host>/api/v1/openapi.json -o src/api/schema.d.ts`,
  and regenerate when the backend changes. Every operation's description starts with
  who may call it, and documented error responses list the meaningful `detail`
  messages.

### 6.2 Requests

- JSON bodies (`Content-Type: application/json`), UTF-8.
- Request bodies are limited to `MAX_REQUEST_BODY_BYTES` (1,000,000 bytes); larger
  ones get `413`.
- Send only the headers `Authorization`, `Content-Type` (and `Accept` etc.). Custom
  headers are refused by the CORS preflight when the app is on another origin.

### 6.3 Error body

Every error except `422` (and `413`, see 6.5) is JSON (`ErrorBody` in `/docs`):

```json
{"detail": "Patient not found"}
```

`detail` is a sentence written for people: show it. Don't branch on its text, except
for the one retry case in 6.6. A few errors add fields:

| Extra field | When | Use |
|---|---|---|
| `matches` | `409` from `POST /patients` (likely duplicate) | Show the possible matches; resend with `"confirm_new": true` |
| `current_version` | `409` saving a consultation or medical history entry based on an old version | Reload, review, save again with the new version |
| `appointments` | `409` from `POST /doctors/{doctor_id}/leaves` | List the clashing appointments |

### 6.4 Validation errors (422)

FastAPI's format: `detail` is a list.

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "password"],
      "msg": "String should have at least 1 character",
      "input": "",
      "ctx": {"min_length": 1}
    }
  ]
}
```

- `loc` is the path to the field: `["body", "items", 0, "quantity"]` for a list item,
  `["query", "limit"]` for a query parameter. Drop the first element and match the
  rest to your form field names.
- A rule that spans several fields (a doctor without `doctor` details, an estimated
  birth date without a date, two primary diagnoses, a leave ending before it starts)
  has `loc: ["body"]` and a `msg` starting with `Value error, `. Show it at the top of
  the form.
- `msg` is English from the validation library; map `type` to your own copy if you
  translate the UI. Validate client-side with the rules in section 8 so 422s are rare.

### 6.5 Status codes

| Code | Meaning | UI |
|---|---|---|
| `200` / `201` | OK / created; the body is the record | |
| `202` | Accepted: an email is queued (always for forgot-password and resend) | Show the `detail` |
| `204` | Done, no body | |
| `400` | Breaks a business rule (including unknown ids in the body) | Show `detail` next to the action |
| `401` | Not signed in | Section 4.6 |
| `403` | Not allowed | Section 4.6 |
| `404` | The record in the path doesn't exist (or "Nobody is waiting", "No consultation has been opened ...") | Show `detail`; sometimes an empty state |
| `409` | Conflicts with current data: duplicate, taken slot, stale version, stock changed | Show `detail`, reload the affected data |
| `413` | Body too large (over `MAX_REQUEST_BODY_BYTES`, 1 MB by default): `{"detail": "The request body is too large"}` | Show `detail` |
| `422` | Invalid input | Section 6.4 |
| `429` | Rate limited | Section 4.9 |
| `503` | Database, Redis or the job queue unavailable | "Service unavailable, try again shortly"; safe to retry reads |

Be ready for a non-JSON body on any unexpected error (check `Content-Type`) and show a
generic message with the request ID (6.12).

### 6.6 "Please try again" (409)

Any write can get `409` with exactly
`Another change to the same records got in the way. Please try again.` The database
rolled the request back (a deadlock between simultaneous requests), so nothing was
saved and repeating the request is safe; you may retry it automatically once or twice
after a short random delay. Other `409`s are real conflicts: don't auto-retry them.

### 6.7 Lists and paging

- Paged lists take `offset` (default 0) and `limit` (1 to 200, default 50) and return
  `{"items": [...], "total": <all matching rows>}`. There is no `offset`/`limit` echo in
  the body; keep them in the client. Pages = `ceil(total / limit)`.
- Paged: `GET /users`, `/staff`, `/patients`, `/appointments`, `/medicines`,
  `/services`, `/invoices`, `/audit-events`.
- Not paged (plain JSON arrays of every row): roles, permissions, departments,
  specializations, doctors, leave, a patient's history/consultations/prescriptions,
  notes, a consultation's prescriptions, batches, movements, stock lists.
- `include_inactive=true` (departments, specializations, staff, medicines, services)
  also lists deactivated records, which are hidden by default. Reference data is
  deactivated, never deleted; show inactive rows greyed out in admin screens and keep
  them out of pickers.
- Search parameters (`search`) take 1 to 100 characters.

### 6.8 Money

- Amounts are **decimal strings with two places**: `"250.00"`. In one currency, the
  backend's `CURRENCY` (default `BDT`), returned as `currency` on invoices, receipts,
  balances and money reports.
- Send amounts as strings too (`"amount": "250.00"`). At most two decimals and 12
  digits (up to `"9999999999.99"`).
- Never do money arithmetic in floating point. Totals, balances and refundable amounts
  come from the server. For a preview (e.g. an invoice being built), use integer cents
  or a decimal library.
- Format for display with `Intl.NumberFormat(locale, { style: "currency", currency })`
  using the `currency` field.
- Figures in reports can be negative.

### 6.9 Time

- **Responses:** every timestamp is ISO 8601 in the hospital's time zone with its
  offset, e.g. `2030-01-07T09:00:00+06:00`.
- **Requests:** timestamps must include an offset (any offset, or `Z`); a timestamp
  without one is a `422`. For bookings, send the slot's `start_at` back unchanged.
- **Dates** (`YYYY-MM-DD`) are hospital days: `date=`, `queue_date`, birth dates,
  leave, report periods. Ranges include both ends.
- **Weekly schedule times** are wall-clock times in the hospital's zone (`09:30`),
  without a date or offset.
- **Display everything in the hospital's time zone**, whatever the browser's zone is
  (a doctor checking the schedule from abroad should see clinic hours). Get the zone
  name (an IANA name such as `Asia/Dhaka`) from the `timezone` field of
  `GET /doctors/{doctor_id}/availability`, `GET /doctors/{doctor_id}/schedule` or a
  report's `period`, or configure it in the frontend to match `HOSPITAL_TIMEZONE`; then
  format with `Intl.DateTimeFormat(locale, { timeZone })`.
- **"Today"** is the hospital's today. Don't compute it from the browser clock; read
  `date` from `GET /doctors/{doctor_id}/queue` (no `date=`) or `today` from
  `GET /dashboard`, or compute it in the hospital zone.
- Rules that use "today": availability and booking (no past days, at most
  `APPOINTMENT_BOOKING_DAYS_AHEAD` ahead), check-in (on the day), birth and onset dates
  (not in the future), batch expiry (after today), cancelling leave (not ended).

### 6.10 PATCH semantics

- `PATCH` changes only the fields sent. Omit a field to keep it.
- `null` clears an optional field (e.g. a patient's `email`). Fields that can't be
  empty (names, `sex`, `is_active`, prices once set, ...) refuse `null` with `422`.
- Build PATCH bodies from the fields the user actually changed. Sending the whole form
  can trip per-field permission checks (medicine price) or own-account rules
  (`is_active` on yourself).
- `PUT` endpoints replace a whole set: user roles, role permissions, doctor
  specializations and departments, the weekly schedule.

### 6.11 CSV downloads

Reports accept `format=csv` and return `text/csv` with a UTF-8 byte order mark (for
Excel) and a `Content-Disposition` filename. Because the request needs the
`Authorization` header, download with `fetch` and save the blob:

```ts
const res = await api.get(`/reports/revenue?date_from=${from}&date_to=${to}&format=csv`);
const url = URL.createObjectURL(await res.blob());
const a = Object.assign(document.createElement("a"), {
  href: url,
  download: `revenue_${from}_${to}.csv`,
});
a.click();
URL.revokeObjectURL(url);
```

The backend's file name is in `Content-Disposition` (exposed to cross-origin
JavaScript), `<report>_<date_from>_<date_to>.csv` (`revenue`, `appointments`,
`patients`, `pharmacy`); read it from there or build the same name as above. The CSV has
the `rows` only; totals and breakdowns are in the JSON.

### 6.12 Request ID

Every response has an `X-Request-ID` header (exposed to cross-origin JavaScript). The
server logs and the audit log record the same ID. Show it in error dialogs ("Reference:
f3cd95bb...") and attach it to bug reports and error-tracker events. The server
generates it and, by default, ignores one sent by the client.

### 6.13 CORS

Browsers can call the API from another origin only if that origin is listed in the
backend setting `CORS_ORIGINS` (comma-separated; `*` is refused in production). Without
it the browser blocks every call. The alternative is serving the frontend and the API
under one origin behind a reverse proxy. Response headers your code can read
cross-origin: `X-Request-ID`, `Retry-After` and `Content-Disposition`.

## 7. State machines and enums

Labels are suggestions for the UI; values are what the API sends and accepts.

### 7.1 Appointments

```mermaid
stateDiagram-v2
    [*] --> scheduled: POST /appointments
    [*] --> checked_in: POST /appointments/walk-ins
    scheduled --> scheduled: reschedule
    scheduled --> checked_in: check-in (on the day)
    scheduled --> cancelled: cancel
    scheduled --> no_show: no-show (from start time), hourly job (later days)
    checked_in --> in_consultation: call, queue/next
    checked_in --> cancelled: cancel
    checked_in --> no_show: no-show, hourly job (later days)
    in_consultation --> completed: complete
```

| Status (`AppointmentStatus`) | Label | Allowed next steps |
|---|---|---|
| `scheduled` | Booked | `POST /appointments/{appointment_id}/reschedule`, `POST /appointments/{appointment_id}/check-in` (on its day), `POST /appointments/{appointment_id}/cancel` (today or later), `POST /appointments/{appointment_id}/no-show` (once its start time has passed) |
| `checked_in` | Waiting | `POST /appointments/{appointment_id}/call` or `POST /doctors/{doctor_id}/queue/next` (today only), `POST /appointments/{appointment_id}/cancel`, `POST /appointments/{appointment_id}/no-show` |
| `in_consultation` | With the doctor | `POST /appointments/{appointment_id}/complete`; the consultation can be opened |
| `completed` | Completed | None (consultation can still be opened or written) |
| `cancelled` | Cancelled | None; time freed |
| `no_show` | No-show | None; time freed |

| Enum | Values (label) |
|---|---|
| `AppointmentKind` | `scheduled` (Booked), `walk_in` (Walk-in) |
| `AppointmentEventType` | `booked` (Booked), `walked_in` (Walked in), `rescheduled` (Rescheduled), `cancelled` (Cancelled), `checked_in` (Checked in), `called` (Called in), `completed` (Completed), `no_show` (No-show) |

### 7.2 Consultations

```mermaid
stateDiagram-v2
    [*] --> draft: open (version 1)
    draft --> draft: save (new version)
    draft --> signed: sign (new version, needs a diagnosis)
    signed --> signed: amend (new version, needs change_reason)
```

| Enum | Values (label) |
|---|---|
| `ConsultationStatus` | `draft` (Draft), `signed` (Signed) |
| `DiagnosisKind` | `primary` (Primary), `secondary` (Secondary), `provisional` (Provisional) |
| `NoteKind` | `doctor_note` (Doctor's note), `nursing_note` (Nursing note), `progress_note` (Progress note) |

### 7.3 Medical history

| Enum | Values (label) |
|---|---|
| `HistoryCategory` | `allergy` (Allergy), `chronic_condition` (Chronic condition), `past_surgery` (Past surgery), `current_medication` (Current medication), `family_history` (Family history), `immunization` (Immunization), `other` (Other) |
| `HistoryStatus` | `active` (Active), `resolved` (Resolved), `entered_in_error` (Entered in error; only through a revision, final) |
| `Severity` | `mild` (Mild), `moderate` (Moderate), `severe` (Severe), `life_threatening` (Life-threatening) |

### 7.4 Prescriptions and medicines

| Enum | Values (label) |
|---|---|
| `PrescriptionStatus` | `active` (Active), `cancelled` (Cancelled). A cancelled prescription can't be dispensed. |
| `Route` | `oral` (Oral), `sublingual` (Sublingual), `intravenous` (Intravenous), `intramuscular` (Intramuscular), `subcutaneous` (Subcutaneous), `topical` (Topical), `inhaled` (Inhaled), `nasal` (Nasal), `ophthalmic` (Eye), `otic` (Ear), `rectal` (Rectal), `other` (Other) |
| `MedicineForm` | `tablet`, `capsule`, `syrup`, `suspension`, `injection`, `infusion`, `cream`, `ointment`, `drops`, `inhaler`, `suppository`, `powder`, `other` (capitalise for labels) |

### 7.5 Invoices

Status is calculated, never stored:

```mermaid
stateDiagram-v2
    [*] --> unpaid: issued with a balance
    [*] --> paid: issued with total 0 (full waiver)
    unpaid --> partially_paid: payment
    partially_paid --> paid: payment of the rest
    unpaid --> paid: payment in full
    paid --> partially_paid: refund
    partially_paid --> unpaid: refund of everything paid
    paid --> unpaid: refund of everything paid
    unpaid --> void: void (not for dispensed medicines)
```

- `balance` = `total` − (`paid` − `refunded`); 0 on a void invoice.
- `paid` when the balance is 0 or less; `partially_paid` when something net is paid;
  else `unpaid`; `void` once voided (only possible while net paid is 0).

| Enum | Values (label) |
|---|---|
| `InvoiceStatus` | `unpaid` (Unpaid), `partially_paid` (Partly paid), `paid` (Paid), `void` (Void) |
| `PaymentMethod` | `cash` (Cash), `card` (Card), `mobile_banking` (Mobile banking), `bank_transfer` (Bank transfer), `other` (Other) |
| `ServiceCategory` | `consultation` (Consultation), `laboratory` (Laboratory), `imaging` (Imaging), `procedure` (Procedure), `bed` (Bed), `other` (Other). The revenue report's `by_category` also has a category for dispensed medicines. |

### 7.6 Stock

| `MovementKind` | Label | Quantity | Created by |
|---|---|---|---|
| `received` | Received | + | `POST /medicines/{medicine_id}/batches` |
| `dispensed` | Dispensed | − | `POST /prescriptions/{prescription_id}/dispense` |
| `adjustment` | Stock count correction | + or − | `POST /batches/{batch_id}/adjustments` |
| `write_off` | Written off | − | `POST /batches/{batch_id}/adjustments` |

A batch's `quantity_on_hand` is the running total of its movements and never goes
below zero.

### 7.7 People and staff

| Enum | Values (label) |
|---|---|
| `Sex` | `male` (Male), `female` (Female), `other` (Other), `unknown` (Unknown) |
| `BloodGroup` | `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-` |
| `StaffType` | `doctor` (Doctor), `nurse` (Nurse), `receptionist` (Receptionist), `pharmacist` (Pharmacist), `accountant` (Accountant), `lab_technician` (Lab technician), `administrator` (Administrator), `other` (Other) |
| `EmploymentType` | `full_time` (Full time), `part_time` (Part time), `visiting` (Visiting) |

## 8. Validation rules for forms

Mirror these client-side; `/docs` has the full schemas. Text fields (not passwords)
are trimmed of surrounding spaces before length checks, so trim before validating.

**Accounts**

| Field | Rule |
|---|---|
| Email | A valid address; stored lowercase |
| New password (sign-up, reset, change, invitation) | 8 to 128 characters |
| Password at login | 1 to 128 characters |
| Account `full_name` | 1 to 255 characters, optional |
| Verification code | Exactly 6 digits |
| Role `name` | `^[a-z][a-z0-9_]{1,49}$` (lowercase, digits, `_`; 2 to 50); `description` up to 255 |

**Patients**

| Field | Rule |
|---|---|
| `full_name`, `emergency_contact_name` | 2 to 200 characters |
| `sex` | Required at registration (section 7.7) |
| `date_of_birth` | Not in the future (hospital day); `dob_is_estimated: true` needs a date |
| `phone`, `emergency_contact_phone` | Spaces, dashes, dots and brackets are removed, then `^\+?[0-9]{5,15}$` |
| `email` | A valid address |
| `national_id` | `^[A-Za-z0-9-]{4,30}$`, uppercased, unique |
| `address` | Up to 500; `emergency_contact_relationship` up to 50 |

**Structure and staff**

| Field | Rule |
|---|---|
| Department / specialization `name` | 2 to 100 characters, unique ignoring case |
| Department `code` | `^[A-Z][A-Z0-9]{1,9}$` after uppercasing, unique |
| `description` | Up to 500; department `location` up to 100 |
| Staff and department `phone` | `^\+?[0-9 ()-]{3,30}$` |
| Staff `full_name` | 2 to 200; `designation` up to 100 |
| `medical_registration_number` | `^[A-Za-z0-9/-]{2,50}$`, uppercased, unique |
| `qualifications` / `bio` | Up to 500 / 2000 |
| Schedule block | `weekday` 1 to 7; `start_time` before `end_time`, whole minutes (`HH:MM`); `slot_minutes` 5 to 240 (default 15); length a whole number of slots; up to 50 blocks; no overlaps per weekday (server) |
| Leave | `end_date` not before `start_date`; at most a year (end − start ≤ 365 days); `reason` up to 200 |

**Appointments and clinical**

| Field | Rule |
|---|---|
| `reason_for_visit`, reschedule `note` | Up to 500 |
| Any `reason` / `change_reason` (cancel, void, refund, adjustment, amendment, history revision, prescription cancel) | 3 to 500 characters |
| History `title` / `details` | 2 to 200 / up to 2000; `onset_date` not in the future |
| `chief_complaint` | Required, 2 to 500 |
| `symptoms`, `examination`, `assessment_plan` | Up to 4000 each |
| Diagnoses | Up to 20; at most one `primary`; `description` 2 to 300 |
| `icd10_code` | Uppercased, then `^[A-TV-Z][0-9][0-9AB](\.[0-9A-TV-Z]{1,4})?$` (e.g. `J45.909`; no `U` codes) |
| `follow_up_date` | After the visit day (server); `follow_up_instructions` up to 1000 |
| Note `text` | 2 to 4000 |
| Prescription | 1 to 30 items; `dose` and `frequency` 1 to 50; `duration_days` 1 to 365 or empty ("until reviewed"); `quantity` 1 to 10,000; `instructions` up to 300; `notes` up to 1000 |

**Billing and pharmacy**

| Field | Rule |
|---|---|
| Money (prices, discounts, unit cost) | ≥ 0, at most 2 decimals and 12 digits |
| Payment / refund `amount` | > 0, same format; at most the balance / the refundable amount (server) |
| Payment `reference` | 1 to 100 |
| Service `code` | Uppercased, then `^[A-Z0-9][A-Z0-9-]{1,29}$`, unique; `name` 2 to 200 |
| Invoice | 1 to 50 lines, `quantity` 1 to 1000; discount ≤ subtotal and needs a reason; total ≤ 9,999,999,999.99 |
| Medicine | `name`, `generic_name` 2 to 150; `strength` 1 to 50; unique by name + form + strength ignoring case; `reorder_level` 0 to 1,000,000 |
| Batch | `batch_number` 1 to 50, unique per medicine; `expiry_date` after today; `quantity` 1 to 1,000,000; `supplier` 1 to 200 |
| Adjustment | `quantity` −1,000,000 to 1,000,000, not 0; `write_off` negative only |
| Dispense | 1 to 30 lines; `quantity` 1 to 100,000 and at most what remains (server) |

**Query parameters**

| Parameter | Rule |
|---|---|
| `offset` / `limit` | ≥ 0 / 1 to 200 |
| `search` | 1 to 100 characters |
| Days in filters (`date`, `issued_from`, `occurred_from`, ...) | 1900-01-01 to 2999-12-31 |
| Report period | At most 366 days |
| `days` on `/pharmacy/expiring` | 0 to 730 |
| Audit `action`, `resource_type` / `resource_id` | Up to 60 / 64 characters |

## 9. Keeping data fresh, and retrying safely

### 9.1 No push

The API has no WebSockets, server-sent events or webhooks. Poll what changes while a
screen is open, and refetch after your own changes.

| Screen | Suggestion |
|---|---|
| Queue board, my queue | Poll `GET /doctors/{doctor_id}/queue` every 10 to 15 seconds while visible; refetch right after every queue action and after any `409` |
| Today's appointments (front desk) | Poll every 30 to 60 seconds |
| Dashboard | Poll every 60 seconds |
| Availability | Fetch when the day or doctor changes, and again before confirming; always after a booking `409` |
| Stock lists, reports | On demand, plus a refresh button |
| Clinical records | Fetch when opened; the `409` + `current_version` mechanism covers concurrent edits |

Pause polling when the tab is hidden (`document.visibilityState`), and back off on
`503`. Only the endpoints in section 4.9 are rate-limited, so polling the others
doesn't cause `429`s, but every poll is real database work: keep intervals modest.

### 9.2 After a change

Every write returns the updated record: use it to update the screen, then refetch
lists that depend on it (a payment changes the invoice, the patient balance and the
dashboard; a check-in changes the queue and today's list).

### 9.3 Retrying after a network error or timeout

There are no idempotency keys. If a write's response was lost, it may or may not have
happened. What a blind retry does:

| Request | A repeated request... | After a lost response |
|---|---|---|
| `PATCH`, `PUT`, `DELETE` | Ends in the same state | Retry |
| Check-in, call, complete, no-show, cancel, void, prescription cancel, sign | Gets `400`/`409` if the first one worked | Retry, and treat "already ..." as success after reloading |
| Consultation save, history revision | Gets `409` (stale version) or `400` `Nothing to change` if the first worked | Reload and compare |
| Open consultation, invite user, register patient, create department/specialization/role/service/medicine, receive batch, add leave, book, walk-in | Usually refused as a duplicate (`409`): the record or appointment already exists. A patient registration repeated with a birth date or phone returns `409` with `matches` that include the patient just created; one with only a name and sex **creates a second patient** | Reload, or search, before retrying |
| **Take payment, refund** | **Records money twice** if the amount still fits | **Never blind-retry.** Reload the invoice (`payments`, `balance`) or payment (`refunds`) first |
| **Issue invoice** | **Creates a second invoice** | Check `GET /invoices?patient_id=` first |
| **Dispense** | **Dispenses again** if enough remains | Check `GET /prescriptions/{prescription_id}/dispensing` first |
| **Stock adjustment** | **Adjusts twice** | Check `GET /batches/{batch_id}/movements` first |
| **Issue prescription, add clinical note, add history entry, add staff member** (non-doctor) | **Creates a duplicate** | Check the list first |

Disable submit buttons while a request is in flight, so a double click doesn't send
twice. The `409` "Please try again" response (6.6) is the exception: nothing was saved,
so repeating is safe.

## 10. Example payloads

All data is fictional. Request bodies below validate against the API's schemas; ids are
placeholders.

**Login** (`LoginRequest`):

```json
{"email": "front.desk@example.com", "password": "correct-horse-battery"}
```

Response (`Token`):

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example.signature",
  "refresh_token": "example-refresh-token-value",
  "token_type": "bearer",
  "expires_in": 900
}
```

**Refresh** (`RefreshRequest`):

```json
{"refresh_token": "example-refresh-token-value"}
```

**Accept an invitation or reset a password** (`ResetPasswordRequest`):

```json
{"token": "token-from-the-link-fragment-0123456789", "new_password": "a-new-long-password"}
```

**Invite a user** (`UserInvite`):

```json
{
  "email": "nurse.sample@example.com",
  "full_name": "Nadia Sample",
  "role_ids": ["0b7e3c1a-4d5f-4e6a-9b8c-7d6e5f4a3b2c"]
}
```

**Register a patient** (`PatientCreate`):

```json
{
  "full_name": "Nadia Sample",
  "sex": "female",
  "date_of_birth": "1990-04-12",
  "phone": "+880 1700-000000",
  "address": "House 1, Road 1, Sample Town",
  "emergency_contact_name": "Sam Sample",
  "emergency_contact_relationship": "Spouse",
  "emergency_contact_phone": "+880 1700-000001"
}
```

Likely duplicate (`409`, `DuplicatePatientError`):

```json
{
  "detail": "This patient may already be registered. Check the matches; to register a new patient anyway, send the request again with confirm_new set to true.",
  "matches": [
    {
      "id": "3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c",
      "patient_number": "P-000123",
      "full_name": "Nadia Sample",
      "sex": "female",
      "date_of_birth": "1990-04-12",
      "phone": "+8801700000000"
    }
  ]
}
```

**Book an appointment** (`AppointmentCreate`):

```json
{
  "patient_id": "3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c",
  "doctor_id": "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a",
  "department_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "start_at": "2030-01-07T09:00:00+06:00",
  "reason_for_visit": "Follow-up visit"
}
```

**Walk-in** (`WalkInCreate`):

```json
{
  "patient_id": "3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c",
  "doctor_id": "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a",
  "department_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
}
```

**Weekly schedule** (`WeeklyScheduleUpdate`):

```json
{
  "blocks": [
    {
      "department_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "weekday": 1,
      "start_time": "09:00",
      "end_time": "13:00",
      "slot_minutes": 15
    }
  ]
}
```

**Leave** (`LeaveCreate`):

```json
{"start_date": "2030-02-03", "end_date": "2030-02-07", "reason": "Conference"}
```

Clash with bookings (`409`, `LeaveClashError`):

```json
{
  "detail": "The doctor has 1 appointment(s) on these days. Reschedule or cancel them first.",
  "appointments": [
    {
      "id": "5d6e7f8a-9b0c-4d1e-8f2a-3b4c5d6e7f8a",
      "patient_number": "P-000123",
      "queue_date": "2030-02-04",
      "start_at": "2030-02-04T09:00:00+06:00"
    }
  ]
}
```

**Save a consultation** (`ConsultationSave`):

```json
{
  "chief_complaint": "Cough for two weeks",
  "symptoms": "Dry cough, worse at night",
  "examination": "Chest clear on auscultation",
  "assessment_plan": "Trial of inhaler; review in two weeks",
  "diagnoses": [
    {"kind": "provisional", "description": "Cough-variant asthma", "icd10_code": "J45.991"}
  ],
  "follow_up_date": "2030-01-21",
  "follow_up_instructions": "Return sooner if breathless",
  "based_on_version": 1
}
```

Stale version (`409`, `StaleVersionError`):

```json
{
  "detail": "This consultation has changed since version 1; it is now at version 2. Review the latest version and try again.",
  "current_version": 2
}
```

**Sign** (`ConsultationSign`):

```json
{"based_on_version": 2}
```

**Clinical note** (`ClinicalNoteCreate`):

```json
{"kind": "progress_note", "text": "Observations stable; resting."}
```

**Medical history entry** (`HistoryEntryCreate`) and a revision (`HistoryRevision`):

```json
{"category": "allergy", "title": "Penicillin", "details": "Hives within an hour", "severity": "moderate", "status": "active"}
```

```json
{"status": "resolved", "change_reason": "No reaction on re-test", "based_on_version": 1}
```

**Prescription** (`PrescriptionCreate`):

```json
{
  "items": [
    {
      "medicine_id": "4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f",
      "dose": "1 tablet",
      "route": "oral",
      "frequency": "1+0+1",
      "duration_days": 5,
      "quantity": 10,
      "instructions": "After meals"
    }
  ],
  "notes": "Review if no better in a week"
}
```

**Invoice** (`InvoiceCreate`):

```json
{
  "patient_id": "3f6c1a52-8a6e-4f0e-9b7c-1d2e3f4a5b6c",
  "appointment_id": "5d6e7f8a-9b0c-4d1e-8f2a-3b4c5d6e7f8a",
  "items": [{"service_id": "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d", "quantity": 1}]
}
```

**Payment** (`PaymentCreate`):

```json
{"amount": "250.00", "method": "cash"}
```

Receipt (`PaymentReceipt`):

```json
{
  "invoice_number": "INV-000042",
  "invoice_total": "500.00",
  "balance_after": "250.00",
  "currency": "BDT",
  "payment": {
    "id": "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e",
    "receipt_number": "RCPT-000107",
    "invoice_id": "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
    "amount": "250.00",
    "method": "cash",
    "reference": null,
    "received_by": {
      "id": "0f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f",
      "full_name": "Sam Sample",
      "email": "front.desk@example.com"
    },
    "received_at": "2030-01-07T10:15:00+06:00",
    "refunded": "0.00",
    "refundable": "250.00",
    "refunds": []
  }
}
```

**Refund** (`RefundCreate`):

```json
{"amount": "100.00", "method": "cash", "reason": "Charged twice for the X-ray"}
```

**Receive a batch** (`BatchReceive`):

```json
{"batch_number": "LOT-0001", "expiry_date": "2031-06-30", "quantity": 500, "unit_cost": "1.20", "supplier": "Sample Pharma Ltd"}
```

**Write off** (`StockAdjustment`):

```json
{"kind": "write_off", "quantity": -20, "reason": "Damaged in storage"}
```

**Dispense** (`DispenseRequest`):

```json
{"items": [{"prescription_item_id": "6e7f8a9b-0c1d-4e2f-9a3b-4c5d6e7f8a9b", "quantity": 10}]}
```

## 11. Current behaviour to warn users about

These are how the backend behaves today. Some are open decisions; design the UI so
users aren't surprised.

1. **Replacing a weekly schedule doesn't look at bookings.** `PUT
   /doctors/{doctor_id}/schedule` succeeds even if existing appointments fall outside
   the new hours; they stay booked. Before saving, list the doctor's upcoming
   appointments (`GET /appointments?doctor_id=`) and warn.
2. **A partly dispensed prescription can be cancelled.** What was handed over stays
   dispensed and billed; the rest can no longer be dispensed. Show the dispensing
   status next to the cancel action.
3. **Leave can be recorded for past days**, but leave that has ended can't be cancelled.
   Confirm past dates before saving.
4. **`GET /users` lists every account, active or not**, oldest first, with no search or
   filter. Filter and sort on the client (or page through), and mark inactive and
   pending accounts clearly.
5. **An appointment left `in_consultation` stays so.** The hourly job only marks
   unarrived and waiting patients. Completing it still works later. Until then, the
   doctor's account link can't be changed. Remind doctors to complete their last
   patient.
6. **Pharmacists can't search patients** with the starter roles (section 3.10).
7. **`admin` can't assign most starter roles** (section 2), by the escalation rule.
8. **Front desk has no dashboard** with the starter roles (it needs
    `reports:operational`).

## 12. Checklist before go-live

- [ ] `FRONTEND_URL` on the backend is the app's `https://` address, and the routes
      `/accept-invite` and `/reset-password` exist, read the token from
      `location.hash`, remove it from the address bar and keep it out of analytics.
- [ ] The frontend's origin is in `CORS_ORIGINS` (or app and API share one origin).
- [ ] Refresh is single-flight within a tab and across tabs; the new refresh token is
      stored at once; a `401` from `/auth/refresh` sends the user to login.
- [ ] Logout calls `POST /auth/logout` and clears both tokens; change password ends the
      session in the UI.
- [ ] Menus and actions follow `GET /users/me` → `permissions` (no hard-coded role
      names); doctor-only views use `GET /staff/me`.
- [ ] Every `403` shows its `detail`; every `409` shows its `detail` and reloads the
      data (with the `matches`, `current_version` and `appointments` cases handled).
- [ ] Forms map `422` `loc` paths to fields and show `loc: ["body"]` errors at the top.
- [ ] Times and dates are shown in the hospital's time zone, and "today" is the
      hospital's today.
- [ ] Money is handled as strings, formatted with the response's `currency`, never
      added up in floats.
- [ ] Payments, refunds, invoices, dispensing and stock adjustments are never retried
      blindly; submit buttons are disabled while sending.
- [ ] Polling pauses in hidden tabs and backs off on `429`/`503`.
- [ ] Error dialogs and bug reports include the `X-Request-ID`.
- [ ] Forgot-password, resend and login errors stay as vague as the API's replies.
- [ ] A copy of `/api/v1/openapi.json` is kept with the frontend, in case `/docs` is
      disabled in production (`DOCS_ENABLED=false`).
