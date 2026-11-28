"use client";

import type { ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { ButtonLink, EmptyState } from "@/components/ui";

/**
 * Page-level permission check. The server is still the authority (guide 5.2): every
 * page must also handle 403s from its calls.
 *
 * `orDoctor`: also allowed when the signed-in account is this doctor (guide 5.3, "Being
 * the doctor"), e.g. a doctor reading their own schedule without schedules:read.
 */
export function Guard({
  all,
  any,
  doctor,
  orDoctor,
  children,
}: {
  all?: string[];
  any?: string[];
  doctor?: boolean;
  orDoctor?: string | null;
  children: ReactNode;
}) {
  const { canAll, canAny, doctorId } = useAuth();
  const permitted = (!all || canAll(...all)) && (!any || canAny(...any)) && (!doctor || !!doctorId);
  const isThatDoctor = !!orDoctor && doctorId === orDoctor;
  if (permitted || isThatDoctor) return <>{children}</>;
  const needs = [...(all ?? []), ...(any ?? [])].join(" or ");
  return (
    <EmptyState
      titleAs="h1"
      title={doctor ? "This page is for doctors" : "You don't have access to this page"}
      action={<ButtonLink href="/">Go to your start page</ButtonLink>}
    >
      {doctor
        ? "It needs an active doctor record linked to your account. An administrator links it in the staff register."
        : orDoctor
          ? `It needs the permission ${needs}, unless it's your own. Ask an administrator if you need it.`
          : `It needs the permission ${needs}. Ask an administrator if you need it.`}
    </EmptyState>
  );
}
