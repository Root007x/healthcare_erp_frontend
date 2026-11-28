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
import { cn } from "@/lib/cn";
import { useUnsavedChangesGuard } from "@/lib/hooks";
import { noteKindLabel } from "@/lib/labels";
import { addClinicalNote, clinicalKeys, fetchConsultationNotes, useConsultationNotes } from "./api";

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
        <LoadingBlock label="Loading notes" className="py-6" />
      ) : top.length === 0 ? (
        <p className="text-sm text-ink-3">No notes yet.</p>
      ) : (
        <ol className="divide-y divide-rule">
          {top.map((n) => (
            <li key={n.id} className="py-3 first:pt-0">
              <NoteItem
                note={n}
                byId={byId}
                userId={user?.id ?? null}
                canCorrect={canWrite}
                onCorrect={(note) => setCorrecting(note)}
                depth={0}
              />
            </li>
          ))}
        </ol>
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
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm">
          <span className={cn("font-semibold", struck && "text-ink-3")}>{noteKindLabel[note.kind]}</span>
          <span className="text-ink-2">
            {" by "}
            <Person person={note.author} />
          </span>
        </p>
        <p className="text-xs text-ink-3">
          <DateTimeText iso={note.created_at} />
        </p>
      </div>
      <p
        className={cn(
          "mt-1 whitespace-pre-wrap break-words text-[0.95rem]",
          (struck || note.corrected) && "text-ink-3 line-through decoration-ink-3",
        )}
      >
        {note.text}
      </p>
      {note.corrects_note_id && !struck && <p className="mt-1 text-xs text-ink-3">Correction of an earlier note</p>}
      {!struck && !note.corrected && mine && canCorrect && (
        <Button size="sm" variant="ghost" className="-ml-2.5 mt-1" onClick={() => onCorrect(note)}>
          Correct this note
        </Button>
      )}
      {original && depth < 10 && (
        <details className="mt-2 rounded-md border border-rule bg-paper px-3 py-2">
          <summary className="text-xs font-semibold text-ink-2">Show the note it corrects</summary>
          <div className="mt-2">
            <NoteItem
              note={original}
              byId={byId}
              userId={userId}
              canCorrect={false}
              onCorrect={onCorrect}
              depth={depth + 1}
              struck
            />
          </div>
        </details>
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
    <form onSubmit={submit} noValidate className="mt-4 space-y-3 border-t border-rule pt-4">
      <h3 className="text-sm font-semibold">{correcting ? "Correct your note" : "Add a note"}</h3>
      {correcting && (
        <p className="text-sm text-ink-2">
          The original stays in the record, struck through, under your correction.
        </p>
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
        <p className="text-sm text-ink-2">Adding a {noteKindLabel[kind].toLowerCase()}.</p>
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
      <div className="flex flex-wrap justify-end gap-2">
        {correcting && (
          <Button variant="ghost" onClick={onDone} disabled={busy}>
            Stop correcting
          </Button>
        )}
        <Button type="submit" loading={busy}>
          {correcting ? "Add correction" : "Add note"}
        </Button>
      </div>
    </form>
  );
}
