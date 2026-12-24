"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, isApiError } from "@/api/client";
import type { Consultation, ConsultationContent, ConsultationDetail, ConsultationVersion } from "@/api/types";
import { applyServerErrors, serverFormError } from "@/lib/forms";
import {
  clinicalKeys,
  fetchConsultation,
  fetchConsultationByAppointment,
  openConsultation,
  saveConsultationVersion,
  signConsultation,
} from "./api";
import type { Conflict } from "./ConsultationConflict";
import {
  CONTENT_FIELDS,
  EMPTY,
  FORM_FIELDS,
  isNothingToChange,
  makeSchema,
  sameContent,
  sameField,
  toContent,
  toDxForm,
  toForm,
  type ContentField,
  type FormValues,
} from "./consultationForm";

/**
 * The consultation editor's state (guide 3.5). Each save is a full snapshot and a
 * permanent version, so saving is an explicit action. Unsaved text lives only in this
 * state: never in storage or the URL. On a stale-version 409 the draft is kept, the
 * latest version is loaded, and the two are compared field by field.
 */
export function useConsultationDraft({
  appointmentId,
  consultation,
  visitDay,
}: {
  appointmentId: string;
  consultation: Consultation | null;
  visitDay: string | null;
}) {
  const qc = useQueryClient();
  const schema = useMemo(() => makeSchema(visitDay), [visitDay]);
  const [base, setBase] = useState<ConsultationVersion | null>(consultation?.current ?? null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [amendDraft, setAmendDraft] = useState<ConsultationContent | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const form = useForm<FormValues, unknown, ConsultationContent>({
    resolver: zodResolver(schema),
    defaultValues: toForm(consultation?.current ?? null),
  });
  const dx = useFieldArray({ control: form.control, name: "diagnoses" });

  const values = useWatch({ control: form.control }) as FormValues;
  const draft = toContent(values);
  const baseContent = base ? toContent(base) : EMPTY;
  const dirty = !sameContent(draft, baseContent);

  const baseRef = useRef(base);
  const dirtyRef = useRef(dirty);
  const busyRef = useRef(false);
  useEffect(() => {
    baseRef.current = base;
    dirtyRef.current = dirty;
  });

  const status = base?.status ?? null;
  const consultationId = consultation?.id ?? null;

  /* ---- helpers */

  const applyField = (f: ContentField, from: ConsultationContent) => {
    if (f === "diagnoses") {
      dx.replace(toDxForm(from));
      return;
    }
    const v = from[f];
    form.setValue(f, (v ?? "") as string, { shouldDirty: true });
    form.clearErrors(f);
  };

  const adopt = (v: ConsultationVersion) => {
    setBase(v);
    form.reset(toForm(v));
    setConflict(null);
  };

  /** A newer version exists: keep the user's edits, take theirs where the user changed nothing. */
  const startConflict = (theirs: ConsultationVersion, message: string) => {
    const previous = baseRef.current ? toContent(baseRef.current) : null;
    const theirsContent = toContent(theirs);
    const mine = toContent(form.getValues());
    if (previous) {
      for (const f of CONTENT_FIELDS) {
        if (sameField(mine, previous, f) && !sameField(mine, theirsContent, f)) applyField(f, theirsContent);
      }
    }
    const merged = toContent(form.getValues());
    setBase(theirs);
    if (sameContent(merged, theirsContent)) {
      form.reset(toForm(theirs));
      setConflict(null);
      setInfo(`Version ${theirs.version} was saved meanwhile and already says what you wrote.`);
      return;
    }
    setConflict({ theirs, previous, message });
  };

  /** Writes return the record: keep it as the base and in the cache without another audited read. */
  const afterWrite = (saved: Consultation) => {
    adopt(saved.current);
    // Writes return ConsultationPublic (no versions): add the new version to the ones cached.
    const withVersions = (old: ConsultationDetail | null | undefined): ConsultationDetail => {
      const prior = old?.versions ?? [];
      const versions = prior.some((p) => p.version === saved.current.version) ? prior : [...prior, saved.current];
      return { ...saved, versions };
    };
    qc.setQueryData<ConsultationDetail>(clinicalKeys.consultation(saved.id), (old) => withVersions(old));
    qc.setQueryData<ConsultationDetail | null>(clinicalKeys.consultationByAppointment(appointmentId), (old) =>
      withVersions(old),
    );
    void qc.invalidateQueries({ queryKey: clinicalKeys.patientConsultations(saved.patient.id) });
  };

  const reload = (id: string) =>
    qc.fetchQuery({
      queryKey: clinicalKeys.consultation(id),
      queryFn: ({ signal }) => fetchConsultation(id, signal),
      staleTime: 0,
    });

  /* ---- a newer version arrived from a refetch (another tab, another save) */
  const latestVersion = consultation?.current.version ?? null;
  useEffect(() => {
    if (!consultation || busyRef.current) return;
    const b = baseRef.current;
    if (b && consultation.current.version <= b.version) return;
    if (!dirtyRef.current) {
      adopt(consultation.current);
      return;
    }
    startConflict(
      consultation.current,
      `This consultation was saved as version ${consultation.current.version} while you were editing.`,
    );
    // Only a version change matters here; the rest is read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestVersion]);

  /* ---- open */
  const open = async (content: ConsultationContent) => {
    busyRef.current = true;
    setBusy(true);
    setSaveError(null);
    setInfo(null);
    try {
      const created = await openConsultation(appointmentId, content);
      afterWrite(created);
      toast.success("Consultation opened");
    } catch (err) {
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        // Already has one (or we can't tell whether ours went in): load it and compare.
        let existing: Consultation | null | undefined;
        try {
          existing = await qc.fetchQuery({
            queryKey: clinicalKeys.consultationByAppointment(appointmentId),
            queryFn: ({ signal }) => fetchConsultationByAppointment(appointmentId, signal),
            staleTime: 0,
          });
        } catch {
          existing = undefined;
        }
        if (existing === null && err.networkError) {
          setSaveError("Couldn't reach the server. The consultation wasn't opened; try again.");
          return;
        }
        if (existing) {
          if (sameContent(toContent(existing.current), content)) {
            adopt(existing.current);
            toast.success("Consultation opened");
          } else {
            startConflict(existing.current, err.status === 409 ? err.detail : "This appointment already has a consultation.");
          }
          return;
        }
      }
      setSaveError(serverFormError(err, form.setError, FORM_FIELDS));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /* ---- save a version (or an amendment, with a reason). Throws what it can't handle. */
  const persist = async (content: ConsultationContent, changeReason?: string) => {
    const b = baseRef.current;
    if (!consultationId || !b) return;
    busyRef.current = true;
    setBusy(true);
    setSaveError(null);
    setInfo(null);
    try {
      const saved = await saveConsultationVersion(consultationId, {
        ...content,
        based_on_version: b.version,
        ...(changeReason ? { change_reason: changeReason } : {}),
      });
      afterWrite(saved);
      toast.success(
        changeReason ? `Amendment saved as version ${saved.current.version}` : `Saved as version ${saved.current.version}`,
      );
    } catch (err) {
      if (isNothingToChange(err)) {
        const fresh = await reload(consultationId).catch(() => null);
        if (fresh) adopt(fresh.current);
        else form.reset(toForm(content));
        toast("Nothing to change: the consultation already says this");
        return;
      }
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        const fresh = await reload(consultationId).catch(() => null);
        if (!fresh) throw err;
        if (err.networkError) {
          if (fresh.current.version > b.version && sameContent(toContent(fresh.current), content)) {
            adopt(fresh.current);
            toast.success(`Saved as version ${fresh.current.version}`);
            return;
          }
          if (fresh.current.version === b.version) {
            // It didn't go in: safe to save again.
            throw new ApiError({ status: 0, detail: "Couldn't reach the server. Nothing was saved; try again.", networkError: true });
          }
        }
        startConflict(fresh.current, isApiError(err) && err.status === 409 ? err.detail : "The consultation changed while saving.");
        return;
      }
      throw err;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const submitValid = async (content: ConsultationContent) => {
    if (!consultationId) {
      await open(content);
      return;
    }
    if (status === "signed") {
      if (content.diagnoses.length === 0) {
        form.setError("diagnoses", { message: "An amended consultation needs at least one diagnosis." });
        return;
      }
      setAmendDraft(content);
      return;
    }
    try {
      await persist(content);
    } catch (err) {
      setSaveError(serverFormError(err, form.setError, FORM_FIELDS));
    }
  };

  const saveAmendment = async (reason: string) => {
    if (!amendDraft) return;
    try {
      await persist(amendDraft, reason);
    } catch (err) {
      applyServerErrors(err, form.setError, FORM_FIELDS);
      throw err;
    }
  };

  const sign = async () => {
    const b = baseRef.current;
    if (!consultationId || !b) return;
    busyRef.current = true;
    try {
      const signed = await signConsultation(consultationId, b.version);
      afterWrite(signed);
      toast.success("Consultation signed");
    } catch (err) {
      if (isApiError(err) && (err.status === 409 || err.networkError)) {
        const fresh = await reload(consultationId).catch(() => null);
        if (fresh) {
          adopt(fresh.current);
          if (err.networkError && fresh.current.status === "signed") {
            toast.success("Consultation signed");
            return;
          }
        }
      }
      throw err;
    } finally {
      busyRef.current = false;
    }
  };

  return {
    form,
    dx,
    draft,
    base,
    baseContent,
    dirty,
    status,
    consultationId,
    busy,
    saveError,
    info,
    dismissInfo: () => setInfo(null),
    conflict,
    hideConflict: () => setConflict(null),
    useTheirs: (f: ContentField) => conflict && applyField(f, toContent(conflict.theirs)),
    adopt,
    amendDraft,
    closeAmendment: () => setAmendDraft(null),
    saveAmendment,
    submitValid,
    sign,
  };
}
