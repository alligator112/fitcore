import { useState } from 'react';
import { formatNumber } from '@/core/calc/units';
import type { RangeDay } from './service';

const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const wd = (d: string) => WD[new Date(`${d}T00:00:00Z`).getUTCDay()]!;
const dm = (d: string) => `${Number(d.slice(8))}.${d.slice(5, 7)}`;

/**
 * Калории по дням за неделю: столбец — съедено, риска — норма дня.
 * Одна серия → без легенды (заголовок карточки называет её). Подсказка при наведении/нажатии, таблица для доступности.
 */
export function WeekChart({ days, selected, onSelect }: { days: RangeDay[]; selected: string; onSelect: (d: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 336;
  const H = 150;
  const top = 12;
  const bottom = 22;
  const plotH = H - top - bottom;
  const slot = W / days.length;
  const barW = Math.min(28, slot - 10);
  const max = Math.max(1, ...days.map((d) => Math.max(d.totals.kcal, d.target?.kcal ?? 0))) * 1.08;
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const active = hover !== null ? days[hover] : null;

  return (
    <div className="week-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Калории по дням за неделю" onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={top + plotH} y2={top + plotH} stroke="var(--border)" strokeWidth={1} />
        {days.map((d, i) => {
          const cx = slot * i + slot / 2;
          const h = Math.max(0, top + plotH - y(d.totals.kcal));
          const r = Math.min(4, h / 2);
          const x = cx - barW / 2;
          const yTop = top + plotH - h;
          return (
            <g key={d.date}>
              {/* столбец: скругление только сверху, основание прямое */}
              {h > 0 && (
                <path
                  d={`M${x},${top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${top + plotH} Z`}
                  fill="var(--chart-bar)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {d.target && <line x1={cx - barW / 2 - 3} x2={cx + barW / 2 + 3} y1={y(d.target.kcal)} y2={y(d.target.kcal)} stroke="var(--text)" strokeWidth={2} strokeLinecap="round" opacity={0.55} />}
              <text x={cx} y={H - 6} textAnchor="middle" className={`chart-label ${d.date === selected ? 'is-selected' : ''}`}>
                {wd(d.date)}
              </text>
              {/* зона попадания больше самого столбца */}
              <rect
                x={slot * i}
                y={0}
                width={slot}
                height={H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => onSelect(d.date)}
                tabIndex={0}
                role="button"
                aria-label={`${wd(d.date)} ${dm(d.date)}: ${d.logged ? `${formatNumber(d.totals.kcal)} ккал` : 'нет записей'}${d.target ? `, норма ${formatNumber(d.target.kcal)}` : ''}`}
                style={{ cursor: 'pointer', outline: 'none' }}
              />
            </g>
          );
        })}
      </svg>
      {active && (
        <div className="chart-tip" role="status" style={{ left: `${((hover! + 0.5) / days.length) * 100}%` }}>
          <strong>
            {wd(active.date)}, {dm(active.date)}
          </strong>
          <span>{active.logged ? `${formatNumber(active.totals.kcal)} ккал` : 'нет записей'}</span>
          {active.target && <span className="muted">норма {formatNumber(active.target.kcal)}</span>}
        </div>
      )}
      <p className="chart-key muted small">
        <span className="key-bar" /> съедено <span className="key-line" /> норма
      </p>
      <details className="details">
        <summary>Показать таблицей</summary>
        <table className="table">
          <thead>
            <tr>
              <th>День</th>
              <th className="num">Ккал</th>
              <th className="num">Норма</th>
              <th className="num">Белки</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td>
                  {wd(d.date)} {dm(d.date)}
                </td>
                <td className="num">{d.logged ? formatNumber(d.totals.kcal) : '—'}</td>
                <td className="num muted">{d.target ? formatNumber(d.target.kcal) : '—'}</td>
                <td className="num">{d.logged ? formatNumber(d.totals.proteinG) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
