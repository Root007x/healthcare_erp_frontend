"use client";

import { useState } from "react";
import { downloadFile, isApiError, openPdf } from "@/api/client";
import type { Patient } from "@/api/types";
import { Button, Dialog, FormError, Notice, Spinner } from "@/components/ui";
import Box from "@mui/material/Box";
import PictureAsPdfRounded from "@mui/icons-material/PictureAsPdfRounded";
import DataObjectRounded from "@mui/icons-material/DataObjectRounded";

/** The guide's words for a busy server (503) and the export limits (429), by status. */
function exportProblem(err: unknown): unknown {
  if (!isApiError(err)) return err;
  const wait = err.retryAfter ? ` (in about ${err.retryAfter} seconds)` : "";
  if (err.status === 503) return new Error(`Preparing other exports, try again in a few seconds${wait}.`);
  if (err.status === 429) return new Error(`${err.detail}. You can export again later${wait}.`);
  return err;
}

/**
 * "Export record" (guide 3.2, `patients:export`): the whole record as one PDF to open or
 * save, or the same as data. It holds only the sections this account may read, verified
 * lab results only, and lists files without including them. Every export is audited and
 * limited per hour; a long record takes several seconds.
 */
export function ExportRecordDialog({
  open,
  onOpenChange,
  patient,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patient: Patient;
}) {
  const [busy, setBusy] = useState<"pdf" | "json" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const path = `/patients/${patient.id}/record`;

  const run = async (format: "pdf" | "json") => {
    setBusy(format);
    setError(null);
    try {
      if (format === "pdf") await openPdf(path, `record_${patient.patient_number}.pdf`, { format });
      else await downloadFile(path, { format }, `record_${patient.patient_number}.json`);
    } catch (err) {
      setError(exportProblem(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      dismissable={!busy}
      title={`Export ${patient.full_name}'s record`}
      description={`${patient.patient_number}: everything on the chart in one file.`}
      footer={
        <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={!!busy}>
          Close
        </Button>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <Notice tone="info" title="It holds what you can see">
          Only the sections your account may read are in it, and only verified lab results, so it may not be
          everything. Scans and files are listed, not included. The export is recorded in the audit log.
        </Notice>
        <FormError error={error} />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          <Button
            variant="primary"
            icon={<PictureAsPdfRounded sx={{ fontSize: 18 }} />}
            loading={busy === "pdf"}
            disabled={!!busy && busy !== "pdf"}
            onClick={() => void run("pdf")}
          >
            Open as PDF
          </Button>
          <Button
            variant="secondary"
            icon={<DataObjectRounded sx={{ fontSize: 18 }} />}
            loading={busy === "json"}
            disabled={!!busy && busy !== "json"}
            onClick={() => void run("json")}
          >
            Download as data (JSON)
          </Button>
        </Box>
        {busy && (
          <Box role="status" sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.secondary", typography: "body2" }}>
            <Spinner /> Preparing the record. A long one takes several seconds.
          </Box>
        )}
      </Box>
    </Dialog>
  );
}
