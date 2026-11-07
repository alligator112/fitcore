import { describe, expect, it } from 'vitest';
import { bmrMifflin, calorieTarget, kcalFromMacros, macroTargets, tdeeFromActivity, trainingDayBonus } from './energy';
import { clampLoadIncrease, minKcal } from './safety';
import { acuteChronicRatio, bestE1RM, estimate1RM, roundToPlate, volumeKg, workingSetsCount, type SetLike } from './strength';
import { smoothedTrend, weeklyRate } from './trend';
import { formatWeight, kgToLb, lbToKg } from './units';
import { addDays } from '../time/dates';

describe('энергия: BMR / TDEE', () => {
  it('Миффлин — Сан Жеор, эталонные значения', () => {
    expect(bmrMifflin({ sex: 'male', weightKg: 80, heightCm: 180, age: 30 })).toBe(1780);
    expect(bmrMifflin({ sex: 'female', weightKg: 60, heightCm: 165, age: 30 })).toBeCloseTo(1320.25);
  });

  it('надбавка за тренировку ≈ 3,5 ккал/кг, округление до 10', () => {
    expect(trainingDayBonus(80)).toBe(280);
    expect(trainingDayBonus(57)).toBe(200);
  });

  it('TDEE по коэффициенту активности', () => {
    expect(tdeeFromActivity(1780, 'moderate')).toBeCloseTo(2492);
    expect(tdeeFromActivity(1780, 'sedentary')).toBeCloseTo(2136);
  });
});

describe('энергия: целевая калорийность и ограничители', () => {
  const man = { bmr: 1780, tdee: 2759, sex: 'male' as const, age: 30, weightKg: 80 };

  it('похудение по умолчанию: −0,5% массы в неделю', () => {
    const r = calorieTarget({ ...man, goal: 'lose_fat' });
    expect(r.kcal).toBe(2319);
    expect(r.weeklyRatePct).toBeCloseTo(-0.5, 1);
    expect(r.adjustments).toEqual([]);
  });

  it('поддержание = расход', () => {
    expect(calorieTarget({ ...man, goal: 'maintain' }).kcal).toBe(2759);
  });

  it('слишком агрессивный темп обрезается до 1% и дефицита 25%', () => {
    const r = calorieTarget({ ...man, goal: 'lose_fat', weeklyRatePct: -3 });
    expect(r.kcal).toBe(Math.round(2759 * 0.75));
    expect(r.adjustments.length).toBe(2);
  });

  it('слишком быстрый набор обрезается', () => {
    const r = calorieTarget({ ...man, goal: 'gain_muscle', weeklyRatePct: 2 });
    expect(r.weeklyRatePct).toBeLessThanOrEqual(0.5);
    expect(r.kcal).toBeLessThanOrEqual(Math.round(2759 * 1.2));
  });

  it('никогда не ниже безопасного минимума', () => {
    // миниатюрная женщина, сидячий образ жизни
    const bmr = bmrMifflin({ sex: 'female', weightKg: 45, heightCm: 155, age: 40 });
    const tdee = tdeeFromActivity(bmr, 'sedentary');
    const r = calorieTarget({ bmr, tdee, sex: 'female', age: 40, weightKg: 45, goal: 'lose_fat' });
    expect(r.kcal).toBe(1200);
    expect(r.adjustments.some((a) => a.includes('минимума'))).toBe(true);
  });

  it('до 18 лет — без дефицита', () => {
    const r = calorieTarget({ ...man, age: 16, goal: 'lose_fat', weeklyRatePct: -1 });
    expect(r.kcal).toBe(2759);
    expect(r.weeklyRatePct).toBe(0);
  });

  it('минимум калорий не ниже BMR', () => {
    expect(minKcal('male', 1780)).toBe(1780);
    expect(minKcal('female', 1000)).toBe(1200);
  });

  it('свойство: при любых входных данных норма ≥ минимума', () => {
    for (const sex of ['male', 'female'] as const) {
      for (let w = 40; w <= 200; w += 20) {
        for (const rate of [-5, -1, -0.5, 0, 0.5, 5]) {
          const bmr = bmrMifflin({ sex, weightKg: w, heightCm: 170, age: 35 });
          const tdee = tdeeFromActivity(bmr, 'sedentary');
          const r = calorieTarget({ bmr, tdee, sex, age: 35, weightKg: w, goal: 'lose_fat', weeklyRatePct: rate });
          expect(r.kcal).toBeGreaterThanOrEqual(minKcal(sex, bmr));
        }
      }
    }
  });
});

