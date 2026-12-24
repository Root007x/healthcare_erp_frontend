"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Attachment, AttachmentKind } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Button, DateInput, Dialog, Field, FormError, Input, Notice, Select } from "@/components/ui";
import { useCooldown } from "@/lib/hooks";
import { fileSize } from "@/lib/format";
import { attachmentKindLabel, options } from "@/lib/labels";
import { hospitalToday } from "@/lib/time";
import { invalidateAttachments } from "./api";
import Box from "@mui/material/Box";
import AttachFileRounded from "@mui/icons-material/AttachFileRounded";
import PhotoCameraRounded from "@mui/icons-material/PhotoCameraRounded";
import { toast } from "sonner";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

/**
 * Puts a file on the patient's record (guide 3.2): PDF, JPEG or PNG up to 10 MB, or a
 * photo from a tablet's camera. The server judges the type by the content, so its 400s
 * show as they come. Someone who can't see the patient's files (the front desk) gets
 * "Uploaded" and nothing more. A lost connection may have saved it: no resend.
 */
/** The upload limit is per hour, so the wait can be long. */
const waitText = (s: number) => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`);

export function UploadAttachmentDialog({
  open,
  onOpenChange,
  patientId,
  patientName,
  onLost,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  patientId: string;
  patientName: string;
  onLost?: () => void;
}) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<AttachmentKind | "">("");
  const [title, setTitle] = useState("");
  const [docDate, setDocDate] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [lost, setLost] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setFile(null);
      setKind("");
      setTitle("");
      setDocDate("");
      setTouched(false);
      setError(null);
      setLost(false);
    }
  }
  const cooldown = useCooldown();
  const mayRead = can("attachments:read");
  const today = hospitalToday();

  const problems: Record<string, string | undefined> = {
    file: !file ? "Choose a file or take a photo." : file.size === 0 ? "The file is empty." : file.size > MAX_BYTES ? "Larger than 10 MB: scan it at a lower resolution." : undefined,
    kind: kind ? undefined : "Choose what it is.",
    title: title.trim().length < 2 ? "Say what it is, e.g. CBC from City Lab." : title.trim().length > 200 ? "At most 200 characters." : undefined,
    document_date: docDate && docDate > today ? "Can't be in the future." : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setError(null);
    if (!title.trim()) setTitle(f.name.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").slice(0, 200));
  };

  const submit = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    const form = new FormData();
    form.append("file", file!);
    form.append("kind", kind);
    form.append("title", title.trim());
    if (docDate) form.append("document_date", docDate);
    setBusy(true);
    setError(null);
    try {
      await api.upload<Attachment>(`/patients/${patientId}/attachments`, form);
      if (mayRead) void invalidateAttachments(qc, patientId);
      toast.success("Uploaded");
      setBusy(false);
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        if (mayRead) {
          void invalidateAttachments(qc, patientId);
          onLost?.();
          onOpenChange(false);
        } else setLost(true);
      } else {
        if (isApiError(err) && err.status === 429) cooldown.start(err.retryAfter);
        setError(err);
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      dismissable={!busy}
      confirmDiscard={!!file}
      title="Upload a file"
      description={`To ${patientName}'s record: outside reports, scans, ID copies. PDF, JPEG or PNG, up to 10 MB.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabledReason={lost ? "Check first whether it arrived." : cooldown.left > 0 ? `Too many uploads. Try again in ${waitText(cooldown.left)}.` : undefined}>
            {cooldown.left > 0 ? `Upload in ${waitText(cooldown.left)}` : "Upload"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {lost && (
          <Notice tone="caution" title="The connection dropped while uploading">
            The file may have arrived. Ask someone who can see the patient&apos;s files to check before uploading it
            again.
          </Notice>
        )}
        <Field label="File" htmlFor="attachment-pick" required error={shown("file")}>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
            <Button id="attachment-pick" variant="secondary" icon={<AttachFileRounded sx={{ fontSize: 18 }} />} onClick={() => pickRef.current?.click()}>
              {file ? "Choose another" : "Choose a file"}
            </Button>
            <Button variant="ghost" icon={<PhotoCameraRounded sx={{ fontSize: 18 }} />} onClick={() => cameraRef.current?.click()}>
              Take a photo
            </Button>
            {file && (
              <Box component="span" sx={{ typography: "body2", color: "text.secondary", overflowWrap: "anywhere" }}>
                {file.name} ({fileSize(file.size)})
              </Box>
            )}
          </Box>
          <input ref={pickRef} type="file" accept={ACCEPT} hidden onChange={(e) => choose(e.target.files?.[0])} />
          <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={(e) => choose(e.target.files?.[0])} />
        </Field>
        <Field label="What it is" htmlFor="attachment-kind" required error={shown("kind")}>
          <Select id="attachment-kind" value={kind} onChange={(e) => setKind(e.target.value as AttachmentKind | "")}>
            <option value="">Choose…</option>
            {options(attachmentKindLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title" htmlFor="attachment-title" required error={shown("title")}>
          <Input id="attachment-title" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Date on the document" htmlFor="attachment-date" optional error={shown("document_date")}>
          <DateInput id="attachment-date" value={docDate} max={today} onChange={(e) => setDocDate(e.target.value)} />
        </Field>
      </Box>
    </Dialog>
  );
}
