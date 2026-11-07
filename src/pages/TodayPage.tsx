import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button, Card, EmptyState, PageHeader, StageBadge } from '@/ui/components';
import { nutritionService } from '@/app/services';
import { DaySummary } from './NutritionPage';
import { AddFoodSheet } from '@/modules/nutrition/AddFoodSheet';
import { Icon } from '@/ui/icons';
import { formatRuDate } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { useProfileState } from '@/app/hooks';
import { useUserId } from '@/app/RequireUser';
import { WeightSheet } from '@/modules/profile/sheets';

/** Главный экран: питание за день против нормы, вес и тренд. Тренировки подключатся на этапах 4–5. */
export function TodayPage() {
  const userId = useUserId();
  const state = useProfileState(userId);
  const [weightOpen, setWeightOpen] = useState(false);
  const [foodOpen, setFoodOpen] = useState(false);
  const day = useLiveQuery(async () => (state ? nutritionService.getDay(userId, state.today) : undefined), [userId, state?.today]);
  if (!state) return <PageHeader title="Сегодня" />;

  const { today, weight, user } = state;
  const dateLabel = formatRuDate(today);
  const rate = weight.weeklyRateKg;

  return (
    <>
      <PageHeader title={`Привет, ${user.displayName}`} subtitle={dateLabel[0]!.toUpperCase() + dateLabel.slice(1)} />

      <div className="grid">
        {day && <DaySummary day={day} compact />}
        <div className="span-2 btn-row tight">
          <Button icon="plus" onClick={() => setFoodOpen(true)}>
            Добавить еду
          </Button>
          <Link to="/nutrition" className="btn btn-ghost">
            Дневник питания
          </Link>
        </div>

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

      <AddFoodSheet open={foodOpen} onClose={() => setFoodOpen(false)} userId={userId} date={today} />
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} userId={userId} lastKg={weight.latest?.value ?? null} today={today} />
    </>
  );
}
