'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { fmt } from '@/lib/insights';

/** Validated (dataviz validate_palette, light, all pairs): green, ochre, blue. */
export const series = {
  one: '#2a7a52',
  two: '#d4762a',
  three: '#4a78c2',
  /** "Nothing yet" — pending replies, unsent messages. */
  neutral: '#cfd5c6',
  /** Status: critical. Always shipped with a text label. */
  critical: '#a23832',
};

type Tip = { x: number; y: number; text: ReactNode } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div
      className="chart-tip"
      role="status"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.text}
    </div>
  );
}

export type Part = {
  label: string;
  value: number;
  color: string;
  href?: string;
  /** White or near-black label inside the block, by fill luminance. */
  ink?: 'light' | 'dark';
};

/** One whole split into parts: tall segmented bar with a legend. */
export function SegmentedBar({ name, parts }: { name: string; parts: Part[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const [tip, setTip] = useState<Tip>(null);
  if (!total) return <p className="muted chart-empty">Nothing recorded yet.</p>;
  return (
    <div className="chart-block" onMouseLeave={() => setTip(null)}>
      <div
        className="segmented"
        role="img"
        aria-label={`${name}: ${parts
          .map(
            (p) =>
              `${p.label} ${fmt(p.value)} (${Math.round((p.value / total) * 100)}%)`,
          )
          .join(', ')}`}
      >
        {parts
          .filter((p) => p.value > 0)
          .map((p) => {
            const share = p.value / total;
            const pct = `${Math.round(share * 100)}%`;
            const style = {
              flexGrow: p.value,
              background: p.color,
              color: p.ink === 'dark' ? '#17251c' : '#fff',
            };
            const body = share >= 0.08 ? pct : '';
            const hover = (e: React.MouseEvent) => {
              const box = (
                e.currentTarget.closest('.chart-block') as HTMLElement
              ).getBoundingClientRect();
              setTip({
                x: e.clientX - box.left,
                y: e.clientY - box.top,
                text: (
                  <>
                    <strong>{p.label}</strong> {fmt(p.value)} · {pct}
                  </>
                ),
              });
            };
            return p.href ? (
              <Link
                key={p.label}
                href={p.href}
                style={style}
                onMouseMove={hover}
                aria-label={`${p.label}: ${fmt(p.value)} (${pct}). Open list`}
              >
                {body}
              </Link>
            ) : (
              <span key={p.label} style={style} onMouseMove={hover}>
                {body}
              </span>
            );
          })}
      </div>
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i style={{ background: p.color }} aria-hidden="true" />
            {p.href ? (
              <Link href={p.href}>
                {p.label} <b>{fmt(p.value)}</b>
              </Link>
            ) : (
              <span>
                {p.label} <b>{fmt(p.value)}</b>
              </span>
            )}
          </li>
        ))}
      </ul>
      <Tooltip tip={tip} />
    </div>
  );
}

/** Clean axis maximum and ticks (1, 2, 5 × 10ⁿ steps). */
export function niceTicks(max: number, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find((m) => m * mag >= raw)! * mag;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(t);
  return ticks;
}

