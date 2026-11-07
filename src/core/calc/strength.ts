/** Максимум повторений, при котором оценка 1ПМ считается надёжной. */
export const E1RM_MAX_REPS = 12;

export function e1rmEpley(weightKg: number, reps: number): number {
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

export function e1rmBrzycki(weightKg: number, reps: number): number {
  if (reps === 1) return weightKg;
  return (weightKg * 36) / (37 - reps);
}

/**
 * Расчётный одноповторный максимум (среднее Эпли и Бжицки).
 * null — если оценка ненадёжна (0 повторений, > 12 повторений, без веса).
 */
export function estimate1RM(weightKg: number, reps: number): number | null {
  if (!(weightKg > 0) || !Number.isInteger(reps) || reps < 1 || reps > E1RM_MAX_REPS) return null;
  const v = (e1rmEpley(weightKg, reps) + e1rmBrzycki(weightKg, reps)) / 2;
  return Math.round(v * 10) / 10;
}

export type SetType = 'warmup' | 'working' | 'drop' | 'failure' | 'amrap';

export interface SetLike {
  setType: SetType;
  weightKg?: number | null;
  reps?: number | null;
  completed: boolean;
}

/** Рабочий подход = выполнен и не разминочный. */
export function isWorkingSet(s: SetLike): boolean {
  return s.completed && s.setType !== 'warmup';
}

/** Тренировочный объём (тоннаж): Σ вес × повторения по рабочим подходам. */
export function volumeKg(sets: SetLike[]): number {
  return sets.filter(isWorkingSet).reduce((sum, s) => sum + (s.weightKg ?? 0) * (s.reps ?? 0), 0);
}

export function workingSetsCount(sets: SetLike[]): number {
  return sets.filter(isWorkingSet).length;
}

/** Лучший расчётный 1ПМ среди подходов. */
export function bestE1RM(sets: SetLike[]): number | null {
  let best: number | null = null;
  for (const s of sets) {
    if (!isWorkingSet(s)) continue;
    const v = estimate1RM(s.weightKg ?? 0, s.reps ?? 0);
    if (v !== null && (best === null || v > best)) best = v;
  }
  return best;
}

/**
 * Отношение острой нагрузки (7 дней) к хронической (28 дней).
 * dailyLoads — нагрузка по дням, последний элемент = сегодня. Нужно ≥ 28 значений.
 * > 1,5 — резкий рост нагрузки; < 0,8 — детренированность.
 */
export function acuteChronicRatio(dailyLoads: number[]): number | null {
  if (dailyLoads.length < 28) return null;
  const last28 = dailyLoads.slice(-28);
  const acute = last28.slice(-7).reduce((a, b) => a + b, 0) / 7;
  const chronic = last28.reduce((a, b) => a + b, 0) / 28;
  if (chronic === 0) return null;
  return Math.round((acute / chronic) * 100) / 100;
}

/** Округление веса до доступного шага блинов (по умолчанию 2,5 кг). */
export function roundToPlate(weightKg: number, stepKg = 2.5): number {
  if (stepKg <= 0) return weightKg;
  return Math.round(weightKg / stepKg) * stepKg;
}
