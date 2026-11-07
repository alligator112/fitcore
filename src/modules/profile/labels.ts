import type { z } from 'zod';
import type { ActivityLevel, Equipment, ExperienceLevel, GoalType, Sex, TrainingLocation } from '@/core/db/schemas';

type Opt<T extends string> = { value: T; label: string; hint?: string };

export const SEX_OPTIONS: Opt<z.infer<typeof Sex>>[] = [
  { value: 'male', label: 'Мужской' },
  { value: 'female', label: 'Женский' },
];

export const GOAL_OPTIONS: Opt<z.infer<typeof GoalType>>[] = [
  { value: 'lose_fat', label: 'Снизить вес', hint: 'Похудеть, сохранив мышцы' },
  { value: 'gain_muscle', label: 'Набрать мышцы', hint: 'Рост мышечной массы с небольшим профицитом' },
  { value: 'strength', label: 'Стать сильнее', hint: 'Рост силовых показателей' },
  { value: 'maintain', label: 'Поддерживать форму', hint: 'Сохранить текущий вес и форму' },
  { value: 'health', label: 'Здоровье', hint: 'Самочувствие и регулярная активность' },
  { value: 'endurance', label: 'Выносливость', hint: 'Общая физическая подготовка' },
];

/** Варианты темпа (% массы тела в неделю). */
export const PACE_OPTIONS: Partial<Record<z.infer<typeof GoalType>, Opt<string>[]>> = {
  lose_fat: [
    { value: '-0.25', label: 'Мягко', hint: '−0,25% веса в неделю' },
    { value: '-0.5', label: 'Умеренно', hint: '−0,5% в неделю — рекомендуем' },
    { value: '-0.75', label: 'Быстро', hint: '−0,75% в неделю — тяжелее держать' },
  ],
  gain_muscle: [
    { value: '0.15', label: 'Чисто', hint: '+0,15% в неделю — минимум жира' },
    { value: '0.25', label: 'Умеренно', hint: '+0,25% в неделю — рекомендуем' },
    { value: '0.4', label: 'Быстро', hint: '+0,4% в неделю — больше жира' },
  ],
};

export const ACTIVITY_OPTIONS: Opt<z.infer<typeof ActivityLevel>>[] = [
  { value: 'sedentary', label: 'Сидячий', hint: 'Офис, транспорт, мало ходьбы (до 5 тыс. шагов)' },
  { value: 'light', label: 'Немного подвижный', hint: 'Сидячая работа + прогулки (5–8 тыс. шагов)' },
  { value: 'moderate', label: 'Подвижный', hint: 'Много на ногах (8–12 тыс. шагов)' },
  { value: 'active', label: 'Активный', hint: 'Физическая работа или 12+ тыс. шагов' },
  { value: 'very_active', label: 'Очень активный', hint: 'Тяжёлый физический труд весь день' },
];

export const EXPERIENCE_OPTIONS: Opt<z.infer<typeof ExperienceLevel>>[] = [
  { value: 'none', label: 'Нет опыта', hint: 'Только начинаю' },
  { value: 'beginner', label: 'До 6 месяцев' },
  { value: 'intermediate', label: '6 месяцев – 2 года' },
  { value: 'advanced', label: '2–5 лет' },
  { value: 'pro', label: 'Больше 5 лет', hint: 'В том числе соревновательный опыт' },
];

export const LOCATION_OPTIONS: Opt<z.infer<typeof TrainingLocation>>[] = [
  { value: 'gym', label: 'В зале' },
  { value: 'home', label: 'Дома' },
  { value: 'outdoor', label: 'На улице' },
];

export const EQUIPMENT_LABELS: Record<z.infer<typeof Equipment>, string> = {
  barbell: 'Штанга',
  dumbbell: 'Гантели',
  machine: 'Тренажёры',
  cable: 'Блоки',
  kettlebell: 'Гиря',
  bodyweight: 'Свой вес',
  band: 'Резинки',
  ez_bar: 'EZ-гриф',
  smith: 'Смит',
  trap_bar: 'Трэп-гриф',
  pullup_bar: 'Турник',
  bench: 'Скамья',
  other: 'Другое',
};

export const DEFAULT_EQUIPMENT: Record<z.infer<typeof TrainingLocation>, z.infer<typeof Equipment>[]> = {
  gym: ['barbell', 'dumbbell', 'machine', 'cable', 'bench', 'pullup_bar', 'ez_bar', 'bodyweight'],
  home: ['bodyweight'],
  outdoor: ['bodyweight', 'pullup_bar'],
};

const map = <T extends string>(opts: Opt<T>[]) => Object.fromEntries(opts.map((o) => [o.value, o.label])) as Record<T, string>;
export const GOAL_LABEL = map(GOAL_OPTIONS);
export const ACTIVITY_LABEL = map(ACTIVITY_OPTIONS);
export const EXPERIENCE_LABEL = map(EXPERIENCE_OPTIONS);
export const LOCATION_LABEL = map(LOCATION_OPTIONS);
export const SEX_LABEL = map(SEX_OPTIONS);

export const PROFILE_FIELD_LABEL: Record<string, string> = {
  sex: 'Пол',
  birthDate: 'Дата рождения',
  heightCm: 'Рост',
  activityLevel: 'Бытовая активность',
  experienceLevel: 'Опыт тренировок',
  trainingDaysPerWeek: 'Тренировок в неделю',
  trainingLocation: 'Где тренируюсь',
  equipment: 'Оборудование',
  limitations: 'Ограничения',
};

export function formatRate(pct: number | null): string {
  if (pct === null || pct === 0) return 'без изменения веса';
  const sign = pct > 0 ? '+' : '−';
  return `${sign}${Math.abs(pct).toLocaleString('ru-RU')}% веса в неделю`;
}

export function pluralDays(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} день`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

export function pluralYears(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} год`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} года`;
  return `${n} лет`;
}
