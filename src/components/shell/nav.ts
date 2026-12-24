import type { SvgIconComponent } from "@mui/icons-material";
import AccountBalanceWalletRounded from "@mui/icons-material/AccountBalanceWalletRounded";
import AdminPanelSettingsRounded from "@mui/icons-material/AdminPanelSettingsRounded";
import ApartmentRounded from "@mui/icons-material/ApartmentRounded";
import VaccinesRounded from "@mui/icons-material/VaccinesRounded";
import BedRounded from "@mui/icons-material/BedRounded";
import OutboxRounded from "@mui/icons-material/OutboxRounded";
import PersonalInjuryRounded from "@mui/icons-material/PersonalInjuryRounded";
import AssignmentTurnedInRounded from "@mui/icons-material/AssignmentTurnedInRounded";
import HourglassBottomRounded from "@mui/icons-material/HourglassBottomRounded";
import HandshakeRounded from "@mui/icons-material/HandshakeRounded";
import HotelRounded from "@mui/icons-material/HotelRounded";
import BadgeRounded from "@mui/icons-material/BadgeRounded";
import BarChartRounded from "@mui/icons-material/BarChartRounded";
import BookmarksRounded from "@mui/icons-material/BookmarksRounded";
import ScienceRounded from "@mui/icons-material/ScienceRounded";
import BiotechRounded from "@mui/icons-material/BiotechRounded";
import SensorOccupiedRounded from "@mui/icons-material/SensorOccupiedRounded";
import NotificationImportantRounded from "@mui/icons-material/NotificationImportantRounded";
import RadarRounded from "@mui/icons-material/RadarRounded";
import AssignmentLateRounded from "@mui/icons-material/AssignmentLateRounded";
import CalendarMonthRounded from "@mui/icons-material/CalendarMonthRounded";
import ChecklistRounded from "@mui/icons-material/ChecklistRounded";
import EventRepeatRounded from "@mui/icons-material/EventRepeatRounded";
import FormatListNumberedRounded from "@mui/icons-material/FormatListNumberedRounded";
import InventoryRounded from "@mui/icons-material/InventoryRounded";
import LocalPharmacyRounded from "@mui/icons-material/LocalPharmacyRounded";
import ShoppingBagRounded from "@mui/icons-material/ShoppingBagRounded";
import LocalShippingRounded from "@mui/icons-material/LocalShippingRounded";
import StorefrontRounded from "@mui/icons-material/StorefrontRounded";
import ManageAccountsRounded from "@mui/icons-material/ManageAccountsRounded";
import ManageSearchRounded from "@mui/icons-material/ManageSearchRounded";
import MedicalServicesRounded from "@mui/icons-material/MedicalServicesRounded";
import MedicationRounded from "@mui/icons-material/MedicationRounded";
import PendingActionsRounded from "@mui/icons-material/PendingActionsRounded";
import MoveToInboxRounded from "@mui/icons-material/MoveToInboxRounded";
import PaymentsRounded from "@mui/icons-material/PaymentsRounded";
import PeopleAltRounded from "@mui/icons-material/PeopleAltRounded";
import PointOfSaleRounded from "@mui/icons-material/PointOfSaleRounded";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";
import RequestQuoteRounded from "@mui/icons-material/RequestQuoteRounded";
import SavingsRounded from "@mui/icons-material/SavingsRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";
import SellRounded from "@mui/icons-material/SellRounded";
import SpaceDashboardRounded from "@mui/icons-material/SpaceDashboardRounded";

/**
 * The sidebar is built from permissions only (guide 5.2), never from role names.
 * `all`: every permission required. `any`: at least one. `doctor`: needs a linked,
 * active doctor record (guide 2, "Doctors are staff records linked to accounts").
 */
