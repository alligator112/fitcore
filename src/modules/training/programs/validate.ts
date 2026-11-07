/**
 * Проверка программы тренировок: объём по группам мышц в неделю, длина тренировки,
 * баланс жимов и тяг, наличие ног. Ошибки блокируют сохранение, предупреждения — подсказки.
 */

export interface ValidateExercise {
  primaryMuscle: string;
  secondaryMuscles: string[];
  movementPattern: string;
  trackingType: string;
  sets: number;
  repsMin: number;
  repsMax: number;
}

export interface ValidateDay {
  name: string;
  exercises: ValidateExercise[];
}

export interface ValidateInput {
  name: string;
  daysPerWeek: number;
  days: ValidateDay[];
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  /** Рабочих подходов в неделю по группам (доп. мышцы — с весом 0,5). */
  weeklySets: Record<string, number>;
  setsPerDay: number[];
}

export const GROUP_OF: Record<string, string> = {
  chest: 'chest',
  lats: 'back',
  upper_back: 'back',
  lower_back: 'back',
  traps: 'back',
  front_delts: 'shoulders',
  side_delts: 'shoulders',
  rear_delts: 'shoulders',
  biceps: 'arms',
  triceps: 'arms',
  forearms: 'arms',
  quads: 'quads',
  hamstrings: 'posterior',
  glutes: 'posterior',
  adductors: 'quads',
  calves: 'calves',
  abs: 'core',
  obliques: 'core',
};

export const GROUP_LABEL: Record<string, string> = {
  chest: 'Грудь',
  back: 'Спина',
  shoulders: 'Плечи',
  arms: 'Руки',
  quads: 'Передняя поверхность бедра',
  posterior: 'Ягодицы и задняя поверхность бедра',
  calves: 'Икры',
  core: 'Пресс',
};

/** Основные группы, для которых проверяем минимальный объём. */
const MAJOR = ['chest', 'back', 'shoulders', 'quads', 'posterior'];
export const MIN_WEEKLY = 6;
export const MAX_WEEKLY = 25;
export const MAX_SESSION_SETS = 30;

