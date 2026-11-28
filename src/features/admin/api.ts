"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import type { Department, Page, Role, Specialization, Staff, StaffType, User } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

/* ------------------------------------------------------------------ keys */

export const adminKeys = {
  users: ["users"] as const,
  usersAll: ["users", "all"] as const,
  user: (id: string) => ["users", "detail", id] as const,
  staff: ["staff"] as const,
  staffList: (f: StaffFilters) => ["staff", "list", f] as const,
  staffAll: (includeInactive: boolean) => ["staff", "all", { includeInactive }] as const,
  staffDetail: (id: string) => ["staff", "detail", id] as const,
  departments: ["departments"] as const,
  departmentsAdmin: (f: { search: string; includeInactive: boolean }) => ["departments", "admin", f] as const,
  specializations: ["specializations"] as const,
  roles: ["roles"] as const,
};

/** After a staff change: the register, the doctor directory and schedules read from it. */
export function invalidateStaff(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: adminKeys.staff });
  void qc.invalidateQueries({ queryKey: ["doctors"] });
}

/* ----------------------------------------------------------------- users */

export function useUser(id: string | undefined) {
  return useQuery({
    queryKey: adminKeys.user(id ?? ""),
    queryFn: ({ signal }) => api.get<User>(`/users/${id}`, undefined, signal),
    enabled: !!id,
  });
}

export type UserStatus = "active" | "pending" | "inactive";

export function userStatus(u: Pick<User, "is_active" | "email_verified">): UserStatus {
  if (!u.is_active) return "inactive";
  if (!u.email_verified) return "pending";
  return "active";
}

export const userStatusLabel: Record<UserStatus, string> = {
  active: "Active",
  pending: "Invitation pending",
  inactive: "Deactivated",
};

/* ----------------------------------------------------------------- staff */

export interface StaffFilters {
  search: string;
  staff_type: StaffType | "";
  department_id: string;
  include_inactive: boolean;
  offset: number;
  limit: number;
}

export function useStaffList(f: StaffFilters) {
  return useQuery({
    queryKey: adminKeys.staffList(f),
    queryFn: ({ signal }) =>
      api.get<Page<Staff>>(
        "/staff",
        {
          search: f.search || undefined,
          staff_type: f.staff_type || undefined,
          department_id: f.department_id || undefined,
          include_inactive: f.include_inactive || undefined,
          offset: f.offset,
          limit: f.limit,
        },
        signal,
      ),
    placeholderData: (prev) => prev,
  });
}

/** Every staff record (active only unless asked): pickers and "already linked" checks. */
export function useAllStaff(includeInactive = false, enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: adminKeys.staffAll(includeInactive),
    queryFn: ({ signal }) =>
      fetchAllPages<Staff>("/staff", { include_inactive: includeInactive || undefined }, signal),
    enabled: enabled && can("staff:read"),
    staleTime: 60_000,
  });
}

export function useStaffMember(id: string | undefined, enabled = true) {
  return useQuery({
    queryKey: adminKeys.staffDetail(id ?? ""),
    queryFn: ({ signal }) => api.get<Staff>(`/staff/${id}`, undefined, signal),
    enabled: !!id && enabled,
  });
}

/* ---------------------------------------------- departments, specializations */

export function useAdminDepartments(search: string, includeInactive: boolean) {
  const { can } = useAuth();
  return useQuery({
    queryKey: adminKeys.departmentsAdmin({ search, includeInactive }),
    queryFn: ({ signal }) =>
      api.get<Department[]>(
        "/departments",
        { search: search || undefined, include_inactive: includeInactive || undefined },
        signal,
      ),
    enabled: can("departments:read"),
    placeholderData: (prev) => prev,
  });
}

export function useAdminSpecializations(includeInactive: boolean) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["specializations", { includeInactive }],
    queryFn: ({ signal }) =>
      api.get<Specialization[]>("/specializations", { include_inactive: includeInactive || undefined }, signal),
    enabled: can("departments:read"),
  });
}

/* ------------------------------------------------------------ escalation */

/** Union of the permissions granted by the given roles (from GET /roles). */
export function permissionsOfRoles(roleIds: readonly string[], roles: readonly Role[]): Set<string> {
  const out = new Set<string>();
  for (const id of roleIds) {
    const role = roles.find((r) => r.id === id);
    role?.permissions.forEach((p) => out.add(p));
  }
  return out;
}

export function missingPermissions(needed: Iterable<string>, mine: ReadonlySet<string>): string[] {
  return [...new Set(needed)].filter((p) => !mine.has(p)).sort();
}

/** Mirrors the server's own sentence for the escalation rule (guide 5.3). */
export function escalationReason(missing: readonly string[]): string | null {
  if (missing.length === 0) return null;
  return `You can only grant or manage permissions you have yourself. Missing: ${missing.join(", ")}`;
}

/** Roles sorted for display: system roles first, then by name. */
export function sortRoles(roles: readonly Role[]): Role[] {
  return [...roles].sort((a, b) => Number(b.is_system) - Number(a.is_system) || a.name.localeCompare(b.name));
}
