# Hospital ERP frontend

The staff web app for the hospital ERP backend: front desk, doctors, nurses, billing,
pharmacy, administration, reports and audit. Built from `frontend-guide.md`, which is
the API contract; `DESIGN.md` holds the design system and code conventions.

Next.js 16 (App Router), React 19, TypeScript, TanStack Query, react-hook-form + zod,
MUI (Material UI) with a Material 3-leaning theme (`src/theme/`).

## Running it

```bash
npm install
cp .env.example .env.local     # then edit
npm run dev                    # http://localhost:3000, needs the backend
npm run dev:mock               # no backend: in-browser mock API with demo data
```

Mock mode demo accounts all use the password `demo-password`:
`admin@demo.test` (super admin), `frontdesk@demo.test`, `doctor@demo.test`,
`nurse@demo.test`, `pharmacist@demo.test`, `accountant@demo.test`,
`manager@demo.test` (admin), `auditor@demo.test`. `npm run build` refuses to run with
`NEXT_PUBLIC_MOCK_API=true`; `npm run build:mock` makes a demo build on purpose.

Production:

```bash
NEXT_PUBLIC_MOCK_API=false npm run build     # overrides .env.local
API_PROXY_TARGET=https://api.internal node .next/standalone/server.js
```

`output: "standalone"` produces a self-contained server in `.next/standalone` (copy
`.next/static` and `public` next to it, as usual for standalone builds).

## Configuration

See `.env.example`. `NEXT_PUBLIC_*` values are fixed at build time; `API_PROXY_TARGET`
is read by the running server, so one build works with any backend address.

Two ways to reach the API:

1. **Same origin (recommended).** Leave `NEXT_PUBLIC_API_BASE_URL=/api/v1` and set
   `API_PROXY_TARGET`; Next forwards `/api/*` and `/health/*` to the backend. Or put
   both behind one reverse proxy. No CORS setup needed.
2. **Cross origin.** Set `NEXT_PUBLIC_API_BASE_URL=https://api.example.org/api/v1` and
   add this app's origin to the backend's `CORS_ORIGINS`. The CSP's `connect-src`
   picks up that origin automatically.

On the backend, `FRONTEND_URL` must be this app's `https://` address; the email links
land on `/accept-invite` and `/reset-password`.

## How the guide's rules are implemented

