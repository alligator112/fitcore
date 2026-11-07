import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { navyBodyFat } from '@/core/calc/body';
import { stableId } from '@/core/ids';
import { exerciseKey } from '../training/seed/seed';
import { createWorld, type World } from '@/test/world';
import { presetPeriods, streaks } from './service';

describe('оценка % жира (формула ВМС США)', () => {
  it('эталонные значения', () => {
    expect(navyBodyFat({ sex: 'male', heightCm: 180, waistCm: 85, neckCm: 38 })).toBeCloseTo(16.1, 0);
    expect(navyBodyFat({ sex: 'female', heightCm: 165, waistCm: 70, neckCm: 32, hipsCm: 95 })).toBeCloseTo(24.9, 0);
  });
  it('нехватка или невозможные данные → null', () => {
    expect(navyBodyFat({ sex: 'female', heightCm: 165, waistCm: 70, neckCm: 32 })).toBeNull(); // нужны бёдра
    expect(navyBodyFat({ sex: 'male', heightCm: 180, waistCm: 35, neckCm: 38 })).toBeNull();
    expect(navyBodyFat({ sex: 'male', heightCm: 0, waistCm: 85, neckCm: 38 })).toBeNull();
  });
});

describe('периоды и серии', () => {
  it('готовые пары периодов', () => {
    expect(presetPeriods('week', '2026-11-08')).toEqual({ a: { from: '2026-11-02', to: '2026-11-08' }, b: { from: '2026-10-26', to: '2026-11-01' } });
    expect(presetPeriods('month', '2026-11-08')).toEqual({ a: { from: '2026-11-01', to: '2026-11-08' }, b: { from: '2026-10-01', to: '2026-10-31' } });
    expect(presetPeriods('30d', '2026-11-08')).toEqual({ a: { from: '2026-10-10', to: '2026-11-08' }, b: { from: '2026-09-10', to: '2026-10-09' } });
    expect(presetPeriods('month', '2026-03-15').b).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('серия дней: сегодня ещё не отмечено — серия не сгорает', () => {
    const d = (date: string, ok: boolean) => ({ date, ok });
    const days = [d('2026-11-01', true), d('2026-11-02', true), d('2026-11-03', false), d('2026-11-04', true), d('2026-11-05', true), d('2026-11-06', true), d('2026-11-07', false)];
    expect(streaks(days, '2026-11-07')).toEqual({ current: 3, best: 3 });
    expect(streaks([...days.slice(0, 6), d('2026-11-07', true)], '2026-11-07')).toEqual({ current: 4, best: 4 });
    expect(streaks(days, '2026-11-09')).toEqual({ current: 0, best: 3 });
  });
});

describe('замеры и самочувствие', () => {
  let w: World;
  let U: string;
  beforeEach(async () => {
    w = await createWorld('2026-11-01');
    U = await w.onboard();
  });
  afterEach(async () => {
    await w.db.delete();
  });

  it('замеры: несколько за раз, проверка диапазонов, будущая дата запрещена', async () => {
    const rows = await w.progress.measurements.log(U, w.today(), w.today(), { waist: 88.4, neck: 39, arm: 36 });
    expect(rows).toHaveLength(3);
    await expect(w.progress.measurements.log(U, w.today(), w.today(), { waist: 10 })).rejects.toThrow(/Талия: от 40/);
    await expect(w.progress.measurements.log(U, '2026-12-01', w.today(), { waist: 80 })).rejects.toThrow(/будущую/);
    await expect(w.progress.measurements.log(U, w.today(), w.today(), {})).rejects.toThrow(/хотя бы один/);
    const latest = await w.progress.measurements.latest(U);
    expect(latest.waist!.value).toBe(88.4);
    // замер (не вес) не меняет норму КБЖУ
    const s = (await w.profile.getState(U))!;
    expect(s.targetHistory).toHaveLength(1);
  });

  it('тело: оценка % жира появляется, когда есть талия и шея', async () => {
    expect((await w.progress.body(U)).navyBodyFat).toBeNull();
    await w.progress.measurements.log(U, w.today(), w.today(), { waist: 85, neck: 38 });
    expect((await w.progress.body(U)).navyBodyFat).toBeCloseTo(16.1, 0);
  });

  it('самочувствие: одна отметка в день (повтор обновляет), проверки', async () => {
    const input = { sleepHours: 7.5, sleepQuality: 4, energy: 3, stress: 2, soreness: 2, steps: null, note: null };
    const a = await w.checkins.save(U, w.today(), w.today(), input);
    const b = await w.checkins.save(U, w.today(), w.today(), { ...input, energy: 5 });
    expect(b.id).toBe(a.id);
    expect((await w.checkins.get(U, w.today()))!.energy).toBe(5);
    await expect(w.checkins.save(U, w.today(), w.today(), { ...input, energy: 6 })).rejects.toThrow(/Энергия/);
    await expect(w.checkins.save(U, w.today(), w.today(), { ...input, sleepHours: 30 })).rejects.toThrow(/Сон/);
    await expect(w.checkins.save(U, w.today(), w.today(), { sleepHours: null, sleepQuality: null, energy: null, stress: null, soreness: null, steps: null, note: null })).rejects.toThrow(/хотя бы один/);
    await expect(w.checkins.save(U, '2026-12-01', w.today(), input)).rejects.toThrow(/будущую/);
  });
});

describe('прогресс: данные всех модулей вместе', () => {
  let w: World;
  let U: string;
  let bench: string;
  let squat: string;
  let buckwheat: string;

  beforeEach(async () => {
    w = await createWorld('2026-10-01');
    U = await w.onboard();
    bench = await stableId(exerciseKey('Жим штанги лёжа'));
    squat = await stableId(exerciseKey('Приседания со штангой'));
    buckwheat = await stableId('food:cereals:Гречка варёная');
    // 4 недели: питание каждый день кроме воскресений, тренировки пн/ср/пт с ростом веса, взвешивания и самочувствие
    for (let day = 0; day < 28; day++) {
      const date = w.today();
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (dow !== 0) await w.nutrition.addEntry(U, { date, mealType: 'lunch', ref: { kind: 'food', id: buckwheat }, grams: 500 + day * 10 });
      if (dow === 1 || dow === 3 || dow === 5) {
        await w.workout(U, [
          { id: bench, sets: [[60 + day, 5], [60 + day, 5]] },
          { id: squat, sets: [[80 + day, 5]] },
        ]);
      }
      if (day % 3 === 0) await w.progress.weight.log(U, 82 - day * 0.05, date, date);
      if (day % 2 === 0) await w.checkins.save(U, date, date, { sleepHours: day < 14 ? 6 : 8, sleepQuality: 3, energy: day < 14 ? 2 : 4, stress: 3, soreness: 2, steps: null, note: null });
      w.advance();
    }
    // сейчас 2026-10-29
  }, 120_000);

  afterEach(async () => {
    await w.db.delete();
  });

  it('регулярность: дни питания, тренировок, отметок; серия; тренировок в неделю против плана', async () => {
    const r = await w.progress.regularity(U, { from: '2026-10-01', to: '2026-10-28' });
    expect(r.totalDays).toBe(28);
    expect(r.foodDays).toBe(24); // 4 воскресенья без записей
    expect(r.trainedDays).toBe(12);
    expect(r.checkinDays).toBe(14);
    expect(r.weighDays).toBe(10);
    expect(r.workoutsPerWeek).toBe(3);
    expect(r.planPerWeek).toBe(3);
    expect(r.foodStreak.best).toBe(6);
  });

  it('дни до начала учёта не считаются пропусками', async () => {
    const r = await w.progress.regularity(U, { from: '2026-09-01', to: '2026-10-28' });
    expect(r.since).toBe('2026-10-01');
    expect(r.totalDays).toBe(28);
    expect(r.days).toHaveLength(58);
  });

  it('сила: частые упражнения и рост расчётного максимума', async () => {
    const s = await w.progress.strength(U);
    expect(s.map((x) => x.exercise.name).sort()).toEqual(['Жим штанги лёжа', 'Приседания со штангой']);
    const b = s.find((x) => x.exercise.id === bench)!;
    expect(b.points).toHaveLength(12);
    expect(b.change).toBeGreaterThan(20);
  });

  it('сравнение периодов: питание, тренировки, самочувствие, сила, вес', async () => {
    const c = await w.progress.compare(U, { from: '2026-10-15', to: '2026-10-28' }, { from: '2026-10-01', to: '2026-10-14' });
    expect(c.a.workouts).toBe(6);
    expect(c.b.workouts).toBe(6);
    expect(c.a.volumeKg).toBeGreaterThan(c.b.volumeKg);
    expect(c.a.nutrition.avgKcal).toBeGreaterThan(c.b.nutrition.avgKcal);
    expect(c.a.sleepAvg).toBe(8);
    expect(c.b.sleepAvg).toBe(6);
    expect(c.a.energyAvg).toBe(4);
    expect(c.a.weightLast!).toBeLessThan(c.b.weightLast!);
    const bs = c.strength.find((x) => x.exercise.id === bench)!;
    expect(bs.a!).toBeGreaterThan(bs.b!);
  });
});
