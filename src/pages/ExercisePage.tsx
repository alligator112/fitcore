import { Link, useParams } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import { formatNumber } from '@/core/calc/units';
import { Card, PageHeader } from '@/ui/components';
import { EQUIPMENT_LABELS } from '@/modules/profile/labels';
import { LEVEL_LABEL, MUSCLE_LABEL, PATTERN_LABEL, RECORD_LABEL } from '@/modules/training/labels';
import { ProgressLine } from '@/modules/training/ProgressLine';
import { formatSets } from '@/modules/training/format';

const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });

export function ExercisePage() {
  const { id = '' } = useParams();
  const userId = useUserId();
  const data = useDbQuery(() => trainingService.exerciseHistory(userId, id).catch(() => null), [userId, id]);
  const alts = useDbQuery(() => trainingService.alternatives(userId, id).catch(() => []), [userId, id]);

  if (data === null) {
    return (
      <>
        <PageHeader title="Упражнение" />
        <Card>
          <p className="muted">Упражнение не найдено.</p>
        </Card>
      </>
    );
  }
  if (!data) return <PageHeader title="Упражнение" />;
  const { exercise: e, sessions, current } = data;
  const isWeight = e.trackingType === 'weight_reps';
  const points = [...sessions]
    .reverse()
    .map((s) => ({ date: s.date, value: isWeight ? (s.bestE1rm ?? 0) : Math.max(0, ...s.sets.map((x) => x.reps ?? 0)) }))
    .filter((p) => p.value > 0);

  return (
    <>
      <PageHeader title={e.name} subtitle={<Link to="/training" className="link">← Тренировки</Link>} />
      <div className="grid">
        <Card title="Техника" testId="exercise-info">
          <dl className="kv">
            <dt>Мышцы</dt>
            <dd>
              <strong>{MUSCLE_LABEL[e.primaryMuscle]}</strong>
              {e.secondaryMuscles.length > 0 && `, ${e.secondaryMuscles.map((m) => MUSCLE_LABEL[m]?.toLowerCase()).join(', ')}`}
            </dd>
            <dt>Оборудование</dt>
            <dd>{EQUIPMENT_LABELS[e.equipment]}</dd>
            <dt>Движение</dt>
            <dd>{PATTERN_LABEL[e.movementPattern]}</dd>
            <dt>Уровень</dt>
            <dd>{LEVEL_LABEL[e.difficulty]}</dd>
          </dl>
          {e.instructions && <p className="instructions">{e.instructions}</p>}
        </Card>

        <Card title="Рекорды" testId="exercise-records">
          {Object.keys(current).length ? (
            <dl className="stats">
              {(['max_weight', 'e1rm', 'max_reps', 'max_volume_session'] as const)
                .filter((k) => current[k])
                .map((k) => (
                  <div key={k}>
                    <dt>{RECORD_LABEL[k]}</dt>
                    <dd>
                      {formatNumber(current[k]!.value, 1)} {k === 'max_reps' ? 'повт.' : 'кг'}
                    </dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p className="muted">Ещё нет выполненных подходов.</p>
          )}
        </Card>

        <Card title={isWeight ? 'Расчётный 1ПМ по тренировкам' : 'Лучший подход по тренировкам'} className="span-2" testId="exercise-chart">
          <ProgressLine points={points} unit={isWeight ? 'кг' : 'повт.'} label={isWeight ? 'Расчётный максимум по тренировкам' : 'Максимум повторов по тренировкам'} />
        </Card>

        <Card title="История" className="span-2" testId="exercise-history">
          {sessions.length ? (
            <ul className="entries">
              {sessions.map((s) => (
                <li key={s.sessionId}>
                  <Link to={`/training/workout/${s.sessionId}`} className="entry">
                    <span className="entry-name">{fmtDate(s.date)}</span>
                    <span className="entry-grams muted">{formatSets(s.sets, e.trackingType)}</span>
                    <span className="entry-kcal">{s.bestE1rm ? `1ПМ ≈ ${formatNumber(s.bestE1rm, 1)}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Вы ещё не делали это упражнение.</p>
          )}
        </Card>

        {alts && alts.length > 0 && (
          <Card title="Аналоги" className="span-2">
            <div className="chips">
              {alts.map((a) => (
                <Link key={a.id} to={`/training/exercise/${a.id}`} className="chip">
                  {a.name}
                </Link>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
