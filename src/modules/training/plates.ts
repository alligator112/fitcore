/** Калькулятор блинов и разминка: чистые функции без БД. */

export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
export const BARS = [20, 15, 10];

export interface Loading {
  /** Блины на одну сторону, от тяжёлых к лёгким. */
  plates: number[];
  /** Сколько получится на штанге на самом деле. */
  loadedKg: number;
  /** Сколько не удалось набрать доступными блинами (0 — набрали точно). */
  shortKg: number;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export function platesPerSide(targetKg: number, barKg: number, available: number[] = PLATES): Loading {
  if (!Number.isFinite(targetKg) || targetKg <= barKg) return { plates: [], loadedKg: barKg, shortKg: Math.max(0, round(targetKg - barKg)) || 0 };
  let side = (targetKg - barKg) / 2;
  const plates: number[] = [];
  for (const p of available) {
    while (side + 1e-9 >= p) {
      plates.push(p);
      side = round(side - p);
    }
  }
  const loadedKg = round(barKg + plates.reduce((a, b) => a + b, 0) * 2);
  return { plates, loadedKg, shortKg: round(targetKg - loadedKg) };
}

export interface WarmupStep {
  kg: number;
  reps: number;
}

/** Подводящие подходы: пустой гриф, затем 40/60/80% рабочего веса, округление вниз до 2,5 кг. */
export function warmupLadder(workKg: number, barKg: number): WarmupStep[] {
  if (!Number.isFinite(workKg) || workKg <= barKg) return [];
  const steps: WarmupStep[] = [{ kg: barKg, reps: 10 }];
  for (const [pct, reps] of [[0.4, 8], [0.6, 5], [0.8, 3]] as const) {
    const kg = Math.floor((workKg * pct) / 2.5) * 2.5;
    if (kg > steps.at(-1)!.kg && kg < workKg) steps.push({ kg, reps });
  }
  return steps;
}
