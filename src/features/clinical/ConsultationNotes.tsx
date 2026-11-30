"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isApiError } from "@/api/client";
import type { ClinicalNote, NoteKind } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  DateTimeText,
  ErrorNotice,
  Field,
  FormError,
  LoadingBlock,
  Person,
  Section,
  Select,
  Textarea,
  fieldAria,
} from "@/components/ui";
import { useUnsavedChangesGuard } from "@/lib/hooks";
import { noteKindLabel } from "@/lib/labels";
import { addClinicalNote, clinicalKeys, fetchConsultationNotes, useConsultationNotes } from "./api";
import Box from "@mui/material/Box";

/**
 * Clinical notes (guide 3.6). Notes never change: a fix is a new note that corrects an
 * earlier one, which is then shown struck through beneath it.
 */
export function ConsultationNotes({ consultationId }: { consultationId: string }) {
  const { user, can, doctorId, isActiveNurse } = useAuth();
  const { data, error, refetch } = useConsultationNotes(consultationId);
  const [correcting, setCorrecting] = useState<ClinicalNote | null>(null);

  const kinds = useMemo(() => {
    const k: NoteKind[] = [];
    if (doctorId) k.push("doctor_note");
    if (isActiveNurse) k.push("nursing_note");
    k.push("progress_note");
    return k;
  }, [doctorId, isActiveNurse]);
  const canWrite = can("clinical_notes:write");

  const { top, byId } = useMemo(() => {
    const notes = data ?? [];
    const byId = new Map(notes.map((n) => [n.id, n]));
    const correctedIds = new Set(notes.filter((n) => n.corrects_note_id).map((n) => n.corrects_note_id!));
    // A corrected note is shown under the note that corrects it.
    const top = notes.filter((n) => !(n.corrected && correctedIds.has(n.id)));
    return { top, byId };
  }, [data]);

  return (
    <Section title="Clinical notes" description="Notes can't be edited; correct one by adding a new note.">
      {error ? (
        <ErrorNotice compact error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading notes" sx={{ py: 3 }} />
      ) : top.length === 0 ? (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
          No notes yet.
        </Box>
      ) : (
        <Box component="ol" sx={{ "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" } }}>
          {top.map((n) => (
            <Box component="li" key={n.id} sx={{ py: 1.5, "&:first-of-type": { pt: 0 } }}>
              <NoteItem
                note={n}
                byId={byId}
                userId={user?.id ?? null}
                canCorrect={canWrite}
                onCorrect={(note) => setCorrecting(note)}
                depth={0}
              />
            </Box>
          ))}
        </Box>
      )}

      {canWrite && (
        <NoteForm
          key={correcting?.id ?? "new"}
          consultationId={consultationId}
          kinds={kinds}
          correcting={correcting}
          onDone={() => setCorrecting(null)}
        />
      )}
    </Section>
  );
}

function NoteItem({
  note,
  byId,
  userId,
  canCorrect,
  onCorrect,
  depth,
  struck,
}: {
  note: ClinicalNote;
  byId: Map<string, ClinicalNote>;
  userId: string | null;
  canCorrect: boolean;
  onCorrect: (n: ClinicalNote) => void;
  depth: number;
  struck?: boolean;
}) {
  const original = note.corrects_note_id ? byId.get(note.corrects_note_id) : undefined;
  const mine = !!userId && note.author.id === userId;
  return (
    <article aria-label={`${noteKindLabel[note.kind]} by ${note.author.full_name ?? "unknown"}`}>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          columnGap: 1.5,
          rowGap: 0.5,
        }}
      >
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem" }}>
          <Box component="span" sx={{ fontWeight: 500, color: struck ? "text.muted" : undefined }}>
            {noteKindLabel[note.kind]}
          </Box>
          <Box component="span" sx={{ color: "text.secondary" }}>
            {" by "}
            <Person person={note.author} />
          </Box>
        </Box>
        <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          <DateTimeText iso={note.created_at} />
        </Box>
      </Box>
      <Box
        component="p"
        sx={{
          mt: 0.5,
          whiteSpace: "pre-wrap",
          overflowWrap: "break-word",
          fontSize: "0.95rem",
          lineHeight: "1.45rem",
          ...((struck || note.corrected) && { color: "text.muted", textDecoration: "line-through" }),
        }}
      >
        {note.text}
      </Box>
      {note.corrects_note_id && !struck && (
        <Box component="p" sx={{ mt: 0.5, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          Correction of an earlier note
        </Box>
      )}
      {!struck && !note.corrected && mine && canCorrect && (
        <Button size="sm" variant="ghost" sx={{ ml: -1.25, mt: 0.5 }} onClick={() => onCorrect(note)}>
          Correct this note
        </Button>
      )}
      {original && depth < 10 && (
        <Box
          component="details"
          sx={{
            mt: 1,
            borderRadius: "4px",
            border: 1,
            borderColor: "divider",
            bgcolor: "background.default",
            px: 1.5,
            py: 1,
          }}
        >
          <Box
            component="summary"
            sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", fontWeight: 500, color: "text.secondary" }}
          >
            Show the note it corrects
          </Box>
          <Box sx={{ mt: 1 }}>
            <NoteItem
              note={original}
              byId={byId}
              userId={userId}
              canCorrect={false}
              onCorrect={onCorrect}
              depth={depth + 1}
              struck
            />
          </Box>
        </Box>
      )}
    </article>
  );
}

