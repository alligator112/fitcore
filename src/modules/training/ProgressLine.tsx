import { useState } from 'react';
import { formatNumber } from '@/core/calc/units';

const dm = (d: string) => `${Number(d.slice(8))}.${d.slice(5, 7)}`;

/**
 * Линия прогресса одного показателя (расчётный 1ПМ, повторы…) по тренировкам.
 * Одна серия → без легенды, заголовок карточки её называет. Линия 2px, маркеры 8px,
 * подсказка при наведении, таблица для доступности.
 */
export function ProgressLine({
  points,
  unit,
  label,
  emptyText = 'График появится после второй тренировки с этим упражнением.',
}: {
  points: { date: string; value: number }[];
  unit: string;
  label: string;
  emptyText?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted small">{emptyText}</p>;
  const W = 336;
  const H = 160;
  const pad = { l: 34, r: 10, t: 14, b: 22 };
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || max * 0.1 || 1;
  const lo = min - span * 0.15;
  const hi = max + span * 0.15;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const active = hover !== null ? points[hover]! : null;
  const ticks = [lo + (hi - lo) * 0.2, lo + (hi - lo) * 0.8];

  return (
    <div className="week-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="3 4" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="chart-label">
              {formatNumber(t)}
            </text>
          </g>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeWidth={1} />}
        <path d={path} fill="none" stroke="var(--chart-bar)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 4} fill="var(--chart-bar)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        <text x={x(0)} y={H - 6} textAnchor="start" className="chart-label">
          {dm(points[0]!.date)}
        </text>
        <text x={x(points.length - 1)} y={H - 6} textAnchor="end" className="chart-label">
          {dm(points.at(-1)!.date)}
        </text>
        {points.map((p, i) => {
          const w = (W - pad.l - pad.r) / points.length;
          return (
            <rect
              key={`hit-${i}`}
              x={x(i) - w / 2}
              y={0}
              width={w}
              height={H}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={`${dm(p.date)}: ${formatNumber(p.value, 1)} ${unit}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              style={{ outline: 'none' }}
            />
          );
        })}
      </svg>
      {active && (
        <div className="chart-tip" role="status" style={{ left: `${(x(hover!) / W) * 100}%` }}>
          <strong>{dm(active.date)}</strong>
          <span>
            {formatNumber(active.value, 1)} {unit}
          </span>
        </div>
      )}
      <details className="details">
        <summary>Показать таблицей</summary>
        <table className="table">
          <tbody>
            {points.map((p, i) => (
              <tr key={i}>
                <td>{dm(p.date)}</td>
                <td className="num">
                  {formatNumber(p.value, 1)} {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
