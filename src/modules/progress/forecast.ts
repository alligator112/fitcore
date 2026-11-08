import { addDays, type LocalDate } from '@/core/time/dates';

export type GoalForecast = { state: 'reached' } | { state: 'on_the_way'; date: LocalDate; weeks: number };

/**
 * Когда будет достигнут целевой вес при текущем темпе.
 * null — прогноз был бы выдумкой: вес стоит, идёт не в ту сторону или до цели больше двух лет.
 */
export function forecastGoal(input: { currentKg: number | null; targetKg: number | null; weeklyRateKg: number | null; today: LocalDate }): GoalForecast | null {
  const { currentKg, targetKg, weeklyRateKg, today } = input;
  if (currentKg === null || targetKg === null) return null;
  const toGo = targetKg - currentKg;
  if (Math.abs(toGo) <= 0.3) return { state: 'reached' };
  if (weeklyRateKg === null || Math.abs(weeklyRateKg) < 0.05 || Math.sign(weeklyRateKg) !== Math.sign(toGo)) return null;
  const weeks = toGo / weeklyRateKg;
  if (weeks > 104) return null;
  return { state: 'on_the_way', date: addDays(today, Math.ceil(weeks * 7)), weeks: Math.ceil(weeks) };
}
