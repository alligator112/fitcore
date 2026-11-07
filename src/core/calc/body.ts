/**
 * Оценка процента жира по обхватам (формула ВМС США, Hodgdon & Beckett).
 * Точность ±3–4% — ориентир для динамики, не медицинский показатель.
 * Все обхваты и рост — в сантиметрах. null — если данных не хватает или значения невозможны.
 */
export function navyBodyFat(p: { sex: 'male' | 'female'; heightCm: number; waistCm: number; neckCm: number; hipsCm?: number | null }): number | null {
  const { sex, heightCm, waistCm, neckCm } = p;
  if (!(heightCm > 0 && waistCm > 0 && neckCm > 0)) return null;
  let v: number;
  if (sex === 'male') {
    if (waistCm - neckCm <= 0) return null;
    v = 495 / (1.0324 - 0.19077 * Math.log10(waistCm - neckCm) + 0.15456 * Math.log10(heightCm)) - 450;
  } else {
    const hips = p.hipsCm ?? 0;
    if (!(hips > 0) || waistCm + hips - neckCm <= 0) return null;
    v = 495 / (1.29579 - 0.35004 * Math.log10(waistCm + hips - neckCm) + 0.221 * Math.log10(heightCm)) - 450;
  }
  if (!Number.isFinite(v) || v < 2 || v > 70) return null;
  return Math.round(v * 10) / 10;
}