export interface NavItem {
  href: string;
  label: string;
  icon: SvgIconComponent;
  all?: string[];
  any?: string[];
  doctor?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const PURCHASING = ["purchasing:order", "purchasing:approve", "pharmacy:read"];

export const NAV: NavGroup[] = [
  {
    label: "Today",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: SpaceDashboardRounded, all: ["reports:operational"] },
      { href: "/my-queue", label: "My queue", icon: ChecklistRounded, doctor: true },
      { href: "/queue", label: "Queue board", icon: FormatListNumberedRounded, all: ["appointments:read"] },
      { href: "/appointments", label: "Appointments", icon: CalendarMonthRounded, all: ["appointments:read"] },
      { href: "/appointments/follow-ups", label: "Follow-ups", icon: EventRepeatRounded, all: ["appointments:read"] },
      { href: "/appointments/referrals", label: "Referrals", icon: MoveToInboxRounded, all: ["appointments:read"] },
      { href: "/my-schedule", label: "My schedule", icon: ScheduleRounded, doctor: true },
      { href: "/my-earnings", label: "My earnings", icon: SavingsRounded, doctor: true },
      { href: "/lab/abnormal-results", label: "Abnormal results", icon: AssignmentLateRounded, doctor: true, all: ["lab:read"] },
      { href: "/prescriptions/templates", label: "My templates", icon: BookmarksRounded, all: ["prescriptions:write"] },
      // Last in Today, so it is the lab's home (homeFor) without moving anyone else's.
      { href: "/lab", label: "Lab worklist", icon: BiotechRounded, all: ["lab:process"] },
      { href: "/imaging", label: "Imaging worklist", icon: SensorOccupiedRounded, any: ["imaging:perform", "imaging:report"] },
      { href: "/imaging/urgent-findings", label: "Urgent findings", icon: NotificationImportantRounded, doctor: true, all: ["imaging:read"] },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/patients", label: "Patients", icon: PeopleAltRounded, all: ["patients:read"] },
      { href: "/doctors", label: "Doctors", icon: MedicalServicesRounded, all: ["staff:read"] },
    ],
  },
  {
    label: "Diagnostics",
    items: [
      { href: "/lab/tests", label: "Lab tests", icon: ScienceRounded, any: ["lab:manage", "lab:process"] },
      { href: "/imaging/exams", label: "Imaging exams", icon: RadarRounded, any: ["imaging:manage", "imaging:perform", "imaging:report"] },
    ],
  },
  {
    label: "Billing",
    items: [
      { href: "/billing", label: "Billing desk", icon: PointOfSaleRounded, all: ["billing:read"] },
      { href: "/billing/invoices", label: "Invoices", icon: ReceiptLongRounded, all: ["billing:read"] },
      { href: "/billing/credit-notes", label: "Credit notes", icon: RequestQuoteRounded, all: ["billing:read"] },
      { href: "/billing/dues", label: "Dues", icon: PendingActionsRounded, any: ["billing:read", "reports:financial"] },
      { href: "/billing/payables", label: "Payables", icon: PaymentsRounded, any: ["purchasing:bill", "purchasing:pay", "reports:financial"] },
      { href: "/billing/payers", label: "Insurers and companies", icon: HandshakeRounded, all: ["payers:read"] },
      { href: "/billing/claims", label: "Claims", icon: AssignmentTurnedInRounded, all: ["payers:read"] },
      { href: "/billing/payer-dues", label: "Dues from insurers", icon: HourglassBottomRounded, any: ["claims:settle", "reports:financial"] },
      { href: "/billing/payouts", label: "Doctor payouts", icon: SavingsRounded, all: ["payouts:read"] },
      { href: "/billing/shifts", label: "Cash shifts", icon: AccountBalanceWalletRounded, all: ["cash_shifts:manage"] },
      { href: "/services", label: "Price list", icon: SellRounded, all: ["services:read"] },
    ],
  },
  {
    // After Billing, so an accountant still starts at the billing desk (homeFor).
    label: "Inpatient",
    items: [
      { href: "/admissions", label: "Admissions", icon: PersonalInjuryRounded, all: ["admissions:read"] },
      { href: "/wards", label: "Bed board", icon: HotelRounded, all: ["admissions:read"] },
    ],
  },
  {
    label: "Pharmacy",
    items: [
      { href: "/pharmacy/dispense", label: "Dispensing", icon: MedicationRounded, all: ["pharmacy:dispense"] },
      { href: "/pharmacy/ward", label: "Ward supply", icon: OutboxRounded, all: ["pharmacy:dispense", "prescriptions:read"] },
      { href: "/pharmacy/sale", label: "Counter sale", icon: ShoppingBagRounded, all: ["pharmacy:dispense"] },
      { href: "/pharmacy", label: "Stock", icon: InventoryRounded, all: ["pharmacy:read"] },
      { href: "/pharmacy/medicines", label: "Medicines", icon: LocalPharmacyRounded, all: ["medicines:read"] },
      { href: "/pharmacy/orders", label: "Purchase orders", icon: LocalShippingRounded, any: PURCHASING },
      { href: "/pharmacy/suppliers", label: "Suppliers", icon: StorefrontRounded, any: PURCHASING },
    ],
  },
  {
    label: "Reports",
    items: [
      {
        href: "/reports",
        label: "Reports",
        icon: BarChartRounded,
        any: ["reports:financial", "reports:operational", "pharmacy:manage"],
      },
      { href: "/audit", label: "Audit log", icon: ManageSearchRounded, all: ["audit:read"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/admin/users", label: "Accounts", icon: ManageAccountsRounded, all: ["users:read"] },
      { href: "/admin/roles", label: "Roles", icon: AdminPanelSettingsRounded, all: ["roles:read"] },
      { href: "/admin/staff", label: "Staff register", icon: BadgeRounded, all: ["staff:read"] },
      { href: "/admin/departments", label: "Departments", icon: ApartmentRounded, all: ["departments:read"] },
      { href: "/admin/wards", label: "Wards and beds", icon: BedRounded, all: ["wards:manage", "admissions:read"] },
      { href: "/admin/vaccines", label: "Vaccines", icon: VaccinesRounded, all: ["vaccines:manage"] },
    ],
  },
];

export function visibleNav(
  canAll: (...p: string[]) => boolean,
  canAny: (...p: string[]) => boolean,
  isDoctor: boolean,
): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) =>
        (!i.all || canAll(...i.all)) && (!i.any || canAny(...i.any)) && (!i.doctor || isDoctor),
    ),
  })).filter((g) => g.items.length > 0);
}

/** Where to land after sign-in: the first screen this person can use. */
export function homeFor(
  canAll: (...p: string[]) => boolean,
  canAny: (...p: string[]) => boolean,
  isDoctor: boolean,
): string {
  // A doctor who sees outpatients starts at their queue. One who doesn't (a radiologist)
  // starts at their department's work, like other staff, not at an empty queue.
  if (isDoctor && canAll("appointments:read")) return "/my-queue";
  const items = visibleNav(canAll, canAny, isDoctor).flatMap((g) => g.items);
  return (items.find((i) => !i.doctor) ?? items[0])?.href ?? "/account";
}
