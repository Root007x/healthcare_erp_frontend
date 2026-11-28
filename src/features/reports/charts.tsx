"use client";

import { useCallback, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { config } from "@/config";
import { cn } from "@/lib/cn";
import { useMeasuredWidth } from "@/lib/hooks";

/**
 * Hand-built SVG charts for reports. The viewBox is kept equal to the measured pixel width,
 * so text never scales and marks stay crisp at any width. The visible table next to each
 * chart is the source of truth; charts are role="img" with a summary label, and arrow keys
 * step through values for keyboard users (announced in a live region). No animation.
 */

export interface ChartDatum {
  key: string;
  /** Full label for the tooltip, e.g. "Mon 3 Nov 2026" or a doctor's name. */
  label: string;
  /** Short label for an axis, e.g. "3 Nov". Defaults to `label`. */
  axisLabel?: string;
  value: number;
  /** The value as people read it, e.g. "৳1,250.00" or "14". */
  display: string;
}

/* ----------------------------------------------------------------- helpers */

function niceStep(range: number, count: number, integer: boolean) {
  const raw = range / Math.max(1, count);
  if (raw <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  return integer ? Math.max(1, Math.round(step)) : step;
}

function niceDomain(values: number[], integer: boolean, count = 4) {
  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  if (min === max) max = min + (integer ? 4 : 1);
  const step = niceStep(max - min, count, integer);
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(Number(t.toPrecision(12)));
  return { min, max, ticks };
}

const fullFmt = new Intl.NumberFormat(config.locale, { maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat(config.locale, { notation: "compact", maximumFractionDigits: 1 });

/** Full figures under 10,000, compact on an axis that reaches it; one style per axis. */
function tickFormatter(ticks: number[]) {
  const compact = ticks.some((t) => Math.abs(t) >= 10_000);
  return (t: number) => (compact ? compactFmt.format(t) : fullFmt.format(t));
}

/** A bar path square at the baseline with a rounded data end (4px). */
function columnPath(x: number, w: number, yBase: number, yEnd: number) {
  const h = Math.abs(yBase - yEnd);
  if (h < 0.5) return "";
  const r = Math.min(4, w / 2, h);
  if (yEnd < yBase) {
    return `M${x},${yBase}V${yEnd + r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd + r}V${yBase}Z`;
  }
  return `M${x},${yBase}V${yEnd - r}Q${x},${yEnd} ${x + r},${yEnd}H${x + w - r}Q${x + w},${yEnd} ${x + w},${yEnd - r}V${yBase}Z`;
}

function barPath(xBase: number, xEnd: number, y: number, h: number) {
  const w = xEnd - xBase;
  if (w < 0.5) return "";
  const r = Math.min(4, h / 2, w);
  return `M${xBase},${y}H${xEnd - r}Q${xEnd},${y} ${xEnd},${y + r}V${y + h - r}Q${xEnd},${y + h} ${xEnd - r},${y + h}H${xBase}Z`;
}

function truncate(text: string, maxChars: number) {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

/** Shared keyboard stepping + live announcement for one chart. */
function useActive(count: number) {
  const [active, setActive] = useState<number | null>(null);
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (count === 0) return;
      const keys: Record<string, (i: number) => number> = {
        ArrowRight: (i) => Math.min(count - 1, i + 1),
        ArrowDown: (i) => Math.min(count - 1, i + 1),
        ArrowLeft: (i) => Math.max(0, i - 1),
        ArrowUp: (i) => Math.max(0, i - 1),
        Home: () => 0,
        End: () => count - 1,
      };
      const f = keys[e.key];
      if (!f) return;
      e.preventDefault();
      setActive((i) => (i === null ? 0 : f(i)));
    },
    [count],
  );
  return { active, setActive, onKeyDown };
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const w = 180;
  const left = Math.max(0, Math.min(width - w, x - w / 2));
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 rounded-md border border-rule bg-surface px-2.5 py-1.5 text-sm shadow-pop"
      style={{ left, width: w }}
      aria-hidden
    >
      {children}
    </div>
  );
}

function ChartFrame({
  title,
  summary,
  announce,
  children,
  className,
}: {
  title: string;
  summary?: string;
  announce: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure className={cn("min-w-0", className)}>
      <figcaption className="mb-2 text-sm font-medium text-ink">
        {title}
        {summary && <span className="block text-xs font-normal text-ink-3">{summary}</span>}
      </figcaption>
      {children}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </figure>
  );
}

const tickText = "fill-ink-3 text-[11px]";
const tabular = { fontVariantNumeric: "tabular-nums" } as const;

/* ----------------------------------------------------------- column chart */

/**
 * One series over days: columns from a zero baseline (negatives grow downward). The
 * largest value is labelled on its cap; the rest live on the axis, tooltip and table.
 */
export function ColumnChart({
  title,
  summary,
  data,
  seriesName,
  integer = false,
  negativeAlert = false,
  height = 200,
}: {
  title: string;
  summary?: string;
  data: ChartDatum[];
  seriesName: string;
  integer?: boolean;
  negativeAlert?: boolean;
  height?: number;
}) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>();
  const { active, setActive, onKeyDown } = useActive(data.length);
  const titleId = useId();

  const { min, max, ticks } = niceDomain(
    data.map((d) => d.value),
    integer,
  );
  const fmtTick = tickFormatter(ticks);
  const left = Math.max(32, Math.max(...ticks.map((t) => fmtTick(t).length)) * 6.5 + 10);
  const right = 8;
  const top = 18;
  const bottom = 24;
  const plotW = Math.max(10, width - left - right);
  const plotH = height - top - bottom;
  const y = (v: number) => top + ((max - v) / (max - min)) * plotH;
  const band = plotW / Math.max(1, data.length);
  const barW = Math.max(1, Math.min(24, band - 2));
  const cx = (i: number) => left + band * (i + 0.5);
  const y0 = y(0);

  const maxLabels = Math.max(2, Math.floor(plotW / 64));
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));
  const peak = data.reduce<number>((best, d, i) => (best < 0 || d.value > data[best].value ? i : best), -1);

  const cur = active !== null ? data[active] : null;
  const announce = cur ? `${cur.label}: ${seriesName} ${cur.display}` : "";

  return (
    <ChartFrame title={title} summary={summary} announce={announce}>
      <div ref={ref} className="relative">
        <svg
          role="img"
          aria-labelledby={titleId}
          tabIndex={0}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block max-w-full rounded-sm focus-visible:outline-2"
          onKeyDown={onKeyDown}
          onFocus={() => setActive((i) => i ?? (data.length ? 0 : null))}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          <title id={titleId}>
            {`${title}. ${data.length} values. Use the arrow keys to read each one; the table lists them all.`}
          </title>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={width - right}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? "stroke-rule-strong" : "stroke-rule"}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" className={tickText} style={tabular}>
                {fmtTick(t)}
              </text>
            </g>
          ))}
          {active !== null && (
            <rect x={left + band * active} y={top} width={band} height={plotH} className="fill-paper-2" />
          )}
          {data.map((d, i) => (
            <path
              key={d.key}
              d={columnPath(cx(i) - barW / 2, barW, y0, y(d.value))}
              className={negativeAlert && d.value < 0 ? "fill-alert" : "fill-scrub"}
            />
          ))}
          {peak >= 0 && data[peak].value > 0 && (
            <text
              x={Math.max(left + 20, Math.min(width - right - 20, cx(peak)))}
              y={y(data[peak].value) - 5}
              textAnchor="middle"
              className="fill-ink-2 text-[11px]"
              style={tabular}
            >
              {data[peak].display}
            </text>
          )}
          {data.map((d, i) =>
            i % labelEvery === 0 ? (
              <text
                key={d.key}
                x={Math.max(left + 18, Math.min(width - right - 18, cx(i)))}
                y={height - 6}
                textAnchor="middle"
                className={tickText}
                style={tabular}
              >
                {d.axisLabel ?? d.label}
              </text>
            ) : null,
          )}
          {data.map((d, i) => (
            <rect
              key={d.key}
              x={left + band * i}
              y={top}
              width={band}
              height={plotH}
              fill="transparent"
              onPointerEnter={() => setActive(i)}
            />
          ))}
        </svg>
        {cur && active !== null && (
          <Tooltip x={cx(active)} width={width}>
            <span className="block font-semibold tabular text-ink">{cur.display}</span>
            <span className="block text-xs text-ink-2">
              {seriesName}, {cur.label}
            </span>
          </Tooltip>
        )}
      </div>
    </ChartFrame>
  );
}

