"use client";

import { useBedBoard } from "@/api/admissions";
import type { BoardBed } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  Checkbox,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Section,
  StatusMark,
  TextLink,
} from "@/components/ui";
import { useHospitalToday, useSearchParamState } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { ageText } from "@/lib/time";
import Box from "@mui/material/Box";

/** Every bed in use, ward by ward, with who is in it (guide 3.15, `admissions:read`). */
export function BedBoardPage() {
  return (
    <Guard all={["admissions:read"]}>
      <Board />
    </Guard>
  );
}

const beds = (n: number) => `${n} bed${n === 1 ? "" : "s"}`;

function Board() {
  const { can } = useAuth();
  const board = useBedBoard();
  const [freeParam, setFree] = useSearchParamState("free");
  const freeOnly = freeParam === "1";
  const data = board.data;
  const wards = (data?.wards ?? [])
    .map((w) => ({ ...w, shown: freeOnly ? w.beds.filter((b) => !b.occupant) : w.beds }))
    .filter((w) => !freeOnly || w.shown.length > 0);

  return (
    <>
      <PageHeader
        title="Bed board"
        description="Every bed in use and who is in it. It refreshes every 30 seconds."
        meta={
          data ? (
            <span>
              {beds(data.free)} free, {beds(data.occupied)} taken
            </span>
          ) : undefined
        }
        actions={can("wards:manage") ? <ButtonLink href="/admin/wards">Set up wards and beds</ButtonLink> : undefined}
      />
      <Box sx={{ mb: 2 }}>
        <Checkbox checked={freeOnly} onChange={(e) => setFree(e.target.checked ? "1" : null)} label="Show only free beds" />
      </Box>
      {board.error && !data ? (
        <ErrorNotice error={board.error} onRetry={() => board.refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading the bed board" />
      ) : data.wards.length === 0 ? (
        <EmptyState title="No wards yet">
          {can("wards:manage") ? "Add the first ward and its beds under Wards and beds." : "An administrator adds the wards and their beds."}
        </EmptyState>
      ) : wards.length === 0 ? (
        <EmptyState title="No free beds">Every bed in use has a patient in it.</EmptyState>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {board.error && <ErrorNotice compact error={board.error} onRetry={() => board.refetch()} />}
          {wards.map((w) => (
            <Section key={w.id} title={w.name} description={`${beds(w.free)} free, ${w.occupied} taken`}>
              {w.beds.length === 0 ? (
                <Box sx={{ typography: "body2", color: "text.secondary" }}>No beds in use in this ward.</Box>
              ) : (
                <Box
                  component="ul"
                  aria-label={`Beds in ${w.name}`}
                  sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}
                >
                  {w.shown.map((b) => (
                    <BedTile key={b.id} bed={b} />
                  ))}
                </Box>
              )}
            </Section>
          ))}
        </Box>
      )}
    </>
  );
}

function BedTile({ bed }: { bed: BoardBed }) {
  const { can } = useAuth();
  const today = useHospitalToday();
  const who = bed.occupant;
  return (
    <Box
      component="li"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.5,
        minHeight: 120,
        p: 1.5,
        borderRadius: 1,
        border: 1,
        borderColor: "divider",
        borderStyle: who ? "solid" : "dashed",
        bgcolor: who ? "background.default" : "background.paper",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Box component="h3" sx={{ m: 0, fontSize: "1rem", lineHeight: "1.5rem", fontWeight: 600 }}>
          {bed.label}
        </Box>
        {!who && <StatusMark tone="scrub">Free</StatusMark>}
      </Box>
      {who ? (
        <>
          <Box sx={{ fontWeight: 500 }}>
            <TextLink href={`/admissions/${who.admission_id}`}>{who.patient.full_name}</TextLink>
          </Box>
          <Box sx={{ typography: "body2", color: "text.secondary" }}>
            <Ident>{who.patient.patient_number}</Ident>
            {" · "}
            {[who.patient.sex !== "unknown" ? sexLabel[who.patient.sex] : null, ageText(who.patient, today)].filter(Boolean).join(" · ")}
          </Box>
          <Box sx={{ typography: "caption", color: "text.secondary", mt: "auto" }}>
            In this bed since <DateTimeText iso={who.since} />
          </Box>
        </>
      ) : (
        <Box sx={{ typography: "body2", color: "text.secondary" }}>
          {bed.daily_charge.name}
          <Box>
            <MoneyText amount={bed.daily_charge.price} /> a day
          </Box>
          {can("admissions:manage") && (
            <Box sx={{ mt: 0.75 }}>
              <TextLink href={`/admissions/new?bed=${bed.id}`} aria-label={`Admit a patient to ${bed.label}`}>
                Admit here
              </TextLink>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
