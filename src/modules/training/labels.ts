export const MUSCLE_LABEL: Record<string, string> = {
  chest: 'Грудь',
  lats: 'Широчайшие',
  upper_back: 'Верх спины',
  lower_back: 'Поясница',
  traps: 'Трапеции',
  front_delts: 'Передние дельты',
  side_delts: 'Средние дельты',
  rear_delts: 'Задние дельты',
  biceps: 'Бицепс',
  triceps: 'Трицепс',
  forearms: 'Предплечья',
  abs: 'Пресс',
  obliques: 'Косые мышцы',
  quads: 'Квадрицепс',
  hamstrings: 'Бицепс бедра',
  glutes: 'Ягодицы',
  adductors: 'Приводящие',
  calves: 'Икры',
};

/** Группы для фильтра каталога: понятнее, чем 18 отдельных мышц. */
export const MUSCLE_GROUPS: { key: string; label: string; muscles: string[] }[] = [
  { key: 'chest', label: 'Грудь', muscles: ['chest'] },
  { key: 'back', label: 'Спина', muscles: ['lats', 'upper_back', 'lower_back', 'traps'] },
  { key: 'shoulders', label: 'Плечи', muscles: ['front_delts', 'side_delts', 'rear_delts'] },
  { key: 'arms', label: 'Руки', muscles: ['biceps', 'triceps', 'forearms'] },
  { key: 'legs', label: 'Ноги', muscles: ['quads', 'hamstrings', 'glutes', 'adductors', 'calves'] },
  { key: 'core', label: 'Пресс', muscles: ['abs', 'obliques'] },
];

export const PATTERN_LABEL: Record<string, string> = {
  squat: 'Присед',
  hinge: 'Наклон / тяга от пола',
  horizontal_push: 'Горизонтальный жим',
  vertical_push: 'Вертикальный жим',
  horizontal_pull: 'Горизонтальная тяга',
  vertical_pull: 'Вертикальная тяга',
  lunge: 'Выпады',
  carry: 'Переноска',
  core: 'Кор',
  isolation: 'Изоляция',
  cardio: 'Кардио',
};

export const LEVEL_LABEL: Record<string, string> = {
  beginner: 'Новичок',
  intermediate: 'Средний',
  advanced: 'Продвинутый',
  pro: 'Профи',
};

export const TRACKING_LABEL: Record<string, string> = {
  weight_reps: 'Вес и повторы',
  reps: 'Повторы',
  time: 'Время',
  distance_time: 'Дистанция и время',
};

export const RECORD_LABEL: Record<string, string> = {
  e1rm: 'Расчётный 1ПМ',
  max_weight: 'Максимальный вес',
  max_reps: 'Максимум повторов',
  max_volume_session: 'Объём за тренировку',
};

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${m}:${String(ss).padStart(2, '0')}`;
}
