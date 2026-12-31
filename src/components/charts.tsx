// Small charts drawn as plain HTML and SVG. They are part of the server-rendered page (visible without
// JavaScript and to search engines) and replace a 380 KB chart library that three pages had to download.
import { useState } from "react";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Round axis values that cover min..max, about four steps. */
export function axisTicks(min: number, max: number, steps = 4): number[] {
  const span = max - min || 1, raw = span / steps, power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const first = Math.floor(min / step), last = Math.ceil(max / step);
  return Array.from({ length: Math.max(1, last - first) + 1 }, (_, i) => (first + i) * step);
}

function Grid({ ticks, format }: { ticks: number[]; format: (n: number) => string }) {
  const lo = ticks[0]!, hi = ticks[ticks.length - 1]!;
  return <>{ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${((t - lo) / (hi - lo)) * 100}%` }}><span className="absolute -left-2 -translate-x-full -translate-y-1/2 whitespace-nowrap text-xs text-muted-foreground">{format(t)}</span></div>)}</>;
}

export type BarSeries = { name: string; color: string; values: (number | null)[] };

/** Twelve months, one to three series. Values are kWh per kWp. */
export function MonthlyBars({ series, label, height = "h-64" }: { series: BarSeries[]; label: string; height?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = axisTicks(0, Math.max(1, ...series.flatMap((s) => s.values.map((v) => v ?? 0)))), top = ticks[ticks.length - 1]!;
  const read = (i: number) => `${MONTHS[i]}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ""}${s.values[i] == null ? "no data" : `${s.values[i]!.toFixed(1)} kWh`}`).join(" · ")}`;
  return <figure role="img" aria-label={label}>
    <div className={`relative ml-10 mr-1 mt-3 ${height}`} onPointerLeave={() => setActive(null)}>
      <Grid ticks={ticks} format={(n) => String(Math.round(n * 10) / 10)} />
      <div className="absolute inset-0 grid grid-cols-12">{MONTHS.map((m, i) => <div key={m} title={read(i)} onPointerEnter={() => setActive(i)} className={`flex items-end justify-center gap-px px-[8%] ${active === i ? "bg-muted" : ""}`}>{series.map((s) => <span key={s.name} className="block w-full rounded-t-md" style={{ height: `${((s.values[i] ?? 0) / top) * 100}%`, background: s.color }} />)}</div>)}</div>
    </div>
    <div className="ml-10 mr-1 mt-2 grid grid-cols-12 text-center text-[11px] text-muted-foreground sm:text-xs" aria-hidden="true">{MONTHS.map((m) => <span key={m}>{m}</span>)}</div>
    <figcaption className="mt-3 flex min-h-5 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{active !== null ? read(active) : series.length > 1 ? series.map((s) => <span key={s.name} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>) : "kWh per kWp in an average month"}</figcaption>
  </figure>;
}

/** Cumulative cash position from year 0 to the end of the analysis. */
export function CashChart({ points, format, axis }: { points: { year: number; value: number }[]; format: (n: number) => string; axis: (n: number) => string }) {
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((p) => p.value), ticks = axisTicks(Math.min(0, ...values), Math.max(0, ...values));
  const lo = ticks[0]!, hi = ticks[ticks.length - 1]!, last = points.length - 1;
  const x = (i: number) => (i / Math.max(1, last)) * 100, y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(p.value).toFixed(2)}`).join("");
  const every = last > 24 ? 5 : last > 12 ? 4 : 2;
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  const point = active === null ? null : points[active];
  return <div role="img" aria-label={`Cumulative cash position: ${format(points[0]!.value)} at the start, ${format(points[last]!.value)} after ${points[last]!.year} years. The yearly figures are in the table below.`}>
    <div className="relative ml-14 mr-2 mt-3 h-56 touch-pan-y" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setActive(null)}>
      <Grid ticks={ticks} format={axis} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <path d={`${line}L100 ${y(0).toFixed(2)}L0 ${y(0).toFixed(2)}Z`} fill="var(--primary)" fillOpacity={0.16} />
        <path d={`M0 ${y(0).toFixed(2)}H100`} stroke="var(--foreground)" strokeOpacity={0.45} vectorEffect="non-scaling-stroke" />
        <path d={line} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {point && <><span className="absolute inset-y-0 w-px bg-foreground/30" style={{ left: `${x(active!)}%` }} /><span className="pointer-events-none absolute -top-2 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-soft" style={active! > last / 2 ? { right: `${100 - x(active!) + 2}%` } : { left: `${x(active!) + 2}%` }}>Year {point.year}: <strong>{format(point.value)}</strong></span></>}
    </div>
    <div className="relative ml-14 mr-2 mt-2 h-5 text-xs text-muted-foreground" aria-hidden="true">{points.map((p, i) => p.year % every === 0 ? <span key={p.year} className="absolute -translate-x-1/2" style={{ left: `${x(i)}%` }}>{p.year}</span> : null)}</div>
  </div>;
}
