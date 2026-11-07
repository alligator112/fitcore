import { Link, useNavigate } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { programService, trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import type { Program } from '@/core/db/schemas';
import { Button, Card } from '@/ui/components';
import { LEVEL_LABEL } from '../labels';
import { LOCATION_LABEL, pluralDays } from '../../profile/labels';

export const PROGRAM_GOAL_LABEL: Record<string, string> = {
  strength: 'Сила',
  hypertrophy: 'Масса',
  fat_loss: 'Похудение',
  general: 'Общая форма',
  powerlifting: 'Пауэрлифтинг',
};

export function weeksLabel(n: number | null): string {
  if (n === null) return 'без срока';
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} неделя`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} недели`;
  return `${n} недель`;
}

/** Строка характеристик программы: уровень · цель · дней · недель · место. */
export function ProgramMeta({ p }: { p: Program }) {
  return (
    <span className="program-meta">
      <span className={`level-pill level-${p.level}`}>{LEVEL_LABEL[p.level]}</span>
      <span>{PROGRAM_GOAL_LABEL[p.goal]}</span>
      <span>{pluralDays(p.daysPerWeek)}/нед</span>
      <span>{weeksLabel(p.durationWeeks)}</span>
      {p.location !== 'gym' && <span>{LOCATION_LABEL[p.location]}</span>}
    </span>
  );
}

function ProgramRow({ p }: { p: Program }) {
  return (
    <li>
      <Link to={`/training/program/${p.id}`} className="program-row">
        <span className="program-name">
          {p.name}
          {p.ownerUserId && <span className="badge">моя</span>}
        </span>
        <ProgramMeta p={p} />
      </Link>
    </li>
  );
}

/** Программа на сегодня: какой день, какая неделя, кнопка старта. Используется в «Сегодня» и в журнале. */
export function ProgramTodayCard({ compact = false }: { compact?: boolean }) {
  const userId = useUserId();
  const navigate = useNavigate();
  const data = useDbQuery(async () => {
    const active = await programService.active(userId);
    const running = await trainingService.active(userId);
    if (!active) return { active: null, running, plan: [] };
    const plan = compact ? [] : await programService.planForDay(userId, active);
    return { active, running, plan };
  }, [userId, compact]);
  if (!data?.active) return null;
  const { active, running, plan } = data;
  const total = active.program.durationWeeks;
  return (
    <Card className={compact ? '' : 'span-2'} title="Программа" testId="program-today">
      <p className="program-today-name">
        <Link to={`/training/program/${active.program.id}`} className="link">
          {active.program.name}
        </Link>
      </p>
      <p className="muted small" data-testid="program-week">
        Неделя {active.week}
        {total ? ` из ${total}` : ''} · тренировок выполнено: {active.sessionsDone}
      </p>
      <p className="program-next">
        Следующая: <strong data-testid="program-next-day">{active.nextDay.name}</strong>
      </p>
      {plan.length > 0 && (
        <ul className="plan-list">
          {plan.map(({ view, suggestion }) => (
            <li key={view.pe.id}>
              <span>{view.exercise.name}</span>
              <span className="muted">
                {suggestion.sets}×{suggestion.reps}
                {view.exercise.trackingType === 'time' ? ' с' : ''}
                {suggestion.weightKg ? ` · ${suggestion.weightKg.toLocaleString('ru-RU')} кг` : ''}
                {suggestion.deload ? ' · разгрузка' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="btn-row">
        <Button
          onClick={async () => {
            const s = running ?? (await programService.startWorkout(userId));
            navigate(`/training/workout/${s.id}`);
          }}
        >
          {running ? 'Продолжить тренировку' : `Начать: ${active.nextDay.name}`}
        </Button>
      </div>
    </Card>
  );
}

export function ProgramsTab() {
  const userId = useUserId();
  const navigate = useNavigate();
  const data = useDbQuery(async () => {
    const [all, rec, active] = await Promise.all([programService.list(userId), programService.recommend(userId), programService.active(userId)]);
    return { all, rec, active };
  }, [userId]);
  if (!data) return null;
  const own = data.all.filter((p) => p.ownerUserId);
  const lib = data.all.filter((p) => !p.ownerUserId);
  const levels = ['beginner', 'intermediate', 'advanced', 'pro'] as const;
  return (
    <div className="grid">
      {!data.active && (
        <Card className="span-2" title="Подобрано для вас" testId="recommended">
          <p className="muted small">По вашему опыту, цели, месту тренировок и числу дней в неделю из профиля.</p>
          <ul className="program-list">
            {data.rec.map((p) => (
              <ProgramRow key={p.id} p={p} />
            ))}
          </ul>
        </Card>
      )}
      <Card className="span-2" title="Мои программы" action={<Button variant="secondary" icon="plus" onClick={() => navigate('/training/program/new')}>Создать</Button>} testId="own-programs">
        {own.length ? (
          <ul className="program-list">
            {own.map((p) => (
              <ProgramRow key={p.id} p={p} />
            ))}
          </ul>
        ) : (
          <p className="muted small">Соберите свою программу или скопируйте любую из библиотеки и измените под себя.</p>
        )}
      </Card>
      <Card className="span-2" title="Библиотека" testId="library">
        {levels.map((lv) => (
          <div key={lv} className="library-level">
            <p className="list-caption">{LEVEL_LABEL[lv]}</p>
            <ul className="program-list">
              {lib
                .filter((p) => p.level === lv)
                .map((p) => (
                  <ProgramRow key={p.id} p={p} />
                ))}
            </ul>
          </div>
        ))}
      </Card>
    </div>
  );
}
