import { useState } from 'react';
import { formatNumber } from '@/core/calc/units';
import type { TrendPoint } from '@/core/calc/trend';
import { diffDays } from '@/core/time/dates';

const dm = (d: string) => `${Number(d.slice(8))}.${d.slice(5, 7)}`;

/**
 * Вес: точки — взвешивания, линия — сглаженный тренд (две серии → легенда + подпись у линии),
 * пунктир — целевой вес. Ось X — по датам, чтобы пропуски во взвешиваниях были видны.
 */
export function WeightChart({ points, target }: { points: TrendPoint[]; target: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted small">График появится после второго взвешивания.</p>;
  const W = 360;
  const H = 190;
  const pad = { l: 36, r: 44, t: 14, b: 24 };
  const first = points[0]!.localDate;
  const span = Math.max(1, diffDays(first, points.at(-1)!.localDate));
  const vals = points.flatMap((p) => [p.value, p.trend]).concat(target !== null ? [target] : []);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min || 1;
  const lo = min - range * 0.12;
  const hi = max + range * 0.12;
  const x = (d: string) => pad.l + (diffDays(first, d) / span) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const trendPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.localDate).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' ');
  const ticks = [lo + (hi - lo) * 0.25, lo + (hi - lo) * 0.75];
  const active = hover !== null ? points[hover]! : null;
  const last = points.at(-1)!;

  return (
    <div className="week-chart wide-chart">
      <p className="chart-key muted small">
        <span className="key-dot" /> взвешивания <span className="key-line trend" /> тренд
        {target !== null && (
          <>
            <span className="key-dash" /> цель
          </>
        )}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Вес и сглаженный тренд" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="3 4" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="chart-label">
              {formatNumber(t, 1)}
            </text>
          </g>
        ))}
        {target !== null && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} stroke="var(--text)" strokeOpacity={0.5} strokeDasharray="6 5" strokeWidth={1.5} />
            <text x={W - pad.r + 4} y={y(target) + 4} className="chart-label">
              цель
            </text>
          </g>
        )}
        {hover !== null && <line x1={x(active!.localDate)} x2={x(active!.localDate)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeWidth={1} />}
        {points.map((p, i) => (
          <circle key={p.localDate} cx={x(p.localDate)} cy={y(p.value)} r={hover === i ? 5 : 4} fill="var(--muted)" fillOpacity={0.55} stroke="var(--surface)" strokeWidth={1.5} />
        ))}
        <path d={trendPath} fill="none" stroke="var(--chart-bar)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        <text x={x(last.localDate) + 6} y={y(last.trend) + 4} className="chart-label strong-label">
          тренд
        </text>
        <text x={pad.l} y={H - 6} className="chart-label">
          {dm(first)}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className="chart-label">
          {dm(last.localDate)}
        </text>
        {points.map((p, i) => {
          const prev = i ? x(points[i - 1]!.localDate) : pad.l;
          const next = i < points.length - 1 ? x(points[i + 1]!.localDate) : W - pad.r;
          const cx = x(p.localDate);
          return (
            <rect
              key={`hit-${p.localDate}`}
              x={(prev + cx) / 2}
              y={0}
              width={Math.max(4, (next - prev) / 2)}
              height={H}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={`${dm(p.localDate)}: ${formatNumber(p.value, 1)} кг, тренд ${formatNumber(p.trend, 1)}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              style={{ outline: 'none' }}
            />
          );
        })}
      </svg>
      {active && (
        <div className="chart-tip" role="status" style={{ left: `${(x(active.localDate) / W) * 100}%` }}>
          <strong>{dm(active.localDate)}</strong>
          <span>{formatNumber(active.value, 1)} кг</span>
          <span className="muted">тренд {formatNumber(active.trend, 1)}</span>
        </div>
      )}
      <details className="details">
        <summary>Показать таблицей</summary>
        <table className="table" data-testid="weight-table">
          <thead>
            <tr>
              <th>Дата</th>
              <th className="num">Вес</th>
              <th className="num">Тренд</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.localDate}>
                <td>{dm(p.localDate)}</td>
                <td className="num">{formatNumber(p.value, 1)}</td>
                <td className="num muted">{formatNumber(p.trend, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
