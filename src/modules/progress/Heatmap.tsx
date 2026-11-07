import { useState } from 'react';
import { startOfWeek, addDays } from '@/core/time/dates';
import type { DayMark } from './service';

type Mode = 'all' | 'food' | 'trained';

const WD = ['Пн', '', 'Ср', '', 'Пт', '', 'Вс'];
const dm = (d: string) => `${Number(d.slice(8))}.${d.slice(5, 7)}`;

function score(d: DayMark, mode: Mode): number {
  if (mode === 'food') return d.food ? 4 : 0;
  if (mode === 'trained') return d.trained ? 4 : 0;
  return Number(d.food) + Number(d.trained) + Number(d.checkin) + Number(d.weighed);
}

function describe(d: DayMark): string {
  const parts = [d.food && 'питание', d.trained && 'тренировка', d.checkin && 'самочувствие', d.weighed && 'взвешивание'].filter(Boolean);
  return parts.length ? parts.join(', ') : 'нет отметок';
}

/**
 * Календарь регулярности: недели по столбцам, дни недели по строкам.
 * Последовательная шкала одного оттенка: чем больше отметок за день, тем насыщеннее клетка.
 */
export function Heatmap({ days, today, mode }: { days: DayMark[]; today: string; mode: Mode }) {
  const [hover, setHover] = useState<DayMark | null>(null);
  if (!days.length) return null;
  const start = startOfWeek(days[0]!.date);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weeks: (DayMark | null)[][] = [];
  for (let w = 0; ; w++) {
    const col: (DayMark | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, w * 7 + i);
      col.push(date > today ? null : (byDate.get(date) ?? null));
    }
    weeks.push(col);
    if (addDays(start, w * 7 + 6) >= days.at(-1)!.date) break;
  }
  return (
    <div className="heatmap-wrap">
      <div className="heatmap" role="grid" aria-label="Календарь регулярности">
        <div className="hm-labels" aria-hidden="true">
          {WD.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
        {weeks.map((col, wi) => (
          <div className="hm-col" key={wi} role="row">
            {col.map((d, i) =>
              d ? (
                <span
                  key={d.date}
                  role="gridcell"
                  tabIndex={0}
                  className={`hm-cell lv-${score(d, mode)} ${d.date === today ? 'is-today' : ''}`}
                  aria-label={`${dm(d.date)}: ${describe(d)}`}
                  onMouseEnter={() => setHover(d)}
                  onFocus={() => setHover(d)}
                  onMouseLeave={() => setHover(null)}
                />
              ) : (
                <span key={`e${i}`} className="hm-cell empty" aria-hidden="true" />
              ),
            )}
          </div>
        ))}
      </div>
      <p className="hm-foot muted small" aria-live="polite">
        {hover ? (
          <>
            <strong>{dm(hover.date)}</strong>: {describe(hover)}
          </>
        ) : (
          <span className="hm-legend">
            меньше <span className="hm-cell lv-0" /> <span className="hm-cell lv-1" /> <span className="hm-cell lv-2" /> <span className="hm-cell lv-3" /> <span className="hm-cell lv-4" /> больше
          </span>
        )}
      </p>
    </div>
  );
}

export type HeatmapMode = Mode;
