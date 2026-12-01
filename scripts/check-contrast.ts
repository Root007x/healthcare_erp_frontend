/**
 * WCAG 2.x contrast check for the Material palette in src/theme/tokens.ts.
 * Text needs 4.5:1; a control's boundary or a meaningful mark needs 3:1.
 * Run with `npm run check:contrast` (Node runs this file's types natively). Exits 1 on any failure.
 */
import { tokens } from "../src/theme/tokens.ts";

type Key = keyof typeof tokens;
type Pair = [fg: Key, bg: Key, floor: number, why: string];

const TEXT = 4.5;
const MARK = 3;

const surfaces: Key[] = ["background", "surface", "surfaceContainerLow", "surfaceContainerHigh"];
const containers: Key[] = ["errorContainer", "warningContainer", "infoContainer", "markerContainer"];

const pairs: Pair[] = [
  ...surfaces.flatMap((bg) =>
    (["onSurface", "onSurfaceVariant", "onSurfaceMuted", "primary", "error", "warning", "info"] as Key[]).map(
      (fg): Pair => [fg, bg, TEXT, "text on a surface"],
    ),
  ),
  ["onPrimaryContainer", "primaryContainer", TEXT, "text on the primary container"],
  ["onSurfaceMuted", "primaryContainer", TEXT, "muted text on the primary container"],
  ...containers.flatMap((bg) =>
    (["onSurfaceMuted", "error", "warning", "info"] as Key[]).map((fg): Pair => [fg, bg, TEXT, "text on a tinted fill"]),
  ),
  ["onSurface", "marker", TEXT, "text on the marker"],
  ["onPrimary", "primary", TEXT, "filled primary button"],
  ["onPrimary", "primaryHover", TEXT, "filled primary button, hover"],
  ["onError", "error", TEXT, "filled danger button"],
  ["onError", "errorHover", TEXT, "filled danger button, hover"],
  ["onWarning", "warning", TEXT, "filled warning"],
  ["onInfo", "info", TEXT, "filled info"],
  ["inverseOnSurface", "inverseSurface", TEXT, "snackbar"],
  ["onSurfaceMuted", "surfaceContainerHigh", TEXT, "disabled-with-reason button"],
  ["outline", "background", MARK, "control boundary"],
  ["outline", "surface", MARK, "control boundary"],
  ["outline", "surfaceContainerLow", MARK, "control boundary"],
  ...containers.map((bg): Pair => ["onSurfaceMuted", bg, MARK, "control boundary on a tinted fill"]),
  ["onSurfaceMuted", "primaryContainer", MARK, "control boundary on the primary container"],
  ["markerInk", "background", MARK, "marker status dot"],
  ["markerInk", "surface", MARK, "marker status dot"],
  ["markerInk", "markerContainer", MARK, "marker status dot in a marker row"],
  ["primary", "surface", MARK, "focus ring"],
  ["primary", "background", MARK, "focus ring"],
];

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Not a #RRGGBB colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

let failures = 0;
for (const [fg, bg, floor, why] of pairs) {
  const ratio = contrast(tokens[fg], tokens[bg]);
  const ok = ratio >= floor;
  if (!ok) failures++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${ratio.toFixed(2).padStart(5)} >= ${floor}  ${fg} on ${bg}  (${why})`,
  );
}
console.log(failures ? `\n${failures} pair(s) below their floor.` : `\nAll ${pairs.length} pairs pass.`);
process.exit(failures ? 1 : 0);