function NoteForm({
  consultationId,
  kinds,
  correcting,
  onDone,
}: {
  consultationId: string;
  kinds: NoteKind[];
  correcting: ClinicalNote | null;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [kind, setKind] = useState<NoteKind>(
    correcting && kinds.includes(correcting.kind) ? correcting.kind : kinds[0],
  );
  const [text, setText] = useState(correcting?.text ?? "");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);

  const trimmed = text.trim();
  const invalid =
    trimmed.length < 2
      ? "Write at least 2 characters."
      : trimmed.length > 4000
        ? "Keep it under 4000 characters."
        : correcting && trimmed === correcting.text.trim()
          ? "Change the text to correct the note."
          : null;
  const shownError = touched && invalid ? invalid : undefined;
  const dirty = trimmed !== "" && (!correcting || trimmed !== correcting.text.trim());
  useUnsavedChangesGuard(dirty, "Leave this page? The note you're writing hasn't been added.");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const known = new Set((qc.getQueryData<ClinicalNote[]>(clinicalKeys.notes(consultationId)) ?? []).map((n) => n.id));
    try {
      await addClinicalNote(consultationId, {
        kind,
        text: trimmed,
        ...(correcting ? { corrects_note_id: correcting.id } : {}),
      });
      toast.success(correcting ? "Correction added" : "Note added");
      setText("");
      setTouched(false);
      onDone();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Adding twice makes a duplicate (guide 9.3): look at the list before offering a retry.
        const fresh = await qc
          .fetchQuery({
            queryKey: clinicalKeys.notes(consultationId),
            queryFn: ({ signal }) => fetchConsultationNotes(consultationId, signal),
            staleTime: 0,
          })
          .catch(() => null);
        const landed = fresh?.find((n) => !known.has(n.id) && n.author.id === user?.id && n.text.trim() === trimmed);
        if (landed) {
          toast.success(correcting ? "Correction added" : "Note added");
          setText("");
          setTouched(false);
          onDone();
          return;
        }
        setMessage(
          fresh
            ? "Couldn't reach the server and the note isn't in the list, so it wasn't added. Try again."
            : "Couldn't confirm with the server. Reload the notes and check before adding it again.",
        );
        return;
      }
      setError(err);
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: clinicalKeys.notes(consultationId) });
    }
  };

  return (
    <Box
      component="form"
      onSubmit={submit}
      noValidate
      sx={{ mt: 2, "& > :not(:last-child)": { mb: 1.5 }, borderTop: 1, borderColor: "divider", pt: 2 }}
    >
      <Box component="h3" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
        {correcting ? "Correct your note" : "Add a note"}
      </Box>
      {correcting && (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          The original stays in the record, struck through, under your correction.
        </Box>
      )}
      <FormError error={error} message={message} />
      {kinds.length > 1 ? (
        <Field label="Kind of note" htmlFor="note-kind">
          <Select id="note-kind" value={kind} onChange={(e) => setKind(e.target.value as NoteKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {noteKindLabel[k]}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
          Adding a {noteKindLabel[kind].toLowerCase()}.
        </Box>
      )}
      <Field label="Note" htmlFor="note-text" error={shownError} required>
        <Textarea
          {...fieldAria("note-text", shownError)}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setTouched(true)}
          rows={4}
          maxLength={4000}
          autoFocus={!!correcting}
        />
      </Field>
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        {correcting && (
          <Button variant="ghost" onClick={onDone} disabled={busy}>
            Stop correcting
          </Button>
        )}
        <Button type="submit" loading={busy}>
          {correcting ? "Add correction" : "Add note"}
        </Button>
      </Box>
    </Box>
  );
}
