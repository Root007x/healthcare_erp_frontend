"use client";

import type { Appointment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, ButtonLink, PatientIdentity, StatusMark } from "@/components/ui";
import { formatTime } from "@/lib/time";
import { useAppointment } from "@/features/appointments/api";
import type { AppointmentActions } from "@/features/appointments/useAppointmentAction";
import Box from "@mui/material/Box";
import DescriptionRounded from "@mui/icons-material/DescriptionRounded";

/**
 * When the patient with the doctor was called in. Queue entries don't carry it; the
 * appointment's trail does, so this reads that one appointment (not polled). Without
 * appointments:read (a doctor viewing their own queue may lack it) it isn't shown.
 */
function useCalledAt(appointmentId: string | undefined): string | null {
  const { can } = useAuth();
  const detail = useAppointment(can("appointments:read") ? appointmentId : null);
  const called = detail.data?.events.filter((e) => e.event === "called").at(-1);
  return called?.at ?? null;
}

/** The patient with the doctor now: the board's one bold element, with the marker. */
export function NowServing({
  current,
  mode,
  waitingCount,
  canComplete,
  canOpenConsultation,
  actions,
  onComplete,
  canSendBack,
  onSendBack,
}: {
  current: Appointment | null;
  mode: "desk" | "doctor";
  waitingCount: number;
  canComplete: boolean;
  canOpenConsultation: boolean;
  actions: AppointmentActions;
  onComplete: (a: Appointment, from: HTMLElement) => void;
  /** Called in but not in the room (guide 3.4): only while no consultation is open. */
  canSendBack: boolean;
  onSendBack: (a: Appointment) => void;
}) {
  const calledAt = useCalledAt(current?.id);
  return (
    <Box
      component="section"
      aria-labelledby="now-heading"
      sx={{
        borderRadius: "12px",
        border: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        px: { xs: 2, sm: 3 },
        py: 2.5,
      }}
    >
      <Box
        component="h2"
        id="now-heading"
        tabIndex={-1}
        sx={{ fontSize: "1.075rem", lineHeight: "1.5rem", fontWeight: 500, color: "text.primary" }}
      >
        With the doctor now
      </Box>
      {current ? (
        <Box sx={{ mt: 1.5, display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 3, rowGap: 2 }}>
          {/* Keyed by appointment so the highlighter sweeps once per newly called patient. */}
          <Box
            component="p"
            key={current.id}
            sx={{
              display: "inline-block",
              borderRadius: "4px",
              px: 1.5,
              py: 0.75,
              typography: "numeralNow",
              fontSize: { xs: "3.75rem", sm: "4.5rem" },
              color: "text.primary",
              // The one orchestrated motion: the called-in number gets its highlighter stroke.
              backgroundImage: "linear-gradient(var(--mui-palette-marker-main), var(--mui-palette-marker-main))",
              backgroundRepeat: "no-repeat",
              backgroundSize: "100% 100%",
              animation: "marker-sweep 520ms cubic-bezier(0.2, 0.7, 0.2, 1) both",
            }}
          >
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
              Queue number{" "}
            </Box>
            {current.queue_number ?? "–"}
          </Box>
          <Box sx={{ minWidth: "0px", flex: 1, flexBasis: "192px" }}>
            <PatientIdentity patient={current.patient} size="lg" href={`/appointments/${current.id}`} copy={false} />
            {calledAt && (
              <Box
                component="p"
                sx={{
                  fontVariantNumeric: "tabular-nums",
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                  color: "text.secondary",
                }}
              >
                Called in at {formatTime(calledAt)}
              </Box>
            )}
            {current.urgent && (
              <Box sx={{ mt: 0.5 }}>
                <StatusMark tone="alert">Urgent</StatusMark>
              </Box>
            )}
            {current.reason_for_visit && mode === "doctor" && (
              <Box component="p" sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                {current.reason_for_visit}
              </Box>
            )}
          </Box>
          <Box sx={{ display: "flex", width: { xs: "100%", sm: "auto" }, flexWrap: "wrap", gap: 1 }}>
            {mode === "doctor" && canOpenConsultation && (
              <ButtonLink
                href={`/appointments/${current.id}/consultation`}
                variant="primary"
                data-row-action=""
                icon={<DescriptionRounded sx={{ fontSize: 16 }} aria-hidden />}
              >
                Open consultation
              </ButtonLink>
            )}
            {canComplete && (
              <Button
                disabled={actions.isBusy(current.id)}
                loading={actions.isBusy(current.id, "complete")}
                onClick={(e) => onComplete(current, e.currentTarget)}
              >
                Complete visit
              </Button>
            )}
            {canSendBack && (
              <Button
                variant="ghost"
                disabled={actions.isBusy(current.id)}
                loading={actions.isBusy(current.id, "back-to-waiting")}
                onClick={() => onSendBack(current)}
              >
                Not here: back to waiting
              </Button>
            )}
          </Box>
        </Box>
      ) : (
        <Box component="p" sx={{ mt: 1, color: "text.secondary" }}>
          Nobody is with the doctor.
          {waitingCount > 0 ? " Call the next patient when ready." : ""}
        </Box>
      )}
    </Box>
  );
}
