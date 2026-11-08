import { useEffect, useRef, useState } from 'react';
import { analyticsService } from '@/app/services';
import { useDbQuery } from '@/app/useDbQuery';
import { formatNumber } from '@/core/calc/units';
import { addDays, startOfWeek } from '@/core/time/dates';
import { Card } from '@/ui/components';
import { RECORD_LABEL } from '../training/labels';
import { InsightsList } from './InsightCard';

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });

/** Недельный отчёт: тренировки, питание, вес, рекорды, самочувствие и главные рекомендации. */
export function WeeklyReport({ userId, today }: { userId: string; today: string }) {
  // В понедельник текущая неделя ещё пуста, поэтому показываем итоги прошлой; в остальные дни — текущую.
  const isMonday = startOfWeek(today) === today;
  const [offset, setOffsetRaw] = useState(isMonday ? 1 : 0); // 1 — прошлая неделя, 0 — текущая
  const chosen = useRef(false);
  const setOffset = (fn: (o: number) => number) => {
    chosen.current = true;
    setOffsetRaw(fn);
  };
  const weekStart = addDays(startOfWeek(today), -7 * offset);
  // подготовка (запись сводок) — один раз при смене недели; сам отчёт — только чтение
  useEffect(() => {
    void analyticsService.prepareWeek(userId, weekStart).catch((e) => console.error('[report]', e));
  }, [userId, weekStart]);
  const r = useDbQuery(() => analyticsService.weeklyReport(userId, weekStart, { refresh: false }), [userId, weekStart]);
  // прошлой недели в приложении ещё не было (новый пользователь) — сразу к текущей
  useEffect(() => {
    if (isMonday && offset === 1 && !chosen.current && r?.daysTracked === 0) setOffsetRaw(0);
  }, [isMonday, offset, r?.daysTracked]);

  return (
    <div className="grid">
      <Card className="span-2" testId="weekly-report">
        <div className="date-nav" role="group" aria-label="Неделя отчёта">
          <button type="button" className="icon-btn" aria-label="Предыдущая неделя" onClick={() => setOffset((o) => o + 1)}>
            ‹
          </button>
          <span className="date-label" data-testid="report-week">
            {fmt(weekStart)} — {fmt(addDays(weekStart, 6))}
          </span>
          <button type="button" className="icon-btn" aria-label="Следующая неделя" onClick={() => setOffset((o) => Math.max(0, o - 1))} disabled={offset === 0}>
            ›
          </button>
          {offset === 0 && <span className="muted small">неделя ещё идёт</span>}
        </div>

        {!r ? (
          <p className="muted">Собираем отчёт…</p>
        ) : r.daysTracked === 0 ? (
          <p className="muted">{offset === 0 ? 'На этой неделе записей пока нет.' : 'За эту неделю записей нет.'}</p>
        ) : (
          <div className="report">
            <section>
              <h3 className="report-h">Тренировки</h3>
              <p className="report-big" data-testid="report-workouts">
                {r.workouts}
                {r.plan ? <span className="muted"> из {r.plan}</span> : null}
              </p>
              <p className="muted small">
                Подходов: {r.workingSets} · объём {formatNumber(r.volumeKg)} кг
                {r.prevVolumeKg > 0 && ` (${r.volumeKg >= r.prevVolumeKg ? '+' : '−'}${formatNumber(Math.abs(Math.round(((r.volumeKg - r.prevVolumeKg) / r.prevVolumeKg) * 100)))}% к прошлой неделе)`}
              </p>
            </section>
            <section>
              <h3 className="report-h">Питание</h3>
              <p className="report-big" data-testid="report-kcal">
                {r.avgKcal !== null ? `${formatNumber(r.avgKcal)} ккал` : '—'}
                {r.avgTargetKcal ? <span className="muted"> / {formatNumber(r.avgTargetKcal)}</span> : null}
              </p>
              <p className="muted small">
                Белок {r.avgProteinG ?? '—'}
                {r.avgTargetProteinG ? ` / ${r.avgTargetProteinG}` : ''} г · дней с записями: {r.loggedDays} из 7
              </p>
            </section>
            <section>
              <h3 className="report-h">Вес (тренд)</h3>
              <p className="report-big">{r.weightEnd !== null ? `${formatNumber(r.weightEnd, 1)} кг` : '—'}</p>
              <p className="muted small">{r.weightChange !== null ? `${r.weightChange > 0 ? '+' : r.weightChange < 0 ? '−' : ''}${formatNumber(Math.abs(r.weightChange), 2)} кг за неделю` : 'Мало взвешиваний'}</p>
            </section>
            <section>
              <h3 className="report-h">Самочувствие</h3>
              <p className="report-big">{r.avgSleep !== null ? `${formatNumber(r.avgSleep, 1)} ч сна` : '—'}</p>
              <p className="muted small">{r.avgEnergy !== null ? `Энергия в среднем ${formatNumber(r.avgEnergy, 1)} из 5` : 'Нет отметок'}</p>
            </section>
          </div>
        )}
        {r && r.records.length > 0 && (
          <div className="report-records" data-testid="report-records">
            <h3 className="report-h">Рекорды недели</h3>
            <ul className="log">
              {r.records.map((x, i) => (
                <li key={i}>
                  <strong>{x.exerciseName}</strong> — {RECORD_LABEL[x.recordType]?.toLowerCase()}: {formatNumber(x.value, 1)}
                  {x.recordType === 'max_reps' ? '' : ' кг'} <span className="muted">(было {formatNumber(x.previous, 1)})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card className="span-2" title="Все рекомендации" testId="all-insights">
        <InsightsList userId={userId} />
      </Card>
    </div>
  );
}
