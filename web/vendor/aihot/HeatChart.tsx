// Adapted from AIHOT HeatChart (MIT). The original curve geometry, wash, axes and
// nearest-point interaction are retained; bins describe this report's recorded events.
import { useEffect, useId, useMemo, useState } from "react";
import { areaPath, curvePath, type Pt } from "./curve.js";
import { IconArrowUpRight } from "./icons.js";

export interface HeatPoint { time: number; start: number; end: number; count: number }
const clock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hour12: false });
export const eventTime = (time: number) => clock.format(new Date(time));
function niceStep(max: number): number {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  return ([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw) || 1;
}


export function HeatChart({ points, onInspect, paused }: { points: HeatPoint[]; onInspect(point: HeatPoint): void; paused: boolean }) {
  const wash = `activity${useId().replace(/[^\w-]/g, "")}`;
  const [active, setActive] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => { setActive(null); setPinned(false); }, [points]);
  const series = useMemo(() => points.map(p => ({ t: p.time, p })), [points]);
  const geometry = useMemo(() => {
    const seen = series.filter((s) => s.p);
    if (seen.length < 3) return null;

    const last = seen[seen.length - 1]!;
    const peak = seen.reduce((a, b) => (b.p!.count > a.p!.count ? b : a));

    const step = niceStep(peak.p!.count);
    const top = Math.max(step, Math.ceil(peak.p!.count / step) * step);
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
    const t0 = series[0]!.t;
    const t1 = series[series.length - 1]!.t;
    const span = Math.max(1, t1 - t0);
    // Both axes in percent of the plot box: the SVG stretches to it, the labels and dots sit on it.
    const x = (t: number) => ((t - t0) / span) * 100;
    const y = (v: number) => (1 - v / top) * 100;

    // Runs of consecutive recorded bins become separate curve and wash pieces.
    const runs: Pt[][] = [];
    let run: Pt[] = [];
    for (const s of series) {
      if (s.p) run.push([x(s.t), y(s.p.count)]);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    const line = runs.map(curvePath).join("");
    const area = runs.map((r) => areaPath(r, 100)).join("");
    return { seen, last, peak, ticks, x, y, line, area, labels: [...new Set([0, 1, 2, 3, 4].map(i => Math.round(i * (seen.length - 1) / 4)))].map(i => seen[i]!) };
  }, [series]);

  if (!geometry) return <div className="empty">当前记录不足以绘制时间分布</div>;
  const { seen, last, peak, ticks, x, y, line, area, labels } = geometry;
  const cur = active !== null ? seen[active] ?? null : null;
  const chosen = cur ?? peak;
  const pick = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * 100;
    let best = 0;
    seen.forEach((s, i) => {
      if (Math.abs(x(s.t) - px) < Math.abs(x(seen[best]!.t) - px)) best = i;
    });
    setActive(best);
    return best;
  };
  const at = (s: { t: number; p: HeatPoint | null }) => ({ left: `${x(s.t)}%`, top: `${y(s.p!.count)}%` });

  return <div className="activity-chart">
    <div className="activity-readout">
      <div><span className="muted">{cur ? "所选区间" : "峰值区间"}</span><strong>{chosen.p!.count.toLocaleString()}<small>条记录</small></strong><span className="activity-time">{eventTime(chosen.p!.start)} — {eventTime(chosen.p!.end - 1)}</span></div>
      <button className="text-link" data-start={chosen.p!.start} data-end={chosen.p!.end} disabled={!chosen.p!.count} onClick={() => onInspect(chosen.p!)}>查看区间 <IconArrowUpRight size={12} /></button>
    </div>
    <div className="activity-plot-wrap">
      {ticks.map(v => <span key={v} className="activity-y" style={{top:`${y(v)}%`}} aria-hidden="true">{v}</span>)}
      <div className="activity-plot" role="img" aria-label={`归档记录时间分布，峰值 ${peak.p!.count} 条；左右键选择区间，Enter 查看记录`} tabIndex={0}
        onKeyDown={e => {
          if (e.key === "ArrowRight") setActive(a => Math.min(seen.length-1, a===null ? 0 : a+1));
          else if (e.key === "ArrowLeft") setActive(a => Math.max(0, a===null ? seen.length-1 : a-1));
          else if (e.key === "Escape") { setActive(null); setPinned(false); e.preventDefault(); return; }
          else if (e.key === "Enter") { if (chosen.p!.count) onInspect(chosen.p!); e.preventDefault(); return; }
          else return;
          setPinned(true); e.preventDefault();
        }}
        onPointerMove={e => { if (!pinned) pick(e.clientX,e.currentTarget.getBoundingClientRect()); }}
        onPointerDown={e => { pick(e.clientX,e.currentTarget.getBoundingClientRect()); setPinned(true); }}
        onPointerLeave={e => { if (e.pointerType === "mouse" && !pinned) setActive(null); }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="activity-grid" aria-hidden="true">{ticks.map(v => <line key={v} x1="0" x2="100" y1={y(v)} y2={y(v)} stroke={v===0 ? "var(--line-strong)":"var(--line-soft)"} vectorEffect="non-scaling-stroke" />)}</svg>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={`activity-line ${paused ? "still" : ""}`} aria-hidden="true">
          <defs><linearGradient id={wash} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.2" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
          <path d={area} fill={`url(#${wash})`} /><path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {cur ? <><span className="activity-crosshair" style={{left:`${x(cur.t)}%`}} /><span className="activity-point" style={at(cur)} /></> : <span className="activity-point last" style={at(last)} />}
        {cur && <div className="activity-tooltip" style={x(cur.t)>55 ? {right:`calc(${100-x(cur.t)}% + 10px)`}:{left:`calc(${x(cur.t)}% + 10px)`}}><div>{eventTime(cur.p!.start)}</div><strong>{cur.p!.count} 条归档记录</strong></div>}
      </div>
    </div>
    <div className="activity-axis" aria-hidden="true">{labels.map(({t}) => <span key={t} style={{left:`${x(t)}%`,transform:x(t)<6 ? "none":x(t)>94 ? "translateX(-100%)":"translateX(-50%)"}}>{eventTime(t)}</span>)}</div>
    <div className="activity-hint">按记录时间分布 · 移动指针查看，点击固定区间</div>
  </div>;
}
