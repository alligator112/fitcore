import { diffDays, type LocalDate } from '../time/dates';

export interface DatedValue {
  localDate: LocalDate;
  value: number;
}

export interface TrendPoint extends DatedValue {
  trend: number;
}

/**
 * Сглаженный тренд веса (экспоненциальное сглаживание).
 * Убирает суточные скачки воды. Учитывает пропуски: если между взвешиваниями
 * прошло n дней, новое значение получает больший вес: α_eff = 1 − (1 − α)^n.
 * Несколько замеров в один день усредняются.
 */
export function smoothedTrend(points: DatedValue[], alpha = 0.1): TrendPoint[] {
  if (points.length === 0) return [];
  const byDay = new Map<LocalDate, number[]>();
  for (const p of points) {
    if (!Number.isFinite(p.value)) continue;
    const arr = byDay.get(p.localDate) ?? [];
    arr.push(p.value);
    byDay.set(p.localDate, arr);
  }
  const days = [...byDay.keys()].sort();
  const out: TrendPoint[] = [];
  let prevDate: LocalDate | null = null;
  let trend = 0;
  for (const d of days) {
    const vals = byDay.get(d)!;
    const value = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (prevDate === null) {
      trend = value;
    } else {
      const gap = Math.max(1, diffDays(prevDate, d));
      const a = 1 - Math.pow(1 - alpha, gap);
      trend = trend + a * (value - trend);
    }
    out.push({ localDate: d, value, trend: Math.round(trend * 100) / 100 });
    prevDate = d;
  }
  return out;
}

/**
 * Скорость изменения тренда, единиц в неделю, по линейной регрессии
 * точек тренда за последние windowDays дней. null — если данных мало.
 */
export function weeklyRate(trend: TrendPoint[], windowDays = 21): number | null {
  if (trend.length < 2) return null;
  const last = trend[trend.length - 1]!.localDate;
  const pts = trend.filter((p) => diffDays(p.localDate, last) <= windowDays);
  if (pts.length < 2) return null;
  const xs = pts.map((p) => diffDays(pts[0]!.localDate, p.localDate));
  const ys = pts.map((p) => p.trend);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  if (den === 0) return null;
  return Math.round((num / den) * 7 * 100) / 100;
}
