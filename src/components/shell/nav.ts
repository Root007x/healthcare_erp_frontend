import {
  BarChart3,
  BookOpenCheck,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  FileSearch,
  HandCoins,
  IdCard,
  LayoutDashboard,
  ListChecks,
  ListOrdered,
  Pill,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Tags,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * The sidebar is built from permissions only (guide 5.2), never from role names.
 * `all`: every permission required. `any`: at least one. `doctor`: needs a linked,
 * active doctor record (guide 2, "Doctors are staff records linked to accounts").
 */
export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  all?: string[];
  any?: string[];
  doctor?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: "Today",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, all: ["reports:operational"] },
      { href: "/my-queue", label: "My queue", icon: ListChecks, doctor: true },
      { href: "/queue", label: "Queue board", icon: ListOrdered, all: ["appointments:read"] },
      { href: "/appointments", label: "Appointments", icon: CalendarDays, all: ["appointments:read"] },
      { href: "/my-schedule", label: "My schedule", icon: CalendarClock, doctor: true },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/patients", label: "Patients", icon: Users, all: ["patients:read"] },
      { href: "/doctors", label: "Doctors", icon: Stethoscope, all: ["staff:read"] },
    ],
  },
  {
    label: "Billing",
    items: [
      { href: "/billing", label: "Billing desk", icon: HandCoins, all: ["billing:read"] },
      { href: "/billing/invoices", label: "Invoices", icon: Receipt, all: ["billing:read"] },
      { href: "/services", label: "Price list", icon: Tags, all: ["services:read"] },
    ],
  },
  {
    label: "Pharmacy",
    items: [
      { href: "/pharmacy/dispense", label: "Dispensing", icon: BookOpenCheck, all: ["pharmacy:dispense"] },
      { href: "/pharmacy", label: "Stock", icon: Pill, all: ["pharmacy:read"] },
      { href: "/pharmacy/medicines", label: "Medicines", icon: ClipboardList, all: ["medicines:read"] },
    ],
  },
  {
    label: "Reports",
    items: [
      {
        href: "/reports",
        label: "Reports",
        icon: BarChart3,
        any: ["reports:financial", "reports:operational", "pharmacy:manage"],
      },
      { href: "/audit", label: "Audit log", icon: FileSearch, all: ["audit:read"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/admin/users", label: "Accounts", icon: UserCog, all: ["users:read"] },
      { href: "/admin/roles", label: "Roles", icon: ShieldCheck, all: ["roles:read"] },
      { href: "/admin/staff", label: "Staff register", icon: IdCard, all: ["staff:read"] },
      { href: "/admin/departments", label: "Departments", icon: Building2, all: ["departments:read"] },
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
  if (isDoctor) return "/my-queue";
  const first = visibleNav(canAll, canAny, isDoctor)[0]?.items[0];
  return first?.href ?? "/account";
}
