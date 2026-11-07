import { Card, EmptyState, PageHeader, StageBadge } from '@/ui/components';
import type { IconName } from '@/ui/icons';

function Planned({ title, icon, stage, features }: { title: string; icon: IconName; stage: number; features: string[] }) {
  return (
    <>
      <PageHeader title={title} right={<StageBadge stage={stage} />} />
      <Card>
        <EmptyState icon={icon} title="Раздел в разработке" text={`Появится на этапе ${stage}. Что здесь будет:`}>
          <ul className="feature-list">
            {features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </EmptyState>
      </Card>
    </>
  );
}

export const NutritionPage = () => (
  <Planned
    title="Питание"
    icon="food"
    stage={3}
    features={[
      'Дневник по приёмам пищи: завтрак, обед, ужин, перекусы',
      'База из ~500 продуктов, свои продукты и рецепты',
      'Недавние продукты, «повторить вчера», шаблоны',
      'КБЖУ за день и статистика за неделю',
    ]}
  />
);

export const TrainingPage = () => (
  <Planned
    title="Тренировки"
    icon="training"
    stage={4}
    features={[
      'Журнал тренировок: подходы, повторения, веса, таймер отдыха',
      'Каталог ~150 упражнений с техникой и аналогами',
      'История каждого упражнения и личные рекорды',
      'Библиотека программ от новичка до профи и конструктор своей (этап 5)',
    ]}
  />
);

export const ProgressPage = () => (
  <Planned
    title="Прогресс"
    icon="progress"
    stage={6}
    features={[
      'Вес со сглаженным трендом, замеры тела',
      'Графики силовых показателей и рекорды',
      'Календарь регулярности питания и тренировок',
      'Сравнение периодов и аналитика (этап 7)',
    ]}
  />
);
