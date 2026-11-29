"use client";

import { AlertTriangle } from "lucide-react";
import type { HistoryEntry, Severity } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorNotice } from "@/components/ui";
import { cn } from "@/lib/cn";
import { severityLabel } from "@/lib/labels";
import { isForbidden, usePatientHistory } from "./api";

const severityRank: Record<Severity, number> = {
  life_threatening: 0,
  severe: 1,
  moderate: 2,
  mild: 3,
};

const rank = (e: HistoryEntry) => (e.current.severity ? severityRank[e.current.severity] : 4);

/** Active allergies, most severe first, from the query the history tab also uses. */
function useActiveAllergies(patientId: string) {
  const { can } = useAuth();
  const allowed = can("medical_history:read");
  const query = usePatientHistory(patientId, "allergy", false, allowed);
  const shown = allowed && !isForbidden(query.error);
  const allergies = query.data
    ? query.data
        .filter((e) => e.current.category === "allergy" && e.current.status === "active")
        .sort((a, b) => rank(a) - rank(b) || a.current.title.localeCompare(b.current.title))
    : null;
  const noneText = query.data?.some((e) => e.current.category === "allergy")
    ? "No active allergies recorded"
    : "No allergies recorded";
  return { ...query, shown, allergies, noneText };
}

function AllergyList({ allergies }: { allergies: HistoryEntry[] }) {
  return (
    <>
      <span className="font-semibold text-alert">Allergies: </span>
      {allergies.map((a, i) => (
        <span key={a.id}>
          <span className={cn("font-semibold", (a.current.severity === "severe" || a.current.severity === "life_threatening") && "text-alert")}>
            {a.current.title}
          </span>
          {a.current.severity && <span className="text-ink-2"> ({severityLabel[a.current.severity].toLowerCase()})</span>}
          {i < allergies.length - 1 && ", "}
        </span>
      ))}
    </>
  );
}

/**
 * The patient's active allergies, most severe first. Shares its query with the history
 * tab's allergy filter. Renders nothing while loading or when the user may not read
 * medical history (403).
 */
export function AllergyBanner({ patientId, className }: { patientId: string; className?: string }) {
  const { shown, error, refetch, allergies, noneText } = useActiveAllergies(patientId);

  if (!shown) return null;
  if (error) {
    return (
      <ErrorNotice
        compact
        className={className ?? "mt-4"}
        error={error}
        onRetry={() => refetch()}
      />
    );
  }
  if (!allergies) return null;

  if (allergies.length === 0) {
    return <p className={cn("text-sm text-ink-3", className ?? "mt-4")}>{noneText}</p>;
  }

  return (
    <div
      role="note"
      aria-label="Allergies"
      className={cn(
        "flex items-start gap-2.5 rounded-md border border-alert/40 bg-alert-soft px-4 py-2.5 text-ink",
        className ?? "mt-4",
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-alert" aria-hidden />
      <p className="min-w-0">
        <AllergyList allergies={allergies} />
      </p>
    </div>
  );
}

/**
 * The same facts on one line, for a bar that stays on screen while the page scrolls
 * (the consultation's save bar): the patient's name, then the active allergies, most
 * severe first, or the banner's wording when there are none. Same query, no new fetch.
 * Without permission to read medical history it shows the name only.
 */
export function AllergyLine({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { shown, error, allergies, noneText } = useActiveAllergies(patientId);
  return (
    <span className="text-ink">
      <span className="font-semibold">{patientName}</span>
      {shown && (error || allergies) && (
        <>
          <span aria-hidden className="text-ink-3"> · </span>
          <span className="sr-only">, </span>
          {error ? (
            <span className="text-alert">Allergies couldn&apos;t be loaded</span>
          ) : allergies && allergies.length > 0 ? (
            <AllergyList allergies={allergies} />
          ) : (
            <span className="text-ink-3">{noneText}</span>
          )}
        </>
      )}
    </span>
  );
}
