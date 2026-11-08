/**
 * Адаптивный расчёт расхода калорий (TDEE) по реальным данным:
 *   расход ≈ среднее потребление − изменение веса × 7700 ккал/кг.
 * Формула из профиля — лишь стартовая оценка; через 2–3 недели учёта данные точнее.
 */
import { KCAL_PER_KG } from '@/core/calc/energy';
import { diffDays, type LocalDate } from '@/core/time/dates';

export interface AdaptiveInput {
  /** Дни окна: потребление и признак, что питание внесено. */
  days: { date: LocalDate; kcal: number; logged: boolean }[];
  /** Сглаженный тренд веса (точки по датам). */
  trend: { localDate: LocalDate; trend: number }[];
  /** Число взвешиваний в окне. */
  weighIns: number;
}

export interface AdaptiveEstimate {
  tdee: number;
  avgIntake: number;
  loggedDays: number;
  windowDays: number;
  weightChangeKg: number;
  spanDays: number;
  confidence: 'high' | 'medium';
}

export const ADAPTIVE_MIN_LOGGED = 14;
export const ADAPTIVE_MIN_WEIGHINS = 4;
export const ADAPTIVE_MIN_SPAN = 14;

/** null — данных недостаточно или результат неправдоподобен. */
export function estimateTdee(input: AdaptiveInput): AdaptiveEstimate | null {
  const logged = input.days.filter((d) => d.logged);
  if (logged.length < ADAPTIVE_MIN_LOGGED || input.weighIns < ADAPTIVE_MIN_WEIGHINS) return null;
  const from = input.days[0]?.date;
  const to = input.days.at(-1)?.date;
  if (!from || !to) return null;
  const pts = input.trend.filter((p) => p.localDate >= from && p.localDate <= to);
  if (pts.length < 2) return null;
  const spanDays = diffDays(pts[0]!.localDate, pts.at(-1)!.localDate);
  if (spanDays < ADAPTIVE_MIN_SPAN) return null;

  // наклон тренда, кг/день (линейная регрессия)
  const xs = pts.map((p) => diffDays(pts[0]!.localDate, p.localDate));
  const ys = pts.map((p) => p.trend);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  if (den === 0) return null;
  const slope = num / den;
  const avgIntake = logged.reduce((a, d) => a + d.kcal, 0) / logged.length;
  const tdee = avgIntake - slope * KCAL_PER_KG;
  if (!(tdee >= 1200 && tdee <= 5000)) return null;
  return {
    tdee: Math.round(tdee / 10) * 10,
    avgIntake: Math.round(avgIntake),
    loggedDays: logged.length,
    windowDays: input.days.length,
    weightChangeKg: Math.round(slope * spanDays * 100) / 100,
    spanDays,
    confidence: logged.length >= 18 && input.weighIns >= 8 ? 'high' : 'medium',
  };
}