/** Cumulative line with an area wash, crosshair and tooltip. */
export function LineChart({
  points,
  label,
  formatX,
  tooltip,
}: {
  points: { x: string; y: number }[];
  label: string;
  formatX: (x: string) => string;
  tooltip: (i: number) => ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640,
    H = 220,
    L = 40,
    R = 16,
    T = 12,
    B = 28;
  const ticks = niceTicks(Math.max(...points.map((p) => p.y), 1));
  const top = ticks[ticks.length - 1];
  const x = (i: number) =>
    points.length === 1
      ? L + (W - L - R) / 2
      : L + (i / (points.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.y)}`);
  const area = `${line.join('')}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div className="chart-block" onMouseLeave={() => setHover(null)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - box.left) / box.width) * W;
          const i = Math.round(
            ((px - L) / (W - L - R)) * Math.max(points.length - 1, 0),
          );
          setHover(Math.min(points.length - 1, Math.max(0, i)));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="tick">
              {fmt(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % labelEvery === 0 || i === points.length - 1 ? (
            <text
              key={p.x}
              x={x(i)}
              y={H - 8}
              textAnchor="middle"
              className="tick"
            >
              {formatX(p.x)}
            </text>
          ) : null,
        )}
        <path d={area} fill={series.one} opacity={0.1} />
        <path
          d={line.join('')}
          fill="none"
          stroke={series.one}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={x(points.length - 1)}
          cy={y(points[points.length - 1].y)}
          r={4}
          fill={series.one}
          stroke="#fff"
          strokeWidth={2}
        />
        <text
          x={x(points.length - 1) - 8}
          y={y(points[points.length - 1].y) - 10}
          textAnchor="end"
          className="end-label"
        >
          {fmt(points[points.length - 1].y)}
        </text>
        {hover !== null && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={T}
              y2={H - B}
              className="crosshair"
            />
            <circle
              cx={x(hover)}
              cy={y(points[hover].y)}
              r={5}
              fill={series.one}
              stroke="#fff"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="chart-tip"
          role="status"
          style={{
            left: `${(x(hover) / W) * 100}%`,
            top: 0,
          }}
        >
          {tooltip(hover)}
        </div>
      )}
    </div>
  );
}

export type BarRow = {
  label: string;
  href?: string;
  values: { name: string; value: number; color: string }[];
};

