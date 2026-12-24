"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  api,
  isApiError,
  isTwoFactorRequired,
  onMissingPermission,
  login as apiLogin,
  loginWithCode,
  logout as apiLogout,
  onSignedOut,
  onTwoFactorRequired,
} from "@/api/client";
import { loadSession, subscribeSession } from "@/api/session";
import type { CurrentUser, Staff, TwoFactorChallenge } from "@/api/types";

import { ME_KEY, STAFF_ME_KEY } from "./keys";
export { ME_KEY, STAFF_ME_KEY };

interface AuthContextValue {
  user: CurrentUser | null;
  /** The linked staff record, or null when none is linked (a normal 404). */
  staff: Staff | null;
  loading: boolean;
  permissions: ReadonlySet<string>;
  can: (permission: string) => boolean;
  canAll: (...permissions: string[]) => boolean;
  canAny: (...permissions: string[]) => boolean;
  /** Active doctor record linked to this account: the id for "my queue". */
  doctorId: string | null;
  isActiveNurse: boolean;
  /** Resolves to the challenge when the account needs a code as well. */
  signIn: (email: string, password: string) => Promise<TwoFactorChallenge | null>;
  finishSignIn: (challenge: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REFETCH_AFTER_FOCUS_MS = 5 * 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const hasSession = typeof window !== "undefined" && loadSession() !== null;

  const meQuery = useQuery({
    queryKey: ME_KEY,
    queryFn: ({ signal }) => api.get<CurrentUser>("/users/me", undefined, signal),
    enabled: hasSession,
    staleTime: REFETCH_AFTER_FOCUS_MS,
    refetchOnWindowFocus: true,
  });

  const staffQuery = useQuery({
    queryKey: STAFF_ME_KEY,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<Staff>("/staff/me", undefined, signal);
      } catch (e) {
        if (isApiError(e) && e.status === 404) return null;
        // Until two-factor login is set up, only the account screens work.
        if (isTwoFactorRequired(e)) return null;
        throw e;
      }
    },
    enabled: hasSession && !!meQuery.data,
    staleTime: REFETCH_AFTER_FOCUS_MS,
  });

  // Signed out in another tab, or the refresh token died: go to login, keep the place.
  // A deliberate sign-out here keeps no place: on a shared desk the next person must not
  // land on the previous person's screen.
  const signingOutRef = useRef(false);
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);
  useEffect(() => {
    const toLogin = () => {
      qc.clear();
      const here = pathRef.current;
      const keepPlace = !signingOutRef.current && here && here !== "/login";
      router.replace(keepPlace ? `/login?next=${encodeURIComponent(here)}` : "/login");
    };
    const offSignedOut = onSignedOut(toLogin);
    const offSession = subscribeSession((s) => {
      if (!s) toLogin();
    });
    // Guide 3.1: the hospital requires two-factor login and this account has none yet.
    const offTwoFactor = onTwoFactorRequired(() => {
      if (pathRef.current !== "/account") router.replace("/account?setup=two-factor");
    });
    // Guide 4.6: roles may have changed, so the menus and buttons follow.
    const offMissing = onMissingPermission(() => void qc.invalidateQueries({ queryKey: ME_KEY }));
    return () => {
      offMissing();
      offSignedOut();
      offSession();
      offTwoFactor();
    };
  }, [qc, router]);

  const user = meQuery.data ?? null;
  const staff = staffQuery.data ?? null;

  const permissions = useMemo(() => new Set(user?.permissions ?? []), [user]);
  const can = useCallback((p: string) => permissions.has(p), [permissions]);
  const canAll = useCallback((...ps: string[]) => ps.every((p) => permissions.has(p)), [permissions]);
  const canAny = useCallback((...ps: string[]) => ps.some((p) => permissions.has(p)), [permissions]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      signingOutRef.current = false;
      const challenge = await apiLogin(email, password);
      if (challenge) return challenge;
      qc.removeQueries();
      await qc.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.get<CurrentUser>("/users/me") });
      return null;
    },
    [qc],
  );

  const finishSignIn = useCallback(
    async (challenge: string, code: string) => {
      signingOutRef.current = false;
      await loginWithCode(challenge, code);
      qc.removeQueries();
      await qc.fetchQuery({ queryKey: ME_KEY, queryFn: () => api.get<CurrentUser>("/users/me") });
    },
    [qc],
  );

  const signOut = useCallback(async () => {
    signingOutRef.current = true;
    try {
      await apiLogout();
    } finally {
      qc.clear();
      router.replace("/login");
    }
  }, [qc, router]);

  const refreshMe = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["auth"] });
  }, [qc]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      staff,
      loading: hasSession && (meQuery.isPending || (!!user && staffQuery.isPending)),
      permissions,
      can,
      canAll,
      canAny,
      doctorId: staff && staff.staff_type === "doctor" && staff.is_active ? staff.id : null,
      isActiveNurse: !!staff && staff.staff_type === "nurse" && staff.is_active,
      signIn,
      finishSignIn,
      signOut,
      refreshMe,
    }),
    [
      user,
      staff,
      hasSession,
      meQuery.isPending,
      staffQuery.isPending,
      permissions,
      can,
      canAll,
      canAny,
      signIn,
      finishSignIn,
      signOut,
      refreshMe,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Renders children only when the user holds the permission(s). */
export function Can({
  perm,
  any,
  children,
  fallback = null,
}: {
  perm?: string | string[];
  any?: string[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { canAll, canAny } = useAuth();
  const ok =
    (perm === undefined || canAll(...(Array.isArray(perm) ? perm : [perm]))) &&
    (any === undefined || canAny(...any));
  return <>{ok ? children : fallback}</>;
}
