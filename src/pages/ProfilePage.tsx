import { useState } from 'react';
import { APP_VERSION, profileService } from '@/app/services';
import { useProfileState } from '@/app/hooks';
import { useUserId } from '@/app/RequireUser';
import { DataCard } from '@/app/DataCard';
import { SCHEMA_VERSION } from '@/core/db/database';
import type { UserProfile } from '@/core/db/schemas';
import { ageOn } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { Button, Card, PageHeader, Segmented } from '@/ui/components';
import { useTheme, type ThemeChoice } from '@/ui/theme';
import {
  ACTIVITY_LABEL,
  EQUIPMENT_LABELS,
  EXPERIENCE_LABEL,
  GOAL_LABEL,
  LOCATION_LABEL,
  PROFILE_FIELD_LABEL,
  SEX_LABEL,
  formatRate,
  pluralDays,
  pluralYears,
} from '@/modules/profile/labels';
import { TargetsExplanation } from '@/modules/profile/TargetsExplanation';
import { EditProfileSheet, GoalSheet, ManualTargetsSheet, WeightSheet } from '@/modules/profile/sheets';
import { weeklyAverageKcal } from '@/modules/profile/targets';

const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC' });

function formatProfileValue(key: string, v: unknown): string {
  switch (key) {
    case 'sex':
      return SEX_LABEL[v as 'male'];
    case 'birthDate':
      return fmtDate(v as string);
    case 'heightCm':
      return `${formatNumber(v as number, 1)} см`;
    case 'activityLevel':
      return ACTIVITY_LABEL[v as 'light'];
    case 'experienceLevel':
      return EXPERIENCE_LABEL[v as 'none'];
    case 'trainingDaysPerWeek':
      return pluralDays(v as number);
    case 'trainingLocation':
      return LOCATION_LABEL[v as 'gym'];
    case 'equipment':
      return (v as string[]).map((e) => EQUIPMENT_LABELS[e as 'barbell']).join(', ') || '—';
    default:
      return v ? String(v) : '—';
  }
}

const DIFF_KEYS: (keyof UserProfile)[] = [
  'sex', 'birthDate', 'heightCm', 'activityLevel', 'experienceLevel',
  'trainingDaysPerWeek', 'trainingLocation', 'equipment', 'limitations',
];

type Sheet = 'weight' | 'profile' | 'goal' | 'manual' | null;

