import { describe, expect, it } from 'vitest';
import { computeTargets, targetsForDay, validateManualTargets, weeklyAverageKcal, type TargetInput } from './targets';

const base: TargetInput = {
  sex: 'male',
  birthDate: '1996-05-10',
  heightCm: 180,
  activityLevel: 'light',
  goalType: 'lose_fat',
  weeklyRatePct: null,
  weightKg: 80,
  weightSource: 'latest',
  today: '2026-11-07',
};

describe('computeTargets', () => {
  it('эталонный расчёт: мужчина 30 лет, 180 см, 80 кг, похудение', () => {
    const t = computeTargets(base);
    // BMR = 10·80 + 6,25·180 − 5·30 + 5 = 1780; TDEE = 1780 · 1,3 = 2314
    expect(t.explanation.age).toBe(30);
    expect(t.explanation.bmr).toBe(1780);
    expect(t.explanation.tdee).toBe(2314);
    // −0,5% от 80 кг = 0,4 кг/нед → −440 ккал/день
    expect(t.kcal).toBe(1874);
    expect(t.explanation.goalKcalDelta).toBe(-440);
    expect(t.proteinG).toBe(160);
    expect(t.trainingDayKcalDelta).toBe(280);
    expect(t.explanation.adjustments).toEqual([]);
    expect(t.explanation.isMinor).toBe(false);
  });

  it('сумма БЖУ сходится с калорийностью', () => {
    for (const goalType of ['lose_fat', 'gain_muscle', 'strength', 'maintain', 'health', 'endurance'] as const) {
      const t = computeTargets({ ...base, goalType });
      const kcal = t.proteinG * 4 + t.fatG * 9 + t.carbsG * 4;
      expect(Math.abs(kcal - t.kcal), goalType).toBeLessThan(10);
    }
  });

  it('набор массы — профицит, поддержание — равно расходу', () => {
    expect(computeTargets({ ...base, goalType: 'gain_muscle' }).kcal).toBeGreaterThan(2314);
    expect(computeTargets({ ...base, goalType: 'maintain' }).kcal).toBe(2314);
  });

  it('подросток: без дефицита, отмечен флаг', () => {
    const t = computeTargets({ ...base, birthDate: '2010-01-01', weeklyRatePct: -0.75 });
    expect(t.explanation.isMinor).toBe(true);
    expect(t.kcal).toBe(t.explanation.tdee);
    expect(t.explanation.adjustments.join(' ')).toMatch(/До 18 лет/);
  });

  it('объяснение содержит всё для экрана «почему»', () => {
    const t = computeTargets({ ...base, weightSource: 'trend', weeklyRatePct: -0.75 });
    expect(t.explanation).toMatchObject({
      formula: 'mifflin_st_jeor',
      activityFactor: 1.3,
      weightSource: 'trend',
      requestedRatePct: -0.75,
      proteinPerKg: 2,
    });
  });
});

describe('нормы по дням', () => {
  const t = { kcal: 2000, proteinG: 150, fatG: 60, carbsG: 215, trainingDayKcalDelta: 280 };

  it('тренировочный день: +ккал за счёт углеводов', () => {
    expect(targetsForDay(t, false)).toEqual({ kcal: 2000, proteinG: 150, fatG: 60, carbsG: 215 });
    expect(targetsForDay(t, true)).toEqual({ kcal: 2280, proteinG: 150, fatG: 60, carbsG: 285 });
  });

  it('средняя за неделю', () => {
    expect(weeklyAverageKcal(2000, 280, 0)).toBe(2000);
    expect(weeklyAverageKcal(2000, 280, 3)).toBe(2120);
    expect(weeklyAverageKcal(2000, 280, 7)).toBe(2280);
    expect(weeklyAverageKcal(2000, 280, 99)).toBe(2280);
  });
});

describe('ручная норма', () => {
  const ctx = { sex: 'male' as const, bmr: 1780, weightKg: 80 };

  it('корректная норма проходит, калории считаются из БЖУ', () => {
    const r = validateManualTargets({ proteinG: 180, fatG: 70, carbsG: 250 }, ctx);
    expect(r.errors).toEqual([]);
    expect(r.kcal).toBe(180 * 4 + 70 * 9 + 250 * 4);
  });

  it('ниже безопасного минимума — ошибка', () => {
    const r = validateManualTargets({ proteinG: 100, fatG: 40, carbsG: 100 }, ctx);
    expect(r.errors.some((e) => e.includes('минимума'))).toBe(true);
  });

  it('слишком мало жиров — ошибка', () => {
    const r = validateManualTargets({ proteinG: 200, fatG: 20, carbsG: 400 }, ctx);
    expect(r.errors.some((e) => e.includes('Жиров'))).toBe(true);
  });

  it('отрицательные и пустые значения — ошибка', () => {
    expect(validateManualTargets({ proteinG: -1, fatG: 70, carbsG: 300 }, ctx).errors.length).toBeGreaterThan(0);
    expect(validateManualTargets({ proteinG: NaN, fatG: 70, carbsG: 300 }, ctx).errors.length).toBeGreaterThan(0);
  });
});
