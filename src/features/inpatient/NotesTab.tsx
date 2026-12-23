"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Admission, WardNote, WardNoteKind } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import {
  Button,
  DateTimeText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  LoadingBlock,
  Pagination,
  PatientIdentity,
  Person,
  Section,
  Select,
  StatusMark,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { options, wardNoteKindLabel } from "@/lib/labels";
import { NOTES_PAGE, stayKeys, useWardNotes } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** The kinds this person may write: round notes as a doctor (any doctor), nursing notes. */
function useNoteKinds(): WardNoteKind[] {
  const { can, doctorId } = useAuth();
  return [...(doctorId && can("consultations:write") ? (["round"] as const) : []), ...(can("nursing:write") ? (["nursing"] as const) : [])];
}

/**
 * Round and nursing notes of the stay, newest first (guide 3.15). They never change: the
 * author corrects one with a new note, also after discharge, and the old one is struck
 * through.
 */
export function NotesTab({ admission }: { admission: Admission }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const kinds = useNoteKinds();
  const [kind, setKind] = useState<WardNoteKind | "">("");
  const [offset, setOffset] = useState(0);
  const [writing, setWriting] = useState<{ correcting: WardNote | null } | null>(null);
  const [lost, setLost] = useState(false);
  const { data, error, refetch, isPlaceholderData } = useWardNotes(admission.id, kind, offset);
  const open = admission.status === "admitted";

  return (
    <Section
      title="Ward notes"
      description="Notes can't be edited. Whoever wrote one corrects it with a new note."
      actions={
        open && kinds.length > 0 ? (
          <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setWriting({ correcting: null })}>
            Write a note
          </Button>
        ) : undefined
      }
    >
      {lost && (
        <Box sx={{ mb: 2 }}>
          <LostWriteNotice what="the note was saved" onDismiss={() => setLost(false)} />
        </Box>
      )}
      <Field label="Show" htmlFor="note-filter" sx={{ mb: 2, width: 200 }}>
        <Select
          id="note-filter"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as WardNoteKind | "");
            setOffset(0);
          }}
        >
          <option value="">Every note</option>
          {options(wardNoteKindLabel).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading ward notes" />
      ) : data.total === 0 ? (
        <EmptyState title="No notes">{kind ? "None of this kind." : "Doctors' rounds and nursing notes show here, newest first."}</EmptyState>
      ) : (
        <Box sx={{ opacity: isPlaceholderData ? 0.6 : 1 }}>
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 2, pt: 2, borderTop: 1, borderColor: "divider" } }}>
            {data.items.map((n) => (
              <li key={n.id}>
                <article aria-label={`${wardNoteKindLabel[n.kind]} note by ${n.author.full_name ?? "unknown"}`}>
                  <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.5, typography: "body2" }}>
                    <StatusMark tone={n.corrected ? "muted" : n.kind === "round" ? "calm" : "neutral"}>{wardNoteKindLabel[n.kind]}</StatusMark>
                    <Person person={n.author} />
                    <Box component="span" sx={{ color: "text.secondary" }}>
                      <DateTimeText iso={n.written_at} />
                    </Box>
                  </Box>
                  <Box
                    sx={{
                      mt: 0.75,
                      maxWidth: "80ch",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "break-word",
                      ...(n.corrected && { color: "text.muted", textDecoration: "line-through" }),
                    }}
                  >
                    {n.text}
                  </Box>
                  {(n.corrected || n.corrects_note_id) && (
                    <Box sx={{ mt: 0.5, typography: "caption", color: "text.muted" }}>
                      {n.corrected ? "Corrected by a later note" : "Corrects an earlier note"}
                    </Box>
                  )}
                  {!n.corrected && n.author.id === user?.id && kinds.includes(n.kind) && (
                    <Button size="sm" variant="ghost" sx={{ ml: -1.25, mt: 0.5 }} onClick={() => setWriting({ correcting: n })}>
                      Correct this note
                    </Button>
                  )}
                </article>
              </li>
            ))}
          </Box>
          <Pagination offset={offset} limit={NOTES_PAGE} total={data.total} onChange={setOffset} noun="notes" />
        </Box>
      )}
      {writing && (
        <NoteDialog
          admission={admission}
          kinds={kinds}
          correcting={writing.correcting}
          onClose={() => setWriting(null)}
          onLost={() => {
            setLost(true);
            setOffset(0);
            void qc.invalidateQueries({ queryKey: stayKeys.notesOf(admission.id) });
          }}
        />
      )}
    </Section>
  );
}

function NoteDialog({
  admission,
  kinds,
  correcting,
  onClose,
  onLost,
}: {
  admission: Admission;
  kinds: WardNoteKind[];
  correcting: WardNote | null;
  onClose: () => void;
  onLost: () => void;
}) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<WardNoteKind>(correcting?.kind ?? kinds[0]);
  const [text, setText] = useState(correcting?.text ?? "");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const trimmed = text.trim();
  const dirty = trimmed !== (correcting?.text ?? "");
  const problem =
    trimmed.length < 2
      ? "Write at least 2 characters."
      : trimmed.length > 4000
        ? `At most 4000 characters (${trimmed.length} now).`
        : correcting && !dirty
          ? "Change the text to correct the note."
          : undefined;
  const shown = touched ? problem : undefined;

  const save = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<WardNote>(`/admissions/${admission.id}/notes`, { kind, text: trimmed, ...(correcting ? { corrects_note_id: correcting.id } : {}) });
      void qc.invalidateQueries({ queryKey: stayKeys.notesOf(admission.id) });
      toast.success(correcting ? "Correction added" : "Note added");
      onClose();
    } catch (err) {
      setBusy(false);
      // A second copy would be a duplicate (guide 9.3): reload and let them look.
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
      } else setError(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard={dirty}
      size="lg"
      title={correcting ? "Correct your note" : "Write a note"}
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {correcting ? "Add correction" : "Add note"}
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        {!correcting && kinds.length > 1 && (
          <Field label="Kind" htmlFor="ward-note-kind" required sx={{ maxWidth: 220 }}>
            <Select id="ward-note-kind" value={kind} onChange={(e) => setKind(e.target.value as WardNoteKind)}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {wardNoteKindLabel[k]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={correcting ? "The note as it should read" : kind === "round" ? "Round note" : "Nursing note"}
          htmlFor="ward-note-text"
          required
          error={shown}
          hint={correcting ? "The first one stays on the chart, struck through." : "It can't be edited once added."}
        >
          <Textarea {...fieldAria("ward-note-text", shown, true)} rows={7} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
      </Box>
    </Dialog>
  );
}
