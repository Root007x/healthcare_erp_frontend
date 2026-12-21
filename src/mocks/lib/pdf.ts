/**
 * A tiny A4 PDF writer for the mock's printouts (guide 3.14). The real backend draws the
 * hospital's letterhead. This one writes plain lines of text in the standard PDF fonts,
 * which is enough to show what each document holds and to check that the app opens it.
 */

export interface PdfLine {
  /** Left-hand text. */
  text?: string;
  /** Right-aligned text on the same row, in a fixed-width font (amounts). */
  right?: string;
  size?: number;
  bold?: boolean;
  /** A rule across the page under the row. */
  rule?: boolean;
  /** Extra space above the row, in points. */
  gap?: number;
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 50;

/** PDF string literal in Latin-1: escape the delimiters, replace what the fonts lack. */
function pdfString(s: string) {
  const latin = Array.from(s.normalize("NFC"), (c) => (c.charCodeAt(0) <= 0xff ? c : "?")).join("");
  return `(${latin.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

export function pdfDocument(title: string, lines: PdfLine[]): Uint8Array<ArrayBuffer> {
  const pages: string[] = [];
  let ops: string[] = [];
  let y = PAGE_H - MARGIN;
  const flush = () => {
    pages.push(ops.join("\n"));
    ops = [];
    y = PAGE_H - MARGIN;
  };
  for (const line of lines) {
    const size = line.size ?? 10;
    const height = size * 1.45 + (line.gap ?? 0);
    if (y - height < MARGIN) flush();
    y -= height;
    if (line.text) {
      ops.push(`BT /${line.bold ? "F2" : "F1"} ${size} Tf ${MARGIN} ${y.toFixed(1)} Td ${pdfString(line.text)} Tj ET`);
    }
    if (line.right) {
      // Courier is 0.6 em wide for every character, so the right edge is exact.
      const x = PAGE_W - MARGIN - line.right.length * size * 0.6;
      ops.push(`BT /F3 ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfString(line.right)} Tj ET`);
    }
    if (line.rule) {
      ops.push(`0.6 w ${MARGIN} ${(y - 5).toFixed(1)} m ${PAGE_W - MARGIN} ${(y - 5).toFixed(1)} l S`);
      y -= 5;
    }
  }
  flush();

  // Objects: 1 catalog, 2 page tree, 3-5 fonts, 6 info, then a page and its contents each.
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 7 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objects[5] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>";
  objects[6] = `<< /Title ${pdfString(title)} /Producer (Mock API) >>`;
  pages.forEach((content, i) => {
    const id = pageIds[i];
    objects[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objects[id + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  // Every character is Latin-1 by now, so one byte each and the offsets above hold.
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

export function pdfResponse(bytes: Uint8Array<ArrayBuffer>, filename: string) {
  return new Response(bytes, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"` },
  });
}
