import type { FitDB } from '@/core/db/database';
import { MEAL_LABEL, type MealTypeKey } from '@/modules/nutrition/calc';
import { MEASUREMENT_BY_TYPE, type MeasurementType } from '@/modules/progress/measurements';

/** Выгрузка данных таблицами для Excel и Google Таблиц. Полная копия для восстановления — JSON (core/db/backup). */

export type CsvKind = 'nutrition' | 'training' | 'body' | 'wellbeing';

export const CSV_KINDS: { value: CsvKind; label: string }[] = [
  { value: 'nutrition', label: 'Питание' },
  { value: 'training', label: 'Тренировки' },
  { value: 'body', label: 'Вес и замеры' },
  { value: 'wellbeing', label: 'Самочувствие' },
];

type Cell = string | number | boolean | null;

function formatCell(v: Cell, sep: string): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (typeof v === 'number') return String(v).replace('.', ','); // русский Excel ждёт запятую
  // Excel выполняет ячейки, начинающиеся с этих знаков, как формулы — а названия вводит пользователь
  const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return text.includes(sep) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** sep: «;» — для файла CSV (стандарт русского Excel), табуляция — для вставки из буфера. */
export function toDelimited(rows: Cell[][], sep: string): string {
  return rows.map((r) => r.map((c) => formatCell(c, sep)).join(sep)).join('\r\n');
}

const byDate = <T extends { localDate: string }>(a: T, b: T) => a.localDate.localeCompare(b.localDate);

async function nutrition(db: FitDB): Promise<Cell[][]> {
  const meals = (await db.meals.filter((m) => !m.deletedAt).toArray()).sort(byDate);
  const items = await db.mealItems.filter((i) => !i.deletedAt).toArray();
  const rows: Cell[][] = [['Дата', 'Приём пищи', 'Продукт', 'Вес, г', 'Ккал', 'Белки, г', 'Жиры, г', 'Углеводы, г']];
  for (const m of meals) {
    for (const i of items.filter((x) => x.mealId === m.id)) {
      rows.push([m.localDate, MEAL_LABEL[m.mealType as MealTypeKey], i.nameSnapshot, i.grams, i.kcal, i.proteinG, i.fatG, i.carbsG]);
    }
  }
  return rows;
}

async function training(db: FitDB): Promise<Cell[][]> {
  const sessions = (await db.workoutSessions.filter((s) => !s.deletedAt && s.status === 'completed').toArray()).sort(byDate);
  const wes = await db.workoutExercises.filter((w) => !w.deletedAt).toArray();
  const sets = await db.workoutSets.filter((s) => !s.deletedAt).toArray();
  const names = new Map((await db.exercises.toArray()).map((e) => [e.id, e.name]));
  const rows: Cell[][] = [['Дата', 'Упражнение', 'Подход', 'Вес, кг', 'Повторы', 'RPE', 'Время, с', 'Дистанция, м', 'Разминка']];
  for (const s of sessions) {
    for (const w of wes.filter((x) => x.sessionId === s.id).sort((a, b) => a.order - b.order)) {
      const own = sets.filter((x) => x.workoutExerciseId === w.id).sort((a, b) => a.setIndex - b.setIndex);
      own.forEach((x, i) => rows.push([s.localDate, names.get(w.exerciseId) ?? '', i + 1, x.weightKg, x.reps, x.rpe, x.durationSec, x.distanceM, x.setType === 'warmup']));
    }
  }
  return rows;
}

async function body(db: FitDB): Promise<Cell[][]> {
  const metrics = (await db.bodyMetrics.filter((m) => !m.deletedAt).toArray()).sort(byDate);
  const rows: Cell[][] = [['Дата', 'Показатель', 'Значение', 'Единица']];
  for (const m of metrics) {
    const info = MEASUREMENT_BY_TYPE[m.type as MeasurementType];
    rows.push([m.localDate, info?.label ?? 'Вес', m.value, info?.unit ?? 'кг']);
  }
  return rows;
}

async function wellbeing(db: FitDB): Promise<Cell[][]> {
  const list = (await db.dailyCheckins.filter((c) => !c.deletedAt).toArray()).sort(byDate);
  const rows: Cell[][] = [['Дата', 'Сон, ч', 'Качество сна', 'Энергия', 'Стресс', 'Боль в мышцах', 'Шаги', 'Заметка']];
  for (const c of list) rows.push([c.localDate, c.sleepHours, c.sleepQuality, c.energy, c.stress, c.soreness, c.steps, c.note]);
  return rows;
}

export function csvRows(db: FitDB, kind: CsvKind): Promise<Cell[][]> {
  return { nutrition, training, body, wellbeing }[kind](db);
}