describe('энергия: БЖУ', () => {
  it('белок по цели, жиры ≥ 0,8 г/кг, углеводы — остаток', () => {
    const m = macroTargets(2319, 80, 'lose_fat');
    expect(m.proteinG).toBe(160);
    expect(m.fatG).toBe(64);
    expect(m.carbsG).toBe(275);
    expect(Math.abs(kcalFromMacros(m) - 2319)).toBeLessThan(10);
  });

  it('при малой калорийности ничего не уходит в минус', () => {
    const m = macroTargets(1000, 120, 'lose_fat');
    expect(m.carbsG).toBe(0);
    expect(m.proteinG).toBeGreaterThan(0);
    expect(Math.abs(kcalFromMacros(m) - 1000)).toBeLessThan(10);
  });
});

describe('сила', () => {
  it('расчётный 1ПМ', () => {
    expect(estimate1RM(100, 5)).toBe(114.6);
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 13)).toBeNull();
    expect(estimate1RM(0, 5)).toBeNull();
    expect(estimate1RM(100, 0)).toBeNull();
    expect(estimate1RM(100, 2.5)).toBeNull();
  });

  const sets: SetLike[] = [
    { setType: 'warmup', weightKg: 60, reps: 10, completed: true },
    { setType: 'working', weightKg: 100, reps: 5, completed: true },
    { setType: 'working', weightKg: 100, reps: 4, completed: true },
    { setType: 'working', weightKg: 110, reps: 3, completed: false },
  ];

  it('объём считает только выполненные рабочие подходы', () => {
    expect(volumeKg(sets)).toBe(900);
    expect(workingSetsCount(sets)).toBe(2);
  });

  it('лучший 1ПМ игнорирует разминку и невыполненные', () => {
    expect(bestE1RM(sets)).toBe(114.6);
    expect(bestE1RM([sets[0]!])).toBeNull();
  });

  it('отношение острой и хронической нагрузки', () => {
    expect(acuteChronicRatio(Array(28).fill(100))).toBe(1);
    expect(acuteChronicRatio([...Array(21).fill(0), ...Array(7).fill(100)])).toBe(4);
    expect(acuteChronicRatio(Array(10).fill(100))).toBeNull();
    expect(acuteChronicRatio(Array(28).fill(0))).toBeNull();
  });

  it('ограничение прироста веса 10%', () => {
    expect(clampLoadIncrease(100, 120)).toBeCloseTo(110);
    expect(clampLoadIncrease(100, 102.5)).toBe(102.5);
  });

  it('округление до блина', () => {
    expect(roundToPlate(101.2)).toBe(100);
    expect(roundToPlate(101.3)).toBe(102.5);
    expect(roundToPlate(101.3, 1.25)).toBe(101.25);
  });
});

describe('тренд веса', () => {
  it('постоянный вес — постоянный тренд', () => {
    const pts = Array.from({ length: 10 }, (_, i) => ({ localDate: addDays('2026-10-01', i), value: 80 }));
    expect(smoothedTrend(pts).every((p) => p.trend === 80)).toBe(true);
  });

  it('скачок воды сглаживается', () => {
    const pts = [
      { localDate: '2026-10-01', value: 80 },
      { localDate: '2026-10-02', value: 82 },
    ];
    const t = smoothedTrend(pts);
    expect(t[1]!.trend).toBeCloseTo(80.2);
  });

  it('пропуск дней даёт новому замеру больший вес', () => {
    const daily = smoothedTrend([
      { localDate: '2026-10-01', value: 80 },
      { localDate: '2026-10-02', value: 78 },
    ]);
    const gap = smoothedTrend([
      { localDate: '2026-10-01', value: 80 },
      { localDate: '2026-10-11', value: 78 },
    ]);
    expect(80 - gap[1]!.trend).toBeGreaterThan(80 - daily[1]!.trend);
  });

  it('несколько замеров за день усредняются, порядок не важен', () => {
    const t = smoothedTrend([
      { localDate: '2026-10-02', value: 81 },
      { localDate: '2026-10-01', value: 80 },
      { localDate: '2026-10-01', value: 82 },
    ]);
    expect(t[0]).toMatchObject({ localDate: '2026-10-01', value: 81 });
    expect(t).toHaveLength(2);
  });

  it('скорость изменения в неделю', () => {
    const pts = Array.from({ length: 60 }, (_, i) => ({ localDate: addDays('2026-09-01', i), value: 90 - 0.1 * i }));
    expect(weeklyRate(smoothedTrend(pts))).toBeCloseTo(-0.7, 1);
    expect(weeklyRate([])).toBeNull();
  });
});

describe('единицы', () => {
  it('кг ↔ фунты', () => {
    expect(kgToLb(100)).toBeCloseTo(220.46, 1);
    expect(lbToKg(kgToLb(82.4))).toBeCloseTo(82.4);
    expect(formatWeight(82.4)).toBe('82,4 кг');
  });
});
