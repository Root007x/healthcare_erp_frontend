"use client";

import { useMutation } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { CurrentUser } from "@/api/types";

/** PATCH /users/me: only the name; `null` clears it (guide 3.1, 6.10). */
export function useUpdateMyName() {
  return useMutation({
    mutationFn: (full_name: string | null) => api.patch<CurrentUser>("/users/me", { full_name }),
  });
}

/** 204 signs out every session, this one included (guide 3.1). */
export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) =>
      api.post<void>("/users/me/password", body),
  });
}

/** Every refresh and access token of this user stops working (guide 4.5). */
export function useLogoutEverywhere() {
  return useMutation({
    mutationFn: () => api.post<void>("/auth/logout-all"),
  });
}
