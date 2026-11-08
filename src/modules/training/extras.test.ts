import { afterEach, describe, expect, it } from 'vitest';
import { stableId } from '@/core/ids';
import { addDays } from '@/core/time/dates';
import { suggestFoods } from '@/modules/nutrition/suggest';
import { forecastGoal } from '@/modules/progress/forecast';
import { backupDue } from '@/modules/analytics/rules';
import type { RuleContext } from '@/modules/analytics/rules';
import { exerciseKey } from '@/modules/training/seed/seed';
import { createWorld, type World } from '@/test/world';
import { platesPerSide, warmupLadder } from './plates';

describe('блины на штангу', () => {
  it('набирает вес тяжёлыми блинами', () => {
    expect(platesPerSide(100, 20)).toEqual({ plates: [25, 15], loadedKg: 100, shortKg: 0 });
    expect(platesPerSide(142.5, 20)).toEqual({ plates: [25, 25, 10, 1.25], loadedKg: 142.5, shortKg: 0 });
  });
  it('вес меньше или равен грифу — только гриф', () => {
    expect(platesPerSide(20, 20).plates).toEqual([]);
    expect(platesPerSide(15, 20).plates).toEqual([]);
  });
  it('если точно не набрать, говорит ближайший вес снизу', () => {
    expect(platesPerSide(101, 20)).toEqual({ plates: [25, 15], loadedKg: 100, shortKg: 1 });
  });
  it('разминка растёт ступенями и не доходит до рабочего веса', () => {
    expect(warmupLadder(100, 20)).toEqual([
      { kg: 20, reps: 10 },
      { kg: 40, reps: 8 },
      { kg: 60, reps: 5 },
      { kg: 80, reps: 3 },
    ]);
  });
  it('лёгкий рабочий вес: ступени не повторяются; пустой гриф — без разминки', () => {
    const steps = warmupLadder(30, 20).map((s) => s.kg);
    expect(new Set(steps).size).toBe(steps.length);
    expect(steps.every((k) => k < 30)).toBe(true);
    expect(warmupLadder(20, 20)).toEqual([]);
  });
});

describe('чем добрать белок', () => {
  const chicken = { id: 'c', name: 'Куриная грудка отварная', per100: { kcal100: 137, protein100: 29.8, fat100: 1.8, carbs100: 0 } };
  const cottage = { id: 't', name: 'Творог 5%', per100: { kcal100: 121, protein100: 17, fat100: 5, carbs100: 1.8 } };
  const raw = { id: 'r', name: 'Куриная грудка сырая', per100: { kcal100: 113, protein100: 23.6, fat100: 1.9, carbs100: 0.4 } };
  const cheese = { id: 'x', name: 'Сыр твёрдый', per100: { kcal100: 350, protein100: 27, fat100: 26, carbs100: 0 } };
  const bread = { id: 'b', name: 'Хлеб', per100: { kcal100: 242, protein100: 8, fat100: 1, carbs100: 49 } };

  it('считает порцию под остаток белка', () => {
    const [i] = suggestFoods({ kcal: 800, proteinG: 45 }, [chicken]);
    expect(i).toEqual({ id: 'c', name: 'Куриная грудка отварная', grams: 150, proteinG: 45, kcal: 206 });
  });
  it('не выходит за оставшиеся калории и не предлагает крошечных порций', () => {
    expect(suggestFoods({ kcal: 100, proteinG: 60 }, [chicken])[0]!.kcal).toBeLessThanOrEqual(100);
    expect(suggestFoods({ kcal: 85, proteinG: 60 }, [cheese])).toEqual([]);
  });
  it('пропускает сырое и нежирнобелковое, сохраняет порядок привычных', () => {
    expect(suggestFoods({ kcal: 900, proteinG: 40 }, [raw, bread, cottage, chicken]).map((i) => i.id)).toEqual(['t', 'c']);
  });
  it('белка хватает или калории кончились — молчит', () => {
    expect(suggestFoods({ kcal: 900, proteinG: 10 }, [chicken])).toEqual([]);
    expect(suggestFoods({ kcal: 50, proteinG: 60 }, [chicken])).toEqual([]);
  });
});

