import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MacroBar, PageHeader, ProgressRing, StageBadge } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { formatRuDate } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { useProfileState } from '@/app/hooks';
import { useUserId } from '@/app/RequireUser';
import { GOAL_LABEL } from '@/modules/profile/labels';
import { WeightSheet } from '@/modules/profile/sheets';

/** Главный экран: нормы из профиля, вес и тренд. Питание и тренировки подключатся на этапах 3–5. */
export function TodayPage() {
  const userId = useUserId();
  const state = useProfileState(userId);
  const [weightOpen, setWeightOpen] = useState(false);
  if (!state) return <PageHeader title="Сегодня" />;

  const { today, target, weight, activeGoal, user } = state;
  const dateLabel = formatRuDate(today);
  const rate = weight.weeklyRateKg;

  return (
    <>
      <PageHeader title={`Привет, ${user.displayName}`} subtitle={dateLabel[0]!.toUpperCase() + dateLabel.slice(1)} />

      <div className="grid">
        <Card title="Питание" action={<StageBadge stage={3} />} className="span-2" testId="today-nutrition">
          <div className="nutrition-row">
            <ProgressRing
              value={0}
              max={target?.kcal ?? null}
              label="0"
              sublabel={target ? `из ${formatNumber(target.kcal)} ккал` : 'ккал'}
            />
            <div className="macros">
              <MacroBar label="Белки" value={0} max={target?.proteinG ?? null} color="var(--protein)" />
              <MacroBar label="Жиры" value={0} max={target?.fatG ?? null} color="var(--fat)" />
              <MacroBar label="Углеводы" value={0} max={target?.carbsG ?? null} color="var(--carbs)" />
            </div>
          </div>
          <p className="hint">
            {activeGoal && `Цель: ${GOAL_LABEL[activeGoal.type].toLowerCase()}. `}
            Дневник питания появится на этапе 3.{' '}
            <Link to="/profile" className="link">
              Как посчитана норма
            </Link>
          </p>
        </Card>

        <Card title="Тренировка дня" action={<StageBadge stage={5} />} testId="today-workout">
          <div className="row-muted">
            <Icon name="training" />
            <span>Программа ещё не выбрана</span>
          </div>
        </Card>

        <Card
          title="Вес"
          testId="today-weight"
          action={
            <Button variant="secondary" onClick={() => setWeightOpen(true)}>
              Внести
            </Button>
          }
        >
          {weight.latest ? (
            <>
              <p className="big-line" data-testid="today-weight-value">
                {formatNumber(weight.latest.value, 1)} кг
              </p>
              <p className="muted small">
                {weight.entries.length > 1 && weight.trendKg !== null ? (
                  <>
                    Тренд {formatNumber(weight.trendKg, 1)} кг
                    {rate !== null && Math.abs(rate) >= 0.05 && (
                      <> · {rate < 0 ? '↓' : '↑'} {formatNumber(Math.abs(rate), 1)} кг/нед</>
                    )}
                  </>
                ) : (
                  'Взвешивайтесь регулярно — появится тренд'
                )}
              </p>
            </>
          ) : (
            <div className="row-muted">
              <Icon name="scale" />
              <span>Нет взвешиваний</span>
            </div>
          )}
        </Card>

        <Card title="Рекомендации" action={<StageBadge stage={7} />} className="span-2" testId="today-insights">
          <EmptyState
            icon="spark"
            title="Пока недостаточно данных"
            text="Рекомендации появятся, когда накопится история питания и тренировок."
          />
        </Card>
      </div>

      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} userId={userId} lastKg={weight.latest?.value ?? null} today={today} />
    </>
  );
}
