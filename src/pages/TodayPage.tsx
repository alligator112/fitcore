import { Card, EmptyState, MacroBar, PageHeader, ProgressRing, StageBadge } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { formatRuDate, toLocalDate } from '@/core/time/dates';

/**
 * Главный экран. На этапе 1 — каркас с пустыми данными;
 * карточки наполнятся по мере подключения модулей.
 */
export function TodayPage() {
  const today = toLocalDate();
  const dateLabel = formatRuDate(today);
  return (
    <>
      <PageHeader title="Сегодня" subtitle={dateLabel[0]!.toUpperCase() + dateLabel.slice(1)} />

      <div className="grid">
        <Card title="Питание" action={<StageBadge stage={3} />} className="span-2" testId="today-nutrition">
          <div className="nutrition-row">
            <ProgressRing value={0} max={null} label="0" sublabel="ккал" />
            <div className="macros">
              <MacroBar label="Белки" value={0} max={null} color="var(--protein)" />
              <MacroBar label="Жиры" value={0} max={null} color="var(--fat)" />
              <MacroBar label="Углеводы" value={0} max={null} color="var(--carbs)" />
            </div>
          </div>
          <p className="hint">Норма КБЖУ рассчитается после заполнения профиля.</p>
        </Card>

        <Card title="Тренировка дня" action={<StageBadge stage={5} />} testId="today-workout">
          <div className="row-muted">
            <Icon name="training" />
            <span>Программа ещё не выбрана</span>
          </div>
        </Card>

        <Card title="Вес" action={<StageBadge stage={6} />} testId="today-weight">
          <div className="row-muted">
            <Icon name="scale" />
            <span>Нет взвешиваний</span>
          </div>
        </Card>

        <Card title="Рекомендации" action={<StageBadge stage={7} />} className="span-2" testId="today-insights">
          <EmptyState
            icon="spark"
            title="Пока недостаточно данных"
            text="Рекомендации появятся, когда накопится история питания и тренировок."
          />
        </Card>
      </div>
    </>
  );
}
