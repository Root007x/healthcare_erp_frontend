"use client";

import type { HistoryEntry, Severity } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { ErrorNotice } from "@/components/ui";
import { severityLabel } from "@/lib/labels";
import { isForbidden, usePatientHistory } from "./api";
import Box from "@mui/material/Box";
import { alpha, type SxProps, type Theme } from "@mui/material/styles";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";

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
        .filter((e) => e.category === "allergy" && e.current.status === "active")
        .sort((a, b) => rank(a) - rank(b) || a.current.title.localeCompare(b.current.title))
    : null;
  const noneText = query.data?.some((e) => e.category === "allergy")
    ? "No active allergies recorded"
    : "No allergies recorded";
  return { ...query, shown, allergies, noneText };
}

function AllergyList({ allergies }: { allergies: HistoryEntry[] }) {
  return (
    <>
      <Box component="span" sx={{ fontWeight: 500, color: "error.main" }}>
        Allergies:{" "}
      </Box>
      {allergies.map((a, i) => (
        <span key={a.id}>
          <Box
            component="span"
            sx={{
              fontWeight: 500,
              color:
                a.current.severity === "severe" || a.current.severity === "life_threatening" ? "error.main" : undefined,
            }}
          >
            {a.current.title}
          </Box>
          {a.current.severity && (
            <Box component="span" sx={{ color: "text.secondary" }}>
              {" "}
              ({severityLabel[a.current.severity].toLowerCase()})
            </Box>
          )}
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
export function AllergyBanner({ patientId, sx = { mt: 2 } }: { patientId: string; sx?: SxProps<Theme> }) {
  const { shown, error, refetch, allergies, noneText } = useActiveAllergies(patientId);

  if (!shown) return null;
  if (error) {
    return <ErrorNotice compact sx={sx} error={error} onRetry={() => refetch()} />;
  }
  if (!allergies) return null;

  if (allergies.length === 0) {
    return (
      <Box component="p" sx={[{ typography: "body2", color: "text.muted" }, ...(Array.isArray(sx) ? sx : [sx])]}>
        {noneText}
      </Box>
    );
  }

  return (
    <Box
      role="note"
      aria-label="Allergies"
      sx={[
        {
          display: "flex",
          alignItems: "flex-start",
          gap: 1.25,
          borderRadius: "12px",
          border: 1,
          borderColor: (t) => alpha(t.palette.error.main, 0.4),
          bgcolor: "error.container",
          px: 2,
          py: 1.25,
          color: "text.primary",
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <WarningAmberRounded sx={{ mt: 0.25, fontSize: 16, flexShrink: 0, color: "error.main" }} aria-hidden />
      <Box component="p" sx={{ minWidth: "0px" }}>
        <AllergyList allergies={allergies} />
      </Box>
    </Box>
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
    <Box component="span" sx={{ color: "text.primary" }}>
      <Box component="span" sx={{ fontWeight: 500 }}>
        {patientName}
      </Box>
      {shown && (error || allergies) && (
        <>
          <Box component="span" aria-hidden sx={{ color: "text.muted" }}>
            {" "}
            ·{" "}
          </Box>
          <Box
            component="span"
            sx={{
              position: "absolute",
              width: "1px",
              height: "1px",
              p: 0,
              m: "-1px",
              overflow: "hidden",
              clip: "rect(0, 0, 0, 0)",
              whiteSpace: "nowrap",
              border: 0,
            }}
          >
            ,{" "}
          </Box>
          {error ? (
            <Box component="span" sx={{ color: "error.main" }}>
              Allergies couldn&apos;t be loaded
            </Box>
          ) : allergies && allergies.length > 0 ? (
            <AllergyList allergies={allergies} />
          ) : (
            <Box component="span" sx={{ color: "text.muted" }}>
              {noneText}
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
