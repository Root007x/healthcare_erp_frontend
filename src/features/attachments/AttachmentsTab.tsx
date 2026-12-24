"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Attachment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateTimeText,
  DayText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Notice,
  Person,
  ReasonDialog,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { fileSize } from "@/lib/format";
import { attachmentKindLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateAttachments, useAttachments } from "./api";
import { AttachmentPreview } from "./AttachmentPreview";
import { UploadAttachmentDialog } from "./UploadAttachmentDialog";
import Box from "@mui/material/Box";
import UploadFileRounded from "@mui/icons-material/UploadFileRounded";
import { toast } from "sonner";

/**
 * The patient's files (guide 3.2, `attachments:read`): newest first, opened in the app.
 * A wrong file is withdrawn (both attachments permissions), hidden unless asked for, and
 * kept.
 */
export function AttachmentsTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [withdrawn, setWithdrawn] = useState(false);
  const { data, error, refetch } = useAttachments(patientId, withdrawn);
  const [uploading, setUploading] = useState(false);
  const [lost, setLost] = useState(false);
  const [open, setOpen] = useState<Attachment | null>(null);
  const [withdrawing, setWithdrawing] = useState<Attachment | null>(null);
  const mayWrite = can("attachments:write");

  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading files" />;

  const withdraw = async (reason: string) => {
    try {
      await api.post(`/attachments/${withdrawing!.id}/withdraw`, { reason });
      toast.success("File withdrawn");
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateAttachments(qc, patientId);
    }
  };

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Toolbar sx={{ justifyContent: "space-between" }}>
        <Checkbox checked={withdrawn} onChange={(e) => setWithdrawn(e.target.checked)} label="Show withdrawn files" />
        {mayWrite && (
          <Button variant="primary" icon={<UploadFileRounded sx={{ fontSize: 18 }} />} onClick={() => setUploading(true)}>
            Upload a file
          </Button>
        )}
      </Toolbar>

      {lost && (
        <Notice
          tone="caution"
          title="The connection dropped while uploading"
          action={
            <Button size="sm" variant="ghost" onClick={() => setLost(false)}>
              Dismiss
            </Button>
          }
        >
          The file may have arrived.{" "}
          <ReloadCheck>Check the list below before uploading it again.</ReloadCheck>
        </Notice>
      )}

      {data.length === 0 ? (
        <EmptyState title="No files">Outside reports, scans and ID copies the patient brings go here.</EmptyState>
      ) : (
        <Table label="Files">
          <THead>
            <tr>
              <TH>File</TH>
              <TH>Kind</TH>
              <TH>Dated</TH>
              <TH>Uploaded</TH>
              <TH>
                <Box component="span" sx={visuallyHidden}>
                  Actions
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {data.map((a) => (
              <TR key={a.id} muted={!!a.withdrawal}>
                <TD>
                  <Box sx={{ fontWeight: 500, textDecoration: a.withdrawal ? "line-through" : undefined }}>{a.title}</Box>
                  <Box sx={{ typography: "caption", color: "text.muted", overflowWrap: "anywhere" }}>
                    {a.filename}, {fileSize(a.size_bytes)}
                  </Box>
                  {a.withdrawal && (
                    <Box sx={{ mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                      <StatusMark tone="muted">Withdrawn</StatusMark> by <Person person={a.withdrawal.withdrawn_by} />,{" "}
                      <DateTimeText iso={a.withdrawal.withdrawn_at} />:{" "}
                      {a.withdrawal.reason}
                    </Box>
                  )}
                </TD>
                <TD>{attachmentKindLabel[a.kind]}</TD>
                <TD sx={{ whiteSpace: "nowrap" }}>{a.document_date ? <DayText day={a.document_date} /> : <Box component="span" sx={{ color: "text.muted" }}>–</Box>}</TD>
                <TD sx={{ whiteSpace: "nowrap" }}>
                  <DateTimeText iso={a.uploaded_at} />
                  <Box sx={{ typography: "caption", color: "text.muted" }}>
                    <Person person={a.uploaded_by} />
                  </Box>
                </TD>
                <TD sx={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  <Button size="sm" variant="ghost" onClick={() => setOpen(a)} aria-label={`Open ${a.title}`}>
                    Open
                  </Button>
                  {mayWrite && !a.withdrawal && (
                    <Button size="sm" variant="quiet-danger" onClick={() => setWithdrawing(a)} aria-label={`Withdraw ${a.title}`}>
                      Withdraw
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <UploadAttachmentDialog open={uploading} onOpenChange={setUploading} patientId={patientId} patientName={patientName} onLost={() => setLost(true)} />
      {open && <AttachmentPreview attachment={open} onClose={() => setOpen(null)} />}
      <ReasonDialog
        open={!!withdrawing}
        onOpenChange={(o) => !o && setWithdrawing(null)}
        title={withdrawing ? `Withdraw "${withdrawing.title}"?` : ""}
        consequence="It leaves the list and is kept for the audit. Upload the right file after."
        label="Why is it wrong?"
        confirmLabel="Withdraw file"
        onConfirm={withdraw}
      />
    </Box>
  );
}
