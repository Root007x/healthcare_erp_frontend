"use client";

import type { ReactNode } from "react";
import type { Certificate, ReferralLetter } from "@/api/types";
import { certificatePdf, letterPdf } from "@/api/medicalDocuments";
import { PdfButton } from "@/components/print/PdfButton";
import { Button, DateTimeText, Ident, Person, StatusMark } from "@/components/ui";
import { certificateKindLabel } from "@/lib/labels";
import { formatDay } from "@/lib/time";
import Box from "@mui/material/Box";

/** "Sick leave, 21 Dec 2026 to 25 Dec 2026 (5 days)". */
export function certificateSummary(c: Pick<Certificate, "kind" | "unfit_from" | "unfit_until" | "fit_from">) {
  const unfit = c.unfit_from && c.unfit_until ? `unfit ${formatDay(c.unfit_from)} to ${formatDay(c.unfit_until)}` : null;
  if (c.kind === "sick_leave") return `${certificateKindLabel.sick_leave}, ${unfit ?? ""}`;
  if (c.kind === "fitness") return `${certificateKindLabel.fitness}, fit from ${formatDay(c.fit_from)}${unfit ? `, ${unfit}` : ""}`;
  return `${certificateKindLabel.attendance} on the visit day`;
}

type Doc = { kind: "certificate"; doc: Certificate } | { kind: "letter"; doc: ReferralLetter };

/** Certificates and letters together, newest first, cancelled ones struck through (guide 3.6). */
export function DocumentList({
  certificates,
  letters,
  mayCancel,
  onCancel,
  empty,
}: {
  certificates: Certificate[];
  letters: ReferralLetter[];
  mayCancel: (d: Certificate | ReferralLetter) => boolean;
  onCancel: (d: Doc) => void;
  empty: ReactNode;
}) {
  const docs: Doc[] = [
    ...certificates.map((doc) => ({ kind: "certificate" as const, doc })),
    ...letters.map((doc) => ({ kind: "letter" as const, doc })),
  ].sort((a, b) => b.doc.issued_at.localeCompare(a.doc.issued_at));
  if (docs.length === 0) return <>{empty}</>;
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > :not(:last-child)": { mb: 2 } }}>
      {docs.map((d) => {
        const cancelled = !!d.doc.cancellation;
        const title = d.kind === "certificate" ? "Medical certificate" : d.doc.urgency === "urgent" ? "Urgent referral letter" : "Referral letter";
        return (
          <Box
            component="li"
            key={d.doc.id}
            sx={{ borderTop: 1, borderColor: "divider", pt: 2, "&:first-of-type": { borderTop: 0, pt: 0 } }}
          >
            <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
              <Box sx={{ minWidth: 0, color: cancelled ? "text.muted" : undefined }}>
                <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                  <Box component="span" sx={{ fontWeight: 600, textDecoration: cancelled ? "line-through" : undefined }}>
                    {title}
                  </Box>
                  <Ident>{d.doc.number}</Ident>
                  {cancelled && <StatusMark tone="muted">Cancelled</StatusMark>}
                </Box>
                <Box component="p" sx={{ m: 0, mt: 0.5, textDecoration: cancelled ? "line-through" : undefined }}>
                  {d.kind === "certificate" ? certificateSummary(d.doc) : `To ${d.doc.referred_to}`}
                </Box>
                <Box component="p" sx={{ m: 0, mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                  <DateTimeText iso={d.doc.issued_at} /> · {d.doc.doctor.full_name}
                  {d.doc.diagnosis ? ` · Diagnosis printed` : ""}
                </Box>
                {d.doc.cancellation && (
                  <Box component="p" sx={{ m: 0, mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                    Cancelled by <Person person={d.doc.cancellation.cancelled_by} />: {d.doc.cancellation.reason}
                  </Box>
                )}
              </Box>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                <PdfButton path={d.kind === "certificate" ? certificatePdf(d.doc) : letterPdf(d.doc)} filename={`${d.doc.number}.pdf`}>
                  Print {d.doc.number}
                </PdfButton>
                {!cancelled && mayCancel(d.doc) && (
                  <Button variant="ghost" onClick={() => onCancel(d)} aria-label={`Cancel ${d.doc.number}`}>
                    Cancel
                  </Button>
                )}
              </Box>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

export type { Doc };