/** Horizontal bars, one group per row; values share one axis. */
export function BarList({ rows, label }: { rows: BarRow[]; label: string }) {
  const [tip, setTip] = useState<Tip>(null);
  const max = Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v.value)));
  return (
    <div
      className="chart-block bar-list"
      role="img"
      aria-label={label}
      onMouseLeave={() => setTip(null)}
    >
      {rows.map((r) => (
        <div className="bar-row" key={r.label}>
          <div className="bar-label">
            {r.href ? <Link href={r.href}>{r.label}</Link> : r.label}
          </div>
          <div className="bar-group">
            {r.values.map((v) => (
              <div
                className="bar-line"
                key={v.name}
                onMouseMove={(e) => {
                  const box = (
                    e.currentTarget.closest('.chart-block') as HTMLElement
                  ).getBoundingClientRect();
                  setTip({
                    x: e.clientX - box.left,
                    y: e.clientY - box.top,
                    text: (
                      <>
                        <strong>{r.label}</strong> · {v.name} {fmt(v.value)}
                      </>
                    ),
                  });
                }}
              >
                {v.value > 0 && (
                  <span
                    className="bar"
                    style={{
                      width: `${(v.value / max) * 100}%`,
                      background: v.color,
                    }}
                  />
                )}
                <span className="bar-value">{fmt(v.value)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <Tooltip tip={tip} />
    </div>
  );
}

/** Vertical columns with an optional capacity tick per column. */
/** Rounded-top column path from `from` up to `to` (SVG y values, to < from). */
function columnPath(
  x0: number,
  w: number,
  from: number,
  to: number,
  round: boolean,
) {
  const h = from - to;
  if (h <= 0) return '';
  if (!round) return `M${x0},${from}V${to}H${x0 + w}V${from}Z`;
  const r = Math.min(4, w / 2, h);
  return `M${x0},${from}V${to + r}Q${x0},${to} ${x0 + r},${to}H${x0 + w - r}Q${x0 + w},${to} ${x0 + w},${to + r}V${from}Z`;
}

/**
 * Columns per table: active people in green, with revoked people stacked
 * on top in red so each table's real and released places read at a glance.
 */
export function ColumnChart({
  columns,
  label,
  href,
}: {
  columns: {
    name: string;
    value: number;
    revoked?: number;
    capacity: number | null;
  }[];
  label: string;
  href?: string;
}) {
  const [tip, setTip] = useState<Tip>(null);
  const W = 640,
    H = 220,
    L = 40,
    R = 8,
    T = 12,
    B = 36;
  const ticks = niceTicks(
    Math.max(
      1,
      ...columns.map((c) =>
        Math.max(c.value + (c.revoked ?? 0), c.capacity ?? 0),
      ),
    ),
  );
  const top = ticks[ticks.length - 1];
  const band = (W - L - R) / Math.max(columns.length, 1);
  const bar = Math.min(24, Math.max(4, band - 2));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const labelEvery = Math.max(1, Math.ceil((columns.length * 34) / (W - L)));
  const revokedTotal = columns.reduce((n, c) => n + (c.revoked ?? 0), 0);
  const anyOver = columns.some(
    (c) => c.capacity !== null && c.value > c.capacity,
  );
  return (
    <div className="chart-block" onMouseLeave={() => setTip(null)}>
      <div className="chart-scroll">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ minWidth: Math.min(1200, columns.length * 8 + 56) }}
          role="img"
          aria-label={`${label}: ${columns
            .map(
              (c) =>
                `${c.name} ${fmt(c.value)} active${c.revoked ? `, ${fmt(c.revoked)} revoked` : ''}`,
            )
            .join('; ')}`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" className="tick">
                {fmt(t)}
              </text>
            </g>
          ))}
          {columns.map((c, i) => {
            const cx = L + band * i + band / 2;
            const x0 = cx - bar / 2;
            const revoked = c.revoked ?? 0;
            const over = c.capacity !== null && c.value > c.capacity;
            const active = columnPath(x0, bar, y(0), y(c.value), !revoked);
            const gap = revoked && c.value ? 1 : 0;
            const red = columnPath(
              x0,
              bar,
              y(c.value) - gap,
              y(c.value + revoked),
              true,
            );
            const mark = (
              <g
                key={c.name}
                onMouseMove={(e) => {
                  const box = (
                    e.currentTarget.closest('.chart-block') as HTMLElement
                  ).getBoundingClientRect();
                  setTip({
                    x: e.clientX - box.left,
                    y: e.clientY - box.top,
                    text: (
                      <>
                        <strong>{c.name}</strong> {fmt(c.value)} active
                        {c.capacity !== null
                          ? ` of ${fmt(c.capacity)} seats${over ? ' · over capacity' : ''}`
                          : ' people'}
                        {revoked > 0 && ` · ${fmt(revoked)} revoked`}
                      </>
                    ),
                  });
                }}
              >
                <rect
                  x={cx - band / 2}
                  y={T}
                  width={band}
                  height={H - T - B}
                  fill="transparent"
                />
                <path d={active} fill={over ? series.two : series.one} />
                {red && <path d={red} fill={series.critical} />}
                {c.capacity !== null && (
                  <line
                    x1={x0 - 2}
                    x2={x0 + bar + 2}
                    y1={y(c.capacity)}
                    y2={y(c.capacity)}
                    className="capacity-tick"
                  />
                )}
                {i % labelEvery === 0 && (
                  <text
                    x={cx}
                    y={H - B + 14}
                    textAnchor="middle"
                    className="tick"
                  >
                    {c.name.replace(/^table\s*/i, '')}
                  </text>
                )}
              </g>
            );
            return href ? (
              <a key={c.name} href={href}>
                {mark}
              </a>
            ) : (
              mark
            );
          })}
        </svg>
      </div>
      <ul className="legend">
        <li>
          <i style={{ background: series.one }} aria-hidden="true" />
          <span>
            Active <b>{fmt(columns.reduce((n, c) => n + c.value, 0))}</b>
          </span>
        </li>
        <li>
          <i style={{ background: series.critical }} aria-hidden="true" />
          <span>
            Revoked <b>{fmt(revokedTotal)}</b>
          </span>
        </li>
        {anyOver && (
          <li>
            <i style={{ background: series.two }} aria-hidden="true" />
            <span>Over capacity</span>
          </li>
        )}
      </ul>
      <Tooltip tip={tip} />
    </div>
  );
}

/** Accessible table view of a chart's numbers. */
export function DataTable({
  head,
  rows,
}: {
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <details className="chart-table">
      <summary>Show as table</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{typeof c === 'number' ? fmt(c) : c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
