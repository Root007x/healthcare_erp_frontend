/**
 * Mock API for demos and screenshots: `npm run dev:mock` (NEXT_PUBLIC_MOCK_API=true).
 * Only src/components/Providers.tsx imports this module, dynamically, in mock mode.
 *
 * DEMO ACCOUNTS (all with the password `demo-password`)
 *
 *   admin@demo.test        super_admin   every permission, no staff record
 *   manager@demo.test      admin         Imran Kabir, hospital manager (no clinical access)
 *   frontdesk@demo.test    receptionist  Mitu Das: patients, bookings, queue board, billing desk
 *   doctor@demo.test       doctor        Dr Farhana Rahman (Medicine): the fullest queue today
 *   nurse@demo.test        nurse         Shirin Sultana (linked nurse record: nursing notes)
 *   pharmacist@demo.test   pharmacist    Habibur Rahman: stock, batches, dispensing
 *   accountant@demo.test   accountant    Selina Parvin: prices, refunds, voids, credit notes, revenue report
 *   auditor@demo.test      auditor       Nasrin Akhter: audit log only
 *   lab@demo.test          lab_technician Anwar Hossain: lab worklist, samples, results
 *   pathologist@demo.test  pathologist   Dr Kaniz Fatema: verifies results, keeps the lab catalogue
 *   radiographer@demo.test radiographer  Rafiq Uddin: imaging worklist, exams done, draft reports
 *   radiologist@demo.test  radiologist   Dr Shirin Akter (a doctor): writes and signs reports, keeps the exam catalogue
 *
 *   Other doctors sign in as firstname.lastname@demo.test (kamrul.hasan@, nusrat.jahan@,
 *   tanvir.ahmed@, shahida.akter@, mahbubur.rahman@, sabrina.chowdhury@).
 *   nadia.islam@demo.test is a pending invitation (can't sign in yet); rubel.mia@demo.test
 *   is deactivated (403 "Account disabled").
 *
 * DEMO TOKENS AND CODES
 *   - Forgot password / invitations print a working link to the browser console. The
 *     reset endpoint also accepts the token "demo" (does nothing, returns 204).
 *   - Public sign-up's email verification code is always 123456.
 *   - Two-factor login is on for auditor@demo.test. Its key is JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP
 *     (add it to any authenticator app), `__mockApi.totp("auditor@demo.test")` prints the
 *     current code for any account that has a key, and the recovery codes are
 *     abcde-aaaaa, abcde-bbbbb, fghij-aaaaa ... uvwxy-bbbbb (each works once).
 *   - `__mockApi.requireTwoFactor(true)` plays the hospital requiring it: staff without
 *     it get 403 "Set up two-factor login first ..." until they set it up.
 *
 * DATA
 *   Seeded relative to today in Asia/Dhaka (see seed.ts): today always has a queue with
 *   every appointment status, 30 days of history, two weeks of bookings and stock alerts.
 *   Front desk has today's cash shift open (past ones are closed, one counted short);
 *   the accountant has none, so a cash refund asks to open one first. Credit notes by the
 *   accountant include a cancelled one, so they can't add one to those invoices themselves.
 *   The pharmacy made three counter sales (one paid, one partly returned, one unpaid).
 *   Paracetamol tablets with the syrup on one sale raise a same-drug warning.
 *   Purchasing: the pharmacist wrote five orders (one fully arrived, one partly arrived at a
 *   dearer cost, one waiting for approval, one sent back, one draft); the manager approved
 *   them, so the admin can approve the waiting one and the manager can't receive deliveries.
 *   "Old Distributors" is an inactive supplier.
 *   Supplier accounts: the accountant recorded the bills and the admin paid them, so the
 *   accountant can't pay Demo Labs (part paid, overdue, one bounced transfer reversed, one
 *   damaged return). Sample Pharma billed 100.00 more than its delivery cost; Example
 *   Healthcare has an older bill 50 days overdue.
 *   Follow-ups: some of those dated around today are booked or attended as follow-ups, the
 *   rest due or missed. Referrals: Dr Farhana Rahman (doctor@) made an urgent one to
 *   Cardiology and one to Dr Arif Hossain (booked); another doctor's was cancelled.
 *   She also issued a sick-leave certificate (diagnosis printed), an attendance one, and a
 *   referral letter that she cancelled and reissued.
 *   Her prescription templates include "Dyspepsia", which still names Ranitidine (no longer
 *   in use), so it needs a change.
 *   Vital signs: the nurse (nurse@) took a set at check-in for most visits of the last
 *   month, so she can withdraw those; one was withdrawn as taken on the wrong patient.
 *   Texts sent: reminders for visits and follow-ups of the last two weeks; one failed for
 *   good, tomorrow's first one waits to retry. P-000020 was registered again yesterday as
 *   P-000062 (with a latex allergy): the admin can merge it.
 *   Vaccinations: the "EPI Bangladesh (under 5)" schedule (a retired Td one for women);
 *   under-5s have their card doses, one missing MR dose 2 (overdue). Nafisa Rahman, ten
 *   weeks old, has her 10-week doses due and a withdrawn PCV dose.
 *   Consents: P-000001 has surgery and anaesthesia consents (and one recorded by
 *   mistake); another patient refused a transfusion, another withdrew an endoscopy
 *   consent; a child's admission was signed by the mother.
 *   Births and deaths: P-000005 had a baby three days ago (the first record cancelled
 *   for a wrong weight); P-000060 died yesterday (DEATH-000001) with visits still booked,
 *   so booking, walk-ins and check-in answer 400.
 *   Files: P-000001 has an outside CBC, a discharge summary and an ID copy (one report
 *   withdrawn). Uploaded files live in memory until a reload; seeded ones are generated.
 *   Laboratory: seven tests in the catalogue with ranges by sex and age (Widal no longer
 *   done). Dr Rahman's orders: today an urgent dengue screen waiting for samples, a urine
 *   sample in, a lipid profile entered by the technician for the pathologist to verify, a
 *   CBC not billed yet; a CBC rejected as clotted; an anaemic CBC (abnormal, not yet
 *   acknowledged) and a high HbA1c she acknowledged; a creatinine amended and waiting
 *   for verification. The front desk ordered an outside doctor's tests (one cancelled).
 *   Imaging: six exams (skull X-ray no longer done). Dr Rahman's orders: a signed chest
 *   X-ray with an urgent finding she hasn't acknowledged, a signed abdominal ultrasound, a
 *   signed knee X-ray with an amendment waiting for signature; today an urgent chest X-ray
 *   for a young woman (the pregnancy question), a knee X-ray done and waiting for its
 *   report, a CT head drafted by the radiographer for the radiologist to sign, and an
 *   ultrasound not billed yet. The front desk ordered an outside doctor's knee X-ray.
 *   Insurers and companies: Green Life Insurance and Demo Textiles cover the patients with
 *   the three newest unpaid bills, not claimed yet (Old Mutual Example is retired). The
 *   manager keeps the register, the front desk records policies and claims. Claims: two
 *   open (one made by whoever set the policy), one half paid after a bounced cheque, one
 *   paid and partly written off, one settled, one handed back, and one the accountant made
 *   and so can't settle.
 *   Doctors' fees: most consultation fees carry a share (70% or 60%; some doctors none).
 *   The accountant has paid Dr Rahman twice and a colleague once; what came in since is
 *   ready to pay out.
 *   Waiting-room screen: open /display and enter the display key `demo-display-key`.
 *   Changes persist in this tab (sessionStorage) until the hospital day changes. From the
 *   browser console: `__mockApi.reset()` starts over, `__mockApi.db` shows the data.
 */