| Guide | Where |
|---|---|
| 3.1 Two-factor login: code step at sign-in (challenge in memory only), set-up, recovery codes shown on the login page after enabling, turning off, admin reset | `src/features/auth/LoginPage.tsx`, `src/features/account/TwoFactorSection.tsx`, `src/auth/RecoveryCodes.tsx`, `src/features/admin/UserDetailPage.tsx` |
| 3.1 The hospital requires two-factor login: its 403 is caught once and routes to set-up (the only other `detail` the app matches, as the guide asks) | `onTwoFactorRequired` in `src/api/client.ts`, `src/auth/AuthProvider.tsx` |
| 3.2 Chart overview as the first tab: one audited call, each panel only for sections in `included`, "None recorded" for empty ones; vital signs tab (record in fixed units with the backend's bounds, withdraw your own, never resent after a lost connection) | `src/features/patients/PatientOverviewTab.tsx`, `src/api/patientChart.ts`, `src/features/vitals/`, `src/lib/vitals.ts` |
| 3.2 Texts sent on the Details tab (failed ones say whether they'll be retried); "Merge into another patient" with a confirmation naming both numbers, re-reading the record after a lost connection; "Export record" as PDF or JSON, saying it holds only what the reader may see, with the guide's 503 and 429 wording | `src/features/patients/PatientTexts.tsx`, `MergePatientDialog.tsx`, `ExportRecordDialog.tsx` |
| 3.2 Vaccinations tab: each schedule dose by dose (given, overdue, due, upcoming, needs a birth date), record a dose pre-filled from its row (batch required when given here, card doses of retired vaccines allowed), withdraw your own; the overview's "vaccinations due" banner; admin vaccines and schedules at `/admin/vaccines` (schedules replaced whole with PUT, an age-limit prompt for infant schedules) | `src/features/vaccinations/` |
| 3.2 Consents tab: consents and refusals latest first (withdrawn struck through, entered-by-mistake behind a toggle), record one (a representative's name and relationship only when one signs, "signed earlier" for paper forms), print the form for the signatures, "Patient withdraws" for granted ones, "Record a new decision" for refusals, "Recorded by mistake" for your own; the overview's "Consents on file" | `src/features/consents/` |
| 3.2 Births and death tab: babies born to this patient (the mother; twins by birth order, the 409 for the same baby shown as it comes), the death certificate by the doctor signed in (Part I chain, Part II, manner), printouts, cancelling a mistake (a birth by its recorder, a death by any doctor); the chart's death banner with "Cancel upcoming visits" | `src/features/vitalRecords/`, `src/features/patients/DeathBanner.tsx`, `src/features/appointments/CancelVisitsDialog.tsx` |
| 3.2 Files tab: the patient's attachments newest first, opened in the app from a `blob:` URL (PDF in an iframe, images in an img; other types download only), withdrawn ones behind a toggle; upload (PDF, JPEG or PNG up to 10 MB, or a camera photo) from the tab or the chart's More menu, where the front desk gets only "Uploaded"; `frame-src 'self' blob:` in the CSP for the preview | `src/features/attachments/`, `src/proxy.ts` |
| 3.0 Lab catalogue at `/lab/tests`: each test's values with their limits and ranges by sex and age (tried in order, most specific first), billed at its own laboratory entry on the price list; tests are retired, never deleted; `parameters` sent only when edited, since it replaces the list | `src/features/lab/LabTestsPage.tsx`, `src/features/lab/api.ts` |
| 3.0 Ordering lab tests: from the consultation by its doctor and author (`lab:order`), or from the chart's Lab tests tab for an outside doctor's request (`referred_by`); billing an order as one invoice (a discount only with `billing:discount`); cancelling a test until it has results; never resent after a lost connection. Each order shows the results the reader may see, rejected samples and why, "an amended result is waiting for verification", the result history, and the printed report | `src/features/lab/OrderTestsDialog.tsx`, `BillOrderDialog.tsx`, `LabOrders.tsx`, `LabOrderCard.tsx`, `PatientLabTab.tsx`, `LabOrdersSection.tsx` |
| 3.0 The lab's work (`lab:process`, `lab:verify`): the worklist `/lab` (open tests by state and priority, urgent then oldest, never results; the lab's home screen), and the order page: take samples once billed, send back a sample with a reason, enter and amend results (every save is a new version based on the one shown; a 409 reloads and shows the newer version beside what was typed; amending needs a reason), verify someone else's results only | `src/features/lab/LabWorklistPage.tsx`, `LabOrderPage.tsx` |
| 3.0 Abnormal lab results `/lab/abnormal-results`: the ordering doctor's verified results with a value out of range, each flagged value with its reference; "Mark as seen" (`{version}`) only on the doctor's own list; other readers choose a doctor; a panel on My queue (the doctor's home screen) counts those still to review | `src/features/lab/AbnormalResultsPage.tsx`, `src/features/queue/MyQueuePage.tsx` |
| 3.15 Bed board `/wards`: every bed in use, ward by ward, who is in it and since when; a filter for free beds; polls every 30 seconds (`admissions:read`) | `src/features/inpatient/BedBoardPage.tsx`, `src/api/admissions.ts`, mock `src/mocks/handlers/wards.ts` |
| 3.15 Wards and beds `/admin/wards`: names, bed labels, what a day costs (a `bed` price-list entry, needs `services:read`); taken out of use only when empty, never deleted (`wards:manage`) | `src/features/inpatient/WardsPage.tsx` |
| 3.15 Admissions `/admissions` (`admissions:read`), admitting `/admissions/new` with the free beds as the picker, the stay `/admissions/[admissionId]` with its bed history, moving, discharging ("Died" chosen once the death is on record; the bed days become one invoice) and cancelling a mistake (`admissions:manage`); the chart's Hospital stays tab | `src/features/inpatient/`, mock `src/mocks/handlers/admissions.ts` |
| 3.15 The stay's account (tab, `billing:read`): bills, bed days so far, deposits and the bottom line; taking a deposit and paying the bills from it (`billing:collect`), giving back what is left after discharge (`billing:refund`), the printed bill. A lost answer shows what is on record before anything is sent again; a refund of a payment from the deposit goes back to the deposit | `src/features/inpatient/AccountTab.tsx`, `DepositDialog.tsx`, mock `src/mocks/handlers/deposits.ts` |
| 3.15 Ward notes and the fluid chart (tabs, `inpatient_care:read`): round notes as a doctor, nursing notes, corrections by their author; fluids in and out with each hospital day's balance, withdrawn by whoever recorded them. A lost answer reloads the list instead of sending again | `src/features/inpatient/NotesTab.tsx`, `FluidsTab.tsx`, mock `src/mocks/handlers/ward-care.ts` |
| 3.15 The medicine chart (tab): a doctor orders (safety warnings need a reason) and stops, nurses chart each dose given, held or refused; each order shows its frequency, the last dose given and the units supplied | `src/features/inpatient/MedicinesTab.tsx`, `MedicineDialogs.tsx`, mock `src/mocks/handlers/medication-chart.ts` |
| 3.15 Tests and imaging of a stay (tab): any doctor on the ward orders while the patient is in (`lab:order`, `imaging:order`) and becomes the ordering doctor | `src/features/inpatient/TestsTab.tsx`, `src/features/lab/LabOrdersSection.tsx`, `src/features/imaging/ImagingOrdersSection.tsx` |
| 3.15 The discharge summary (tab): written, amended and signed by any doctor, before or after the patient leaves; a save on an older version shows the newer one and keeps the text; only the last signed version prints, and an amendment waiting for a signature says so | `src/features/inpatient/SummaryTab.tsx`, mock `src/mocks/handlers/discharge-summary.ts` |
| 3.15 Ward supply `/pharmacy/ward` (`pharmacy:dispense` + `prescriptions:read`): running orders by stay, units sent from stock and billed on the stay in one step; a lost answer compares the units on record before sending again | `src/features/pharmacy/WardSupplyPage.tsx` |
| 3.2, 3.15 The stay a consent, birth or death belongs to (`admission_id`), the current one chosen for you | `StayField` in `src/components/inpatient.tsx` |
| 3.16 Imaging exam catalogue `/imaging/exams`: kind, radiation (always for X-ray, CT, mammography, fluoroscopy), sided exams, preparation read to the patient, the price-list entry (one exam per entry, needs `services:read`); deactivated, never deleted (`imaging:manage`) | `src/features/imaging/ImagingExamsPage.tsx`, mock `src/mocks/handlers/imaging.ts` |
| 3.16 Ordering imaging: from the consultation by its doctor and author (`imaging:order`), or from the chart's Imaging tab for an outside doctor's request; a sided exam is ticked by side (both sides are two exams); the preparation of the chosen exams is shown to read to the patient; billing as one invoice; cancelling an exam until it has a report; each order shows the report the reader may see (impression first, urgent findings marked), "an amended report is being prepared", the report history and the printed report | `src/features/imaging/OrderExamsDialog.tsx`, `ImagingOrders.tsx`, `ImagingOrderCard.tsx`, `PatientImagingTab.tsx`, `ImagingOrdersSection.tsx` |
| 3.16 Imaging's work (`imaging:perform`, `imaging:report`): the worklist `/imaging` (open exams by state, kind and priority, urgent then oldest, never reports; a radiologist starts at the exams to report and sign), and the order page: record exams done once billed, asking about pregnancy before radiation; write and amend reports (every save is a new version based on the one shown, a 409 shows the newer version, a reason once any version is signed, "Urgent: tell the doctor now"); sign as a doctor only, with a reminder to phone an outside doctor about an urgent finding | `src/features/imaging/ImagingWorklistPage.tsx`, `ImagingOrderPage.tsx` |
| 3.0 Urgent imaging findings `/imaging/urgent-findings`: signed reports with an urgent finding from the exams a doctor ordered, with the impression and who signed; "Mark as seen" (`{version}`) only on the doctor's own list; other readers choose a doctor; a panel on My queue, above the abnormal lab results, counts those still to review | `src/features/imaging/UrgentFindingsPage.tsx`, `src/features/queue/MyQueuePage.tsx` |
| 3.3 Follow-up list: due, booked, attended, missed, with a prefilled "Book" link; never the instructions | `src/features/referrals/FollowUpsPage.tsx`, `src/api/referrals.ts` |
| 3.3 Referral worklist: urgent first, "Referred to me", booking link; the reason only through "Read referral" with `consultations:read` | `src/features/referrals/ReferralsPage.tsx`, `ReferralDialog` in `shared.tsx` |
| 3.3 Booking and walk-ins carry `follow_up_of` / `referral_id`, ask "Is this the follow-up or referral visit?", and predict the wrong-doctor and wrong-department 400s | `src/features/appointments/VisitFor.tsx`, `BookAppointmentPage.tsx` |
| 3.6 Referring from the consultation (not to yourself), cancelling by the referring account, never resent after a lost connection; the patient's referrals | `src/features/referrals/ConsultationReferrals.tsx`, `PatientReferralsTab.tsx` |
| 3.6 Certificates (date fields by kind, 7-day and 90-day limits checked first, diagnosis off by default) and referral letters; the PDF opened from the dialog once issued; never resent | `src/features/documents/IssueDialogs.tsx`, `src/api/medicalDocuments.ts` |
| 3.6 Certificates and letters on the consultation and the patient chart, cancelled ones struck through; cancel by the issuing account | `src/features/documents/ConsultationDocuments.tsx`, `PatientDocumentsTab.tsx`, `shared.tsx` |
| 3.8 Prescription templates: "Use a template" says what it replaces and leaves out medicines no longer in use; "Save as template" saves only a valid form; My templates to change or delete | `src/features/clinical/TemplateTools.tsx`, `TemplatesPage.tsx`, `templates.ts` |
| 3.4 Waiting-room screen at `/display`: no sign-in, the display key kept in the screen's own storage (never the URL) and sent as `X-Display-Key` by its own fetch (the one header beyond the standard three); polls every 8 s, says when it isn't current, handles 401, 404 and `Retry-After` | `src/features/display/QueueDisplayPage.tsx` |
| 3.9 Cash shifts: the shift shown on the billing desk and inside cash payment and refund dialogs (opened from there), count and reason to close, manager list and close-out sheet | `src/features/cash-shifts/`, `src/api/cashShifts.ts` |
| 3.9 Credit notes: hidden from whoever issued, took a payment on or claimed the invoice; money back predicted before sending; cancelling | `src/features/billing/creditNotes.tsx`, `CreditNotesPage.tsx` |
| 3.9 Doctors' fee shares `/billing/payouts` (`payouts:read`): what each doctor has earned, what still waits for bills to be paid, paying it all out (`payouts:manage`, never yourself; cash through your shift; never resent), the statement to sign. Doctors come from the directory and the price list, so accounts without `staff:read` and deactivated doctors work. `/my-earnings` for the doctor | `src/features/payouts/`, mock `src/mocks/handlers/doctor-payouts.ts` |
| 3.9 Insurers and companies `/billing/payers` (`payers:read`, changed with `payers:manage`), deactivated rather than deleted; a patient's policies on the chart's Billing tab, next to the balance (`claims:manage` to add and change) | `src/api/payers.ts`, `src/features/payers/`, mock `src/mocks/handlers/payers.ts` |
| 3.9 Billing an insurer or company: "Bill the insurer" on the invoice while a policy covered its day and the patient still owes; claims `/billing/claims` (with a view of those where one person set the policy and claimed); a payer's payment ticked off against its open claims; handing back, writing off, refunds to the payer and every reversal. Nobody settles their own claim, and lost money writes are never resent | `src/features/payers/`, `src/api/payers.ts`, mock `src/mocks/handlers/claims.ts` |
| 3.9, 3.11 Dues from insurers `/billing/payer-dues` (`claims:settle` or `reports:financial`, CSV) and the statement of claims to send a payer, on its page (`claims:settle`) | `src/features/payers/PayerDuesPage.tsx`, `payerPayments.tsx`, mock `reports-dashboard.ts`, `printouts.ts` |
| 3.10 Counter sales: over-the-counter medicines only, safety warnings with a reason to sell anyway, payment from the result | `src/features/pharmacy/CounterSalePage.tsx` |
| 3.10 Medicine returns: per batch line, write-off for opened ones only with `pharmacy:manage`, money back predicted from the invoice when visible, never resent | `src/features/pharmacy/HandoverPage.tsx`, `ReturnDialog.tsx` |
| 3.10 Expiry date corrections, with the earlier dates on the batch | `ExpiryDialog` in `src/features/pharmacy/BatchDetailPage.tsx` |
| 3.10 Suppliers: unique names, deactivated rather than deleted | `src/features/purchasing/SuppliersPage.tsx` |
| 3.10 Purchase orders: the author writes, changes, submits or cancels a draft; someone else approves or sends it back; low stock beside the form | `src/features/purchasing/OrderEditorPage.tsx`, `OrderDetailPage.tsx` |
| 3.10 Deliveries: prefilled from what is outstanding, two batches per line, cost differences highlighted, never by the approver, resent once only on the 409 | `src/features/purchasing/ReceiveDialog.tsx` |
| 3.10 The purchase order PDF, marked "NOT AN ORDER" until approved | `PdfButton` in `src/features/purchasing/OrderDetailPage.tsx` |
| 3.10 Supplier account: balance, overdue, each invoice's open amount and days overdue, payments struck through once reversed, returns | `src/features/purchasing/SupplierPage.tsx` |
| 3.10 Supplier invoices: deliveries not yet invoiced as checkboxes, their value beside the amount with a difference highlighted, cancel with a reason | `InvoiceDialog` in `src/features/purchasing/supplierMoney.tsx` |
| 3.10 Paying suppliers: prefilled balance, invoices you recorded need another payer, cash through your shift, reversal; never resent | `PayDialog`, `ReversalConsequence` in `src/features/purchasing/supplierMoney.tsx` |
| 3.10 Returns to suppliers, by arrival; a credit above the cost or for an unknown cost needs `purchasing:bill` | `SupplierReturnDialog` in `src/features/purchasing/supplierMoney.tsx` |
| 3.10 Payables report with CSV | `src/features/purchasing/PayablesPage.tsx` |
| 3.11 Dues by age of debt, with CSV | `src/features/billing/DuesPage.tsx` |
| 3.14 Every printout in the guide's table is the API's PDF, fetched with the token and opened in a new tab (downloaded if the tab is blocked); receipts also keep an 80 mm slip for thermal printers | `openPdf` in `src/api/client.ts`, `src/components/print/PdfButton.tsx` |
| 4.2–4.3 Token storage, single-flight refresh across tabs (Web Locks), re-read under lock, store new token first, 401 on refresh signs out | `src/api/session.ts`, `src/api/client.ts` |
| 4.6 401 refresh-once, 403 refetches `/users/me` on `Missing permission` | `src/api/client.ts`, `src/auth/AuthProvider.tsx` |
| 4.8 Token read from `location.hash`, then removed from the address bar | `src/features/auth/SetPasswordPage.tsx` |
| 4.9 429 with `Retry-After` countdown | `useCooldown` in `src/lib/hooks.ts`, used by the auth pages and My account |
| 5 Permission-built menus, routes and controls; never role names | `src/components/shell/nav.ts`, `Guard.tsx`, `useAuth().can` |
| 6.3–6.4 `detail` shown verbatim with the `X-Request-ID`; 422 `loc` mapped to fields | `ErrorNotice`, `FormError`, `src/lib/forms.ts` |
| 6.6 The one safe 409 retried automatically (twice, jittered) | `src/api/client.ts` |
| 6.8 Money as strings, integer-cent previews | `src/lib/money.ts` |
| 6.9 Hospital time zone and hospital "today" everywhere | `src/lib/time.ts`, `useHospitalToday` |
| 6.11 CSV download with the Authorization header | `downloadFile` in `src/api/client.ts` |
| 9.1 Polling pauses in hidden tabs, backs off on 503 | TanStack Query defaults + `src/lib/polling.ts` |
| 9.1 Dashboard figures polled every minute; its report charts refresh only on Refresh | `src/features/dashboard/api.ts`, `src/api/reports.ts` |
| 9.3 Payments, refunds, invoices, dispensing and stock writes never blind-retried | each feature's mutation handlers |
| 9.3 After a lost answer, "reloaded" is only said once the reload succeeded | `src/lib/lostWrite.ts`, `src/components/ReloadCheck.tsx` |
| Security: per-request nonce CSP, no third-party scripts, `no-referrer` | `src/proxy.ts`, `next.config.ts` |

## Types

`src/api/types.ts` is written from the guide. `openapi.json` at the project root is the
backend's schema; after replacing it with a newer one, run `npm run api:types`
(`openapi-typescript` is a dev dependency) to regenerate `src/api/schema.d.ts`, and
reconcile any differences with `types.ts`. Keep that `openapi.json` in the repository
in case `/docs` is disabled in production. The report and invoice-line types already
follow it; other types haven't been reconciled yet.

## Project layout

```
src/
  app/            routes (thin server files that set the page title)
  features/       one folder per module: pages, panels, api.ts (query hooks)
  components/ui   the component library
  components/shell  app shell, navigation, Guard
  api/            HTTP client, session, types, shared lookups
  auth/           AuthProvider (current user, staff record, permissions)
  lib/            time, money, forms, labels, hooks
  mocks/          MSW mock API for `npm run dev:mock`
```