export function ProfilePage() {
  const userId = useUserId();
  const state = useProfileState(userId);
  const [theme, setTheme] = useTheme();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showWhy, setShowWhy] = useState(false);

  if (!state) return <PageHeader title="Профиль" />;

  const { user, profile, activeGoal, target, weight, today } = state;
  const age = ageOn(profile.birthDate, today);
  const currentKg = weight.forCalc?.kg ?? null;
  const toTarget = activeGoal?.targetWeightKg != null && currentKg !== null ? activeGoal.targetWeightKg - currentKg : null;

  return (
    <>
      <PageHeader title="Профиль" />
      <div className="grid">
        <Card
          className="span-2"
          testId="profile-card"
          title={user.displayName}
          action={
            <Button variant="secondary" onClick={() => setSheet('profile')}>
              Изменить
            </Button>
          }
        >
          <dl className="stats">
            <div>
              <dt>Возраст</dt>
              <dd>{pluralYears(age)}</dd>
            </div>
            <div>
              <dt>Рост</dt>
              <dd>{formatNumber(profile.heightCm, 1)} см</dd>
            </div>
            <div>
              <dt>Вес</dt>
              <dd data-testid="profile-weight">{weight.latest ? `${formatNumber(weight.latest.value, 1)} кг` : '—'}</dd>
            </div>
            <div>
              <dt>Опыт</dt>
              <dd>{EXPERIENCE_LABEL[profile.experienceLevel]}</dd>
            </div>
            <div>
              <dt>Тренировки</dt>
              <dd>
                {profile.trainingDaysPerWeek ? `${pluralDays(profile.trainingDaysPerWeek)} в неделю` : 'нет'}, {LOCATION_LABEL[profile.trainingLocation].toLowerCase()}
              </dd>
            </div>
            <div>
              <dt>Активность</dt>
              <dd>{ACTIVITY_LABEL[profile.activityLevel]}</dd>
            </div>
          </dl>
          {profile.limitations && <p className="muted small">Ограничения: {profile.limitations}</p>}
        </Card>

        <Card
          title="Цель"
          testId="goal-card"
          action={
            <Button variant="secondary" onClick={() => setSheet('goal')}>
              Сменить
            </Button>
          }
        >
          {activeGoal ? (
            <>
              <p className="big-line" data-testid="goal-name">
                {GOAL_LABEL[activeGoal.type]}
              </p>
              <p className="muted">
                {formatRate(activeGoal.weeklyRatePct)} · с {fmtDate(activeGoal.startedAt)}
              </p>
              {activeGoal.targetWeightKg != null && (
                <p>
                  Цель: {formatNumber(activeGoal.targetWeightKg, 1)} кг
                  {toTarget !== null && Math.abs(toTarget) >= 0.1 && (
                    <span className="muted"> · осталось {formatNumber(Math.abs(toTarget), 1)} кг</span>
                  )}
                </p>
              )}
            </>
          ) : (
            <p className="muted">Цель не задана</p>
          )}
          {state.goalHistory.length > 1 && (
            <details className="details">
              <summary>История целей ({state.goalHistory.length})</summary>
              <ul className="log">
                {state.goalHistory.map((g) => (
                  <li key={g.id}>
                    {GOAL_LABEL[g.type]} <span className="muted">— {fmtDate(g.startedAt)}{g.endedAt ? ` … ${fmtDate(g.endedAt)}` : ' … сейчас'}</span>
                    {g.status !== 'active' && <span className="badge">{g.status === 'completed' ? 'достигнута' : 'закрыта'}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>

        <Card
          title="Норма КБЖУ"
          testId="targets-card"
          action={target && <span data-testid="target-source" className={`badge ${target.source === 'manual' ? 'badge-accent' : ''}`}>{target.source === 'manual' ? 'вручную' : target.source === 'adaptive' ? 'по данным' : 'авто'}</span>}
        >
          {target ? (
            <>
              <p className="big-line">
                <span data-testid="target-kcal">{formatNumber(target.kcal)}</span> ккал
              </p>
              <p className="macro-line">
                Б <strong>{target.proteinG}</strong> · Ж <strong>{target.fatG}</strong> · У <strong>{target.carbsG}</strong> г
              </p>
              <p className="muted small">
                Тренировочный день: +{target.trainingDayKcalDelta} ккал · в среднем за неделю{' '}
                {formatNumber(weeklyAverageKcal(target.kcal, target.trainingDayKcalDelta, profile.trainingDaysPerWeek))} ккал
              </p>
              <div className="btn-row">
                <Button variant="ghost" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy}>
                  {showWhy ? 'Скрыть расчёт' : 'Почему такая норма?'}
                </Button>
                {target.source !== 'formula' ? (
                  <Button variant="secondary" onClick={() => profileService.recalculateTargets(userId, { force: true })}>
                    Вернуть авторасчёт
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => setSheet('manual')}>
                    Задать вручную
                  </Button>
                )}
              </div>
              {showWhy && (
                <TargetsExplanation
                  explanation={target.explanation}
                  kcal={target.kcal}
                  proteinG={target.proteinG}
                  fatG={target.fatG}
                  carbsG={target.carbsG}
                  trainingDaysPerWeek={profile.trainingDaysPerWeek}
                  manual={target.source === 'manual'}
                />
              )}
              {state.targetHistory.length > 1 && (
                <details className="details">
                  <summary>История норм ({state.targetHistory.length})</summary>
                  <table className="table">
                    <tbody>
                      {state.targetHistory.map((t) => (
                        <tr key={t.id}>
                          <td>{fmtDate(t.effectiveFrom)}</td>
                          <td className="num">{formatNumber(t.kcal)} ккал</td>
                          <td className="num muted">
                            {t.proteinG}/{t.fatG}/{t.carbsG}
                          </td>
                          <td className="muted">{t.source === 'manual' ? 'вручную' : t.source === 'adaptive' ? 'по данным' : 'авто'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </>
          ) : (
            <p className="muted">Норма появится после указания веса и цели.</p>
          )}
        </Card>

        <Card
          title="Взвешивания"
          testId="weights-card"
          action={
            <Button variant="secondary" onClick={() => setSheet('weight')}>
              Добавить
            </Button>
          }
        >
          {weight.entries.length ? (
            <>
              {weight.trendKg !== null && weight.entries.length > 1 && (
                <p className="muted small">
                  Тренд: {formatNumber(weight.trendKg, 1)} кг
                  {weight.weeklyRateKg !== null && ` (${weight.weeklyRateKg > 0 ? '+' : ''}${formatNumber(weight.weeklyRateKg, 2)} кг/нед)`}
                </p>
              )}
              <ul className="weights">
                {[...weight.entries].reverse().slice(0, 10).map((w) => (
                  <li key={w.id}>
                    <span>{fmtDate(w.localDate)}</span>
                    <strong>{formatNumber(w.value, 1)} кг</strong>
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-label={`Удалить взвешивание ${fmtDate(w.localDate)}`}
                      disabled={weight.entries.length === 1}
                      title={weight.entries.length === 1 ? 'Нужен хотя бы один замер для расчёта нормы' : 'Удалить'}
                      onClick={() => profileService.weight.remove(w.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">Нет взвешиваний</p>
          )}
        </Card>

        <Card title="История изменений профиля" testId="profile-history">
          {state.profileHistory.length === 1 ? (
            <p className="muted">Профиль создан {fmtDate(state.profileHistory[0]!.effectiveFrom)}. Изменения будут появляться здесь.</p>
          ) : (
            <ul className="log">
              {state.profileHistory.map((v, i) => {
                const prev = state.profileHistory[i + 1];
                const changes = prev ? DIFF_KEYS.filter((k) => JSON.stringify(v[k]) !== JSON.stringify(prev[k])) : [];
                return (
                  <li key={v.id}>
                    <strong>{fmtDate(v.effectiveFrom)}</strong>{' '}
                    {prev ? (
                      changes.map((k) => (
                        <span key={k} className="change">
                          {PROFILE_FIELD_LABEL[k]}: {formatProfileValue(k, prev[k])} → {formatProfileValue(k, v[k])}
                        </span>
                      ))
                    ) : (
                      <span className="muted">профиль создан</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Оформление">
          <Segmented<ThemeChoice>
            label="Тема"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Как в системе' },
              { value: 'light', label: 'Светлая' },
              { value: 'dark', label: 'Тёмная' },
            ]}
          />
        </Card>

        <Card title="О приложении">
          <dl className="kv">
            <dt>Версия</dt>
            <dd>{APP_VERSION}</dd>
            <dt>Схема базы</dt>
            <dd>v{SCHEMA_VERSION}</dd>
            <dt>Хранение</dt>
            <dd>На этом устройстве, работает офлайн</dd>
          </dl>
        </Card>

        <DataCard />
      </div>

      <WeightSheet open={sheet === 'weight'} onClose={() => setSheet(null)} userId={userId} lastKg={weight.latest?.value ?? null} today={today} />
      <EditProfileSheet open={sheet === 'profile'} onClose={() => setSheet(null)} state={state} />
      <GoalSheet open={sheet === 'goal'} onClose={() => setSheet(null)} state={state} />
      <ManualTargetsSheet open={sheet === 'manual'} onClose={() => setSheet(null)} state={state} />
    </>
  );
}