/* ---------------------------------------------------- horizontal bar chart */

/**
 * Ranked horizontal bars, one hue: a name, a bar and its figure per row. Pass the rows
 * already sorted and capped; the table below lists everything.
 */
export function BarListChart({
  title,
  summary,
  data,
  seriesName,
}: {
  title: string;
  summary?: string;
  data: ChartDatum[];
  seriesName: string;
}) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>();
  const { active, setActive, onKeyDown } = useActive(data.length);
  const titleId = useId();

  const rowH = 28;
  const barH = 16;
  const pad = 4;
  const height = data.length * rowH + pad * 2;
  const labelW = Math.min(200, Math.max(90, Math.floor(width * 0.34)));
  const valueW = Math.max(56, Math.max(0, ...data.map((d) => d.display.length)) * 7 + 12);
  const x0 = labelW + 8;
  const plotW = Math.max(10, width - x0 - valueW);
  const maxV = Math.max(0, ...data.map((d) => d.value));
  const x = (v: number) => x0 + (maxV > 0 ? (Math.max(0, v) / maxV) * plotW : 0);
  const maxChars = Math.max(6, Math.floor(labelW / 6.8));

  const cur = active !== null ? data[active] : null;
  const announce = cur ? `${cur.label}: ${seriesName} ${cur.display}` : "";

  return (
    <ChartFrame title={title} summary={summary} announce={announce}>
      <div ref={ref} className="relative">
        <svg
          role="img"
          aria-labelledby={titleId}
          tabIndex={0}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block max-w-full rounded-sm focus-visible:outline-2"
          onKeyDown={onKeyDown}
          onFocus={() => setActive((i) => i ?? (data.length ? 0 : null))}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          <title id={titleId}>
            {`${title}. ${data.length} rows. Use the arrow keys to read each one; the table lists them all.`}
          </title>
          <line
            x1={x0}
            x2={x0}
            y1={pad}
            y2={height - pad}
            className="stroke-rule-strong"
            strokeWidth={1}
            shapeRendering="crispEdges"
          />
          {data.map((d, i) => {
            const rowY = pad + i * rowH;
            const barY = rowY + (rowH - barH) / 2;
            const end = x(d.value);
            return (
              <g key={d.key}>
                {active === i && <rect x={0} y={rowY} width={width} height={rowH} className="fill-paper-2" />}
                <text x={labelW} y={rowY + rowH / 2} dy="0.32em" textAnchor="end" className="fill-ink-2 text-xs">
                  {truncate(d.label, maxChars)}
                </text>
                <path d={barPath(x0, end, barY, barH)} className="fill-scrub" />
                <text x={end + 6} y={rowY + rowH / 2} dy="0.32em" className="fill-ink text-xs" style={tabular}>
                  {d.display}
                </text>
                <rect
                  x={0}
                  y={rowY}
                  width={width}
                  height={rowH}
                  fill="transparent"
                  onPointerEnter={() => setActive(i)}
                />
              </g>
            );
          })}
        </svg>
        {cur && active !== null && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-rule bg-surface px-2.5 py-1.5 text-sm shadow-pop"
            style={{
              left: Math.max(0, Math.min(width - 220, x0)),
              top: pad + (active + 1) * rowH + 2,
              maxWidth: 220,
            }}
            aria-hidden
          >
            <span className="block font-semibold tabular text-ink">{cur.display}</span>
            <span className="block text-xs text-ink-2">
              {seriesName}, {cur.label}
            </span>
          </div>
        )}
      </div>
    </ChartFrame>
  );
}
