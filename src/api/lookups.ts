"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import { fetchAllPages } from "./paging";
import type { Department, Doctor, Permission, Role, Specialization, Staff, User } from "./types";
import { useAuth } from "@/auth/AuthProvider";

/**
 * Reference data shared by many screens. Not paged (guide 6.7). Pickers show active
 * rows only; admin screens pass includeInactive.
 */
export function useDepartments(includeInactive = false) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["departments", { includeInactive }],
    queryFn: ({ signal }) =>
      api.get<Department[]>("/departments", { include_inactive: includeInactive || undefined }, signal),
    enabled: can("departments:read"),
    staleTime: 5 * 60_000,
  });
}

export function useSpecializations(includeInactive = false) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["specializations", { includeInactive }],
    queryFn: ({ signal }) =>
      api.get<Specialization[]>("/specializations", { include_inactive: includeInactive || undefined }, signal),
    enabled: can("departments:read"),
    staleTime: 5 * 60_000,
  });
}

export function useDoctors(filters: { specialization_id?: string; department_id?: string; search?: string } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["doctors", filters],
    queryFn: ({ signal }) => api.get<Doctor[]>("/doctors", filters, signal),
    enabled: can("staff:read"),
    staleTime: 60_000,
  });
}

export function useRoles() {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["roles"],
    queryFn: ({ signal }) => api.get<Role[]>("/roles", undefined, signal),
    enabled: can("roles:read"),
    staleTime: 60_000,
  });
}

export function usePermissionList() {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["permissions"],
    queryFn: ({ signal }) => api.get<Permission[]>("/permissions", undefined, signal),
    enabled: can("roles:read"),
    staleTime: 30 * 60_000,
  });
}

/**
 * Every account, sorted by name (pickers, the accounts list, linking a staff record).
 * GET /users has no search and is paged (guide 11.4), so this walks every page: pass
 * `enabled` so it runs only when the list is actually shown. Lives under ["users"], so
 * invalidating that prefix after an account change refreshes it.
 */
export const allUsersKey = ["users", "all"] as const;

export function useAllUsers(enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: allUsersKey,
    queryFn: async ({ signal }) => {
      const users = await fetchAllPages<User>("/users", {}, signal);
      return users.sort((a, b) =>
        (a.full_name || a.email).localeCompare(b.full_name || b.email, undefined, { sensitivity: "base" }),
      );
    },
    enabled: enabled && can("users:read"),
    staleTime: 30_000,
  });
}

/**
 * Every staff record (active only unless asked): pickers (who explained a consent) and
 * the admin's "already linked" checks. Under ["staff"], so the admin's staff
 * invalidations refresh it.
 */
export function useAllStaff(includeInactive = false, enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["staff", "all", { includeInactive }],
    queryFn: ({ signal }) =>
      fetchAllPages<Staff>("/staff", { include_inactive: includeInactive || undefined }, signal),
    enabled: enabled && can("staff:read"),
    staleTime: 60_000,
  });
}
