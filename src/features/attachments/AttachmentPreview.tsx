"use client";

import { useEffect, useState } from "react";
import { downloadFile, request } from "@/api/client";
import type { Attachment } from "@/api/types";
import { Button, Dialog, ErrorNotice, LoadingBlock } from "@/components/ui";
import Box from "@mui/material/Box";
import DownloadRounded from "@mui/icons-material/DownloadRounded";

/** The only types shown in the app. Anything else (an HTML blob would run in our origin) is download-only. */
const SHOWN = new Set(["application/pdf", "image/jpeg", "image/png"]);

/**
 * Shows an attachment in the app (guide 3.2): fetched with the token, then shown from a
 * `blob:` URL in an <img> or <iframe>, never as markup. The URL is revoked on close.
 */
export function AttachmentPreview({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const [state, setState] = useState<{ url: string; type: string } | { error: unknown } | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadFile(`/attachments/${attachment.id}/file`, {}, attachment.filename);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    const ctrl = new AbortController();
    let url: string | null = null;
    request<Response>("GET", `/attachments/${attachment.id}/file`, { raw: true, signal: ctrl.signal })
      .then((res) => res.blob())
      .then((blob) => {
        const type = blob.type.split(";")[0].trim().toLowerCase();
        if (!SHOWN.has(type)) throw new Error("This file can't be shown here. Download it instead.");
        url = URL.createObjectURL(new Blob([blob], { type }));
        setState({ url, type });
      })
      .catch((err) => {
        if ((err as Error)?.name !== "AbortError") setState({ error: err });
      });
    return () => {
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachment.id]);

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      title={attachment.title}
      description={attachment.filename}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="secondary"
            icon={<DownloadRounded sx={{ fontSize: 18 }} />}
            loading={downloading}
            onClick={() => void download()}
          >
            Download
          </Button>
        </>
      }
    >
      {downloadError ? <ErrorNotice error={downloadError} compact sx={{ mb: 2 }} /> : null}
      {!state ? (
        <LoadingBlock label="Opening the file" />
      ) : "error" in state ? (
        <ErrorNotice error={state.error} />
      ) : state.type === "application/pdf" ? (
        <Box component="iframe" src={state.url} title={attachment.title} sx={{ width: "100%", height: "70vh", border: 1, borderColor: "divider", borderRadius: 1 }} />
      ) : (
        <Box
          component="img"
          src={state.url}
          alt={attachment.title}
          sx={{ display: "block", maxWidth: "100%", maxHeight: "70vh", mx: "auto", borderRadius: 1 }}
        />
      )}
    </Dialog>
  );
}