export function validateProgram(input: ValidateInput): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const weeklySets: Record<string, number> = {};

  if (!input.name.trim()) errors.push('Введите название программы.');
  if (!Number.isInteger(input.daysPerWeek) || input.daysPerWeek < 1 || input.daysPerWeek > 7) errors.push('Тренировок в неделю — от 1 до 7.');
  if (!input.days.length) errors.push('Добавьте хотя бы один тренировочный день.');

  input.days.forEach((d, i) => {
    if (!d.exercises.length) errors.push(`День ${i + 1} («${d.name || 'без названия'}»): нет упражнений.`);
    for (const e of d.exercises) {
      if (!Number.isInteger(e.sets) || e.sets < 1 || e.sets > 20) errors.push(`День ${i + 1}: подходов должно быть от 1 до 20.`);
      if (!(e.repsMin >= 1 && e.repsMax >= e.repsMin && e.repsMax <= 100)) errors.push(`День ${i + 1}: проверьте диапазон повторов (от 1 до 100, минимум не больше максимума).`);
    }
  });
  if (errors.length) return { errors: [...new Set(errors)], warnings, weeklySets, setsPerDay: [] };

  // Дни программы идут по кругу: при 3 тренировках в неделю и 2 днях в цикле каждый день — 1,5 раза в неделю
  const perWeek = input.daysPerWeek / input.days.length;
  const setsPerDay = input.days.map((d) => d.exercises.filter((e) => e.trackingType !== 'distance_time').reduce((a, e) => a + e.sets, 0));
  const groupDays: Record<string, number> = {};
  /** Прямые подходы (только основная мышца) — по ним оцениваем перегрузку. */
  const directSets: Record<string, number> = {};

  input.days.forEach((d) => {
    const seen = new Set<string>();
    for (const e of d.exercises) {
      if (e.trackingType === 'distance_time' || e.movementPattern === 'cardio') continue;
      const g = GROUP_OF[e.primaryMuscle];
      if (g) {
        weeklySets[g] = (weeklySets[g] ?? 0) + e.sets * perWeek;
        directSets[g] = (directSets[g] ?? 0) + e.sets * perWeek;
        seen.add(g);
      }
      // каждая вспомогательная ГРУППА засчитывается один раз (ягодицы и бицепс бедра — одна группа)
      const secondaryGroups = new Set(e.secondaryMuscles.map((m) => GROUP_OF[m]).filter((sg): sg is string => Boolean(sg) && sg !== g));
      for (const sg of secondaryGroups) {
        weeklySets[sg] = (weeklySets[sg] ?? 0) + e.sets * perWeek * 0.5;
        seen.add(sg); // группа работает в этот день, пусть и косвенно
      }
    }
    for (const g of seen) groupDays[g] = (groupDays[g] ?? 0) + perWeek;
  });
  for (const k of Object.keys(weeklySets)) weeklySets[k] = Math.round(weeklySets[k]! * 10) / 10;

  setsPerDay.forEach((n, i) => {
    if (n > MAX_SESSION_SETS) warnings.push(`День ${i + 1}: ${n} рабочих подходов — тренировка выйдет слишком длинной (больше ${MAX_SESSION_SETS}). Перенесите часть в другой день.`);
  });

  for (const g of MAJOR) {
    const v = weeklySets[g] ?? 0;
    if (v < MIN_WEEKLY) warnings.push(`${GROUP_LABEL[g]}: ${formatSets(v)} в неделю — маловато для прогресса (ориентир от ${MIN_WEEKLY}).`);
  }
  for (const [g, v] of Object.entries(directSets)) {
    if (v > MAX_WEEKLY) warnings.push(`${GROUP_LABEL[g]}: ${formatSets(v)} прямой нагрузки в неделю — больше ${MAX_WEEKLY}, восстановиться будет трудно.`);
    if ((groupDays[g] ?? 0) <= 1 && v > 14) warnings.push(`${GROUP_LABEL[g]}: ${formatSets(v)} за одну тренировку в неделю — эффективнее разбить на два дня.`);
  }

  const patternSets = (pats: string[]) =>
    input.days.flatMap((d) => d.exercises).filter((e) => pats.includes(e.movementPattern)).reduce((a, e) => a + e.sets * perWeek, 0);
  const push = patternSets(['horizontal_push', 'vertical_push']);
  const pull = patternSets(['horizontal_pull', 'vertical_pull']);
  if (push > 0 && pull === 0) warnings.push('Есть жимы, но нет тяг — спина и задние дельты отстанут, плечам это вредно.');
  else if (pull > 0 && push / pull > 1.5) warnings.push(`Жимов в ${formatNumber1(push / pull)} раза больше, чем тяг — добавьте тяги для баланса плеч.`);
  else if (push > 0 && pull / push > 2) warnings.push('Тяг заметно больше, чем жимов — проверьте, так ли задумано.');

  const legs = patternSets(['squat', 'lunge']);
  const hinge = patternSets(['hinge']);
  if (legs + hinge === 0 && !input.days.every((d) => d.exercises.every((e) => e.movementPattern === 'cardio'))) {
    warnings.push('Нет упражнений на ноги (присед, выпады, тяги от пола) — самые крупные мышцы остаются без нагрузки.');
  } else if (legs > 0 && hinge === 0) {
    warnings.push('Нет упражнений на заднюю цепь (румынская тяга, мостик, становая) — добавьте для баланса и здоровья поясницы.');
  }

  return { errors, warnings, weeklySets, setsPerDay };
}

function formatNumber1(v: number) {
  return (Math.round(v * 10) / 10).toLocaleString('ru-RU');
}

function formatSets(v: number) {
  return `${formatNumber1(v)} подх.`;
}