describe('прогноз цели', () => {
  const today = '2026-11-01';
  it('считает дату при движении к цели', () => {
    expect(forecastGoal({ currentKg: 82, targetKg: 80, weeklyRateKg: -0.5, today })).toEqual({ state: 'on_the_way', date: '2026-11-29', weeks: 4 });
  });
  it('работает и на наборе веса', () => {
    expect(forecastGoal({ currentKg: 74, targetKg: 76, weeklyRateKg: 0.25, today })).toEqual({ state: 'on_the_way', date: '2026-12-27', weeks: 8 });
  });
  it('цель достигнута', () => {
    expect(forecastGoal({ currentKg: 80.2, targetKg: 80, weeklyRateKg: -0.5, today })).toEqual({ state: 'reached' });
  });
  it.each([
    ['вес идёт в другую сторону', { currentKg: 82, targetKg: 80, weeklyRateKg: 0.3 }],
    ['вес стоит', { currentKg: 82, targetKg: 80, weeklyRateKg: 0.01 }],
    ['темпа ещё нет', { currentKg: 82, targetKg: 80, weeklyRateKg: null }],
    ['нет цели', { currentKg: 82, targetKg: null, weeklyRateKg: -0.5 }],
    ['слишком далеко', { currentKg: 120, targetKg: 70, weeklyRateKg: -0.1 }],
  ])('без выдумок: %s', (_, input) => {
    expect(forecastGoal({ ...input, today })).toBeNull();
  });
});

describe('напоминание о резервной копии', () => {
  const today = '2026-11-20';
  const ctx = (o: Partial<RuleContext>) => ({ today, since: addDays(today, -30), lastBackup: null, ...o }) as RuleContext;
  it('копии не было или она старая — напоминает', () => {
    expect(backupDue(ctx({}))?.facts[0]).toMatch(/ещё не было/);
    expect(backupDue(ctx({ lastBackup: addDays(today, -14) }))?.facts[0]).toMatch(/14 дн/);
  });
  it('копия свежая или человек только начал — молчит', () => {
    expect(backupDue(ctx({ lastBackup: addDays(today, -13) }))).toBeNull();
    expect(backupDue(ctx({ since: addDays(today, -3) }))).toBeNull();
  });
});

describe('подходы по мышцам и идеи белка', () => {
  let w: World;
  afterEach(async () => {
    await w.db.delete();
  });

  it('основная мышца — целый подход, вспомогательная — половина; старые тренировки не считаются', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const bench = await stableId(exerciseKey('Жим штанги лёжа'));
    await w.workout(U, [{ id: bench, sets: [[60, 8], [60, 8]] }]);
    w.advance(10);
    await w.workout(U, [{ id: bench, sets: [[60, 8], [60, 8], [60, 8]] }]);
    const rows = await w.training.muscleSets(U, addDays(w.today(), -6), w.today());
    const of = (g: string) => rows.find((r) => r.group === g)!.sets;
    expect(of('chest')).toBe(3);
    expect(of('arms')).toBe(1.5); // трицепс
    expect(of('quads')).toBe(0);
  });

  it('предлагает продукт из базы и он записывается в дневник', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const ideas = await w.nutrition.proteinIdeas(U, w.today());
    expect(ideas.length).toBeGreaterThan(0);
    await w.nutrition.addEntry(U, { date: w.today(), mealType: 'snack', ref: { kind: 'food', id: ideas[0]!.id }, grams: ideas[0]!.grams });
    const day = await w.nutrition.getDay(U, w.today());
    expect(day.totals.proteinG).toBeCloseTo(ideas[0]!.proteinG, -1);
  });
});