import { setupWorker } from "msw/browser";
import { db, initDb, resetMockData } from "./db";
import { handlers } from "./handlers";
import { currentCode } from "./lib/totp";
import { flush, persistSoon } from "./persist";
import { auth } from "./store";

declare global {
  interface Window {
    __mockApi?: {
      db: typeof db;
      reset: () => void;
      totp: (email: string) => Promise<string>;
      requireTwoFactor: (on: boolean) => void;
    };
  }
}

let started: Promise<void> | null = null;

export async function startMockWorker(): Promise<void> {
  if (started) return started;
  started = (async () => {
    initDb();
    const worker = setupWorker(...handlers);
    await worker.start({
      onUnhandledRequest: "bypass",
      quiet: true,
      serviceWorker: { url: "/mockServiceWorker.js" },
    });
    window.__mockApi = {
      db,
      reset: () => {
        resetMockData();
        window.location.reload();
      },
      totp: async (email) => {
        const secret = db.users.find((u) => u.email === email.trim().toLowerCase())?.totp_secret;
        if (!secret) throw new Error(`No two-factor key for ${email}: set it up in My account first.`);
        return currentCode(secret);
      },
      requireTwoFactor: (on) => {
        auth.twoFactorRequired = on;
        persistSoon();
        console.info(`[mock api] Two-factor login is ${on ? "now required of staff" : "optional again"}.`);
      },
    };
    window.addEventListener("pagehide", flush);
    console.info("[mock api] Running. Sign in as doctor@demo.test (or see src/mocks/browser.ts), password demo-password.");
    // Pharmacists can't search patients (guide 3.10): these ids are ready to dispense.
    const ready = db.prescriptions
      .filter((rx) => rx.status === "active" && !db.dispensations.some((d) => d.prescription_id === rx.id))
      .slice(-3)
      .map((rx) => rx.id);
    console.info("[mock api] Prescriptions ready to dispense:", ready.join(", "));
  })();
  return started;
}
