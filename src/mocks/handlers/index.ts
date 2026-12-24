/**
 * Every mock endpoint, under `${config.apiBaseUrl}` ("/api/v1"). Order matters only where
 * a fixed segment and a parameter share a position: "/staff/me" is listed before
 * "/staff/:staffId", "/appointments/walk-ins" before "/appointments/:appointmentId".
 */
import { appointmentHandlers } from "./appointments-queue";
import { auditHandlers } from "./audit";
import { authHandlers } from "./auth";
import { billingHandlers } from "./billing";
import { cashShiftHandlers } from "./cash-shifts";
import { doctorPayoutHandlers } from "./doctor-payouts";
import { claimHandlers } from "./claims";
import { payerHandlers } from "./payers";
import { printoutHandlers } from "./printouts";
import { purchasingHandlers } from "./purchasing";
import { supplierAccountHandlers } from "./supplier-accounts";
import { referralHandlers } from "./referrals";
import { documentHandlers } from "./documents";
import { prescriptionTemplateHandlers } from "./prescription-templates";
import { queueDisplayHandlers } from "./queue-display";
import { patientChartHandlers } from "./patient-chart";
import { immunizationHandlers } from "./immunizations";
import { consentHandlers } from "./consents";
import { vitalRecordHandlers } from "./vital-records";
import { attachmentHandlers } from "./attachments";
import { labHandlers } from "./lab";
import { imagingHandlers } from "./imaging";
import { admissionHandlers } from "./admissions";
import { depositHandlers } from "./deposits";
import { dischargeSummaryHandlers } from "./discharge-summary";
import { medicationChartHandlers } from "./medication-chart";
import { wardCareHandlers } from "./ward-care";
import { wardHandlers } from "./wards";
import { clinicalHandlers } from "./clinical";
import { patientHandlers } from "./patients";
import { pharmacyHandlers } from "./pharmacy";
import { prescriptionHandlers } from "./prescriptions";
import { reportHandlers } from "./reports-dashboard";
import { scheduleHandlers } from "./schedules";
import { structureStaffHandlers } from "./structure-staff";
import { twoFactorHandlers } from "./two-factor";
import { userRoleHandlers } from "./users-roles";

export const handlers = [
  ...authHandlers,
  ...twoFactorHandlers,
  ...userRoleHandlers,
  ...structureStaffHandlers,
  ...scheduleHandlers,
  ...patientHandlers,
  ...appointmentHandlers,
  ...clinicalHandlers,
  ...prescriptionHandlers,
  ...billingHandlers,
  ...cashShiftHandlers,
  ...doctorPayoutHandlers,
  ...payerHandlers,
  ...claimHandlers,
  ...printoutHandlers,
  ...purchasingHandlers,
  ...supplierAccountHandlers,
  ...referralHandlers,
  ...documentHandlers,
  ...prescriptionTemplateHandlers,
  ...queueDisplayHandlers,
  ...patientChartHandlers,
  ...immunizationHandlers,
  ...consentHandlers,
  ...vitalRecordHandlers,
  ...attachmentHandlers,
  ...labHandlers,
  ...imagingHandlers,
  ...wardHandlers,
  ...admissionHandlers,
  ...depositHandlers,
  ...wardCareHandlers,
  ...medicationChartHandlers,
  ...dischargeSummaryHandlers,
  ...pharmacyHandlers,
  ...reportHandlers,
  ...auditHandlers,
];
