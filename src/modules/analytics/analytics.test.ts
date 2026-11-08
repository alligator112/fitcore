import { afterEach, describe, expect, it } from 'vitest';
import { stableId } from '@/core/ids';
import { addDays } from '@/core/time/dates';
import { exerciseKey } from '../training/seed/seed';
import { createWorld, type World } from '@/test/world';

let w: World;
afterEach(async () => {
  await w?.db.delete();
});

const food = (name: string) => stableId(name);

describe('дневные сводки', () => {
  it('одновременный пересчёт одних и тех же дней не падает и не плодит строки', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const to = w.today();
    const from = addDays(to, -6);
    await Promise.all([
      w.analytics.aggregator.rebuild(U, from, to),
      w.analytics.aggregator.rebuild(U, from, to),
      w.analytics.aggregator.ensure(U, to, 7, from),
      w.analytics.aggregator.computeDay(U, to),
    ]);
    expect(await w.db.dailySummaries.count()).toBe(7);
  });

  it('собирают питание, норму, тренировку, вес и самочувствие; пересчитываются по событиям', async () => {
    w = await createWorld('2026-11-01');
    const off = w.withAnalyticsSubscriptions();
    const U = await w.onboard();
    const d = w.today();
    await w.nutrition.addEntry(U, { date: d, mealType: 'lunch', ref: { kind: 'food', id: await food('food:cereals:Гречка варёная') }, grams: 300 });
    await w.workout(U, [{ id: await stableId(exerciseKey('Жим штанги лёжа')), sets: [[60, 8], [60, 8], [60, 8]] }]);
    await w.checkins.save(U, d, d, { sleepHours: 7, sleepQuality: 4, energy: 4, stress: 2, soreness: 3, steps: 8000, note: null });
    const [s] = await w.analytics.aggregator.range(U, d, d);
    expect(s).toMatchObject({ kcal: 330, mealsCount: 1, trained: true, workoutVolumeKg: 1440, workingSets: 3, weightKg: 82, sleepHours: 7, energy: 4, soreness: 3, steps: 8000 });
    // тренировочный день — норма повышена
    expect(s!.targetKcal).toBeGreaterThan((await w.profile.getTargetOn(U, d))!.kcal);
    off();
  });

  it('новое взвешивание пересчитывает тренд в последующих днях', async () => {
    w = await createWorld('2026-11-01');
    const off = w.withAnalyticsSubscriptions();
    const U = await w.onboard();
    await w.analytics.aggregator.rebuild(U, '2026-11-01', '2026-11-01');
    w.setDate('2026-11-05');
    await w.analytics.aggregator.rebuild(U, '2026-11-01', '2026-11-05');
    const before = (await w.analytics.aggregator.range(U, '2026-11-05', '2026-11-05'))[0]!.weightTrendKg;
    await w.progress.weight.log(U, 78, '2026-11-03', '2026-11-05');
    const after = (await w.analytics.aggregator.range(U, '2026-11-05', '2026-11-05'))[0]!.weightTrendKg;
    expect(after!).toBeLessThan(before!);
    off();
  });
});

describe('устойчивость сводок', () => {
  it('изменение без события (как при импорте) подхватывается при следующем анализе', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    await w.analytics.run(U);
    expect((await w.analytics.aggregator.range(U, w.today(), w.today()))[0]!.trained).toBe(false);
    // тренировка записана в обход событий
    const s = await w.repos.workoutSessions.create({ userId: U, userProgramId: null, programDayId: null, localDate: w.today(), startedAt: '2026-11-01T17:00:00.000Z', endedAt: '2026-11-01T18:00:00.000Z', status: 'completed', sessionRpe: null, note: null });
    void s;
    w.advance(3);
    await w.analytics.run(U);
    expect((await w.analytics.aggregator.range(U, '2026-11-01', '2026-11-01'))[0]!.trained).toBe(true);
  });
});

describe('выводы: жизненный цикл', () => {
  it('недобор белка: появляется, не дублируется, отклонённый не возвращается, исчезает, когда исправлено', async () => {
    w = await createWorld('2026-10-20');
    const U = await w.onboard();
    const bread = await food('food:bakery:Хлеб пшеничный');
    for (let i = 0; i < 8; i++) {
      await w.nutrition.addEntry(U, { date: w.today(), mealType: 'lunch', ref: { kind: 'food', id: bread }, grams: 600 }); // 49 г белка при норме ~164
      w.advance();
    }
    w.advance(-1);
    let list = await w.analytics.run(U);
    const protein = list.filter((i) => i.ruleId === 'low_protein');
    expect(protein).toHaveLength(1);
    expect(protein[0]!.facts.join(' ')).toMatch(/норма/);
    // повторный запуск — та же запись, не новая
    list = await w.analytics.run(U);
    expect(list.filter((i) => i.ruleId === 'low_protein')).toHaveLength(1);
    expect((await w.repos.insights.where('userId', U)).filter((i) => i.ruleId === 'low_protein')).toHaveLength(1);

    await w.analytics.dismiss(U, protein[0]!.id, 'я вегетарианец');
    list = await w.analytics.run(U);
    expect(list.some((i) => i.ruleId === 'low_protein')).toBe(false);
    const stored = (await w.repos.insights.where('userId', U)).find((i) => i.ruleId === 'low_protein')!;
    expect(stored).toMatchObject({ status: 'dismissed', feedback: 'я вегетарианец' });
  }, 60_000);

  it('устаревает, когда условие ушло', async () => {
    w = await createWorld('2026-10-20');
    const U = await w.onboard();
    const bread = await food('food:bakery:Хлеб пшеничный');
    const chicken = await food('food:poultry:Куриная грудка варёная');
    const start = w.today();
    for (let i = 0; i < 7; i++) {
      await w.nutrition.addEntry(U, { date: addDays(start, i), mealType: 'lunch', ref: { kind: 'food', id: bread }, grams: 600 });
    }
    w.setDate(addDays(start, 6));
    expect((await w.analytics.run(U)).some((i) => i.ruleId === 'low_protein')).toBe(true);
    // следующие 7 дней — белка достаточно
    for (let i = 7; i < 14; i++) {
      await w.nutrition.addEntry(U, { date: addDays(start, i), mealType: 'lunch', ref: { kind: 'food', id: chicken }, grams: 600 });
    }
    w.setDate(addDays(start, 13));
    expect((await w.analytics.run(U)).some((i) => i.ruleId === 'low_protein')).toBe(false);
    expect((await w.repos.insights.where('userId', U)).find((i) => i.ruleId === 'low_protein')!.status).toBe('expired');
  }, 60_000);

  it('плохое восстановление по отметкам самочувствия', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    await w.checkins.save(U, '2026-11-01', '2026-11-01', { sleepHours: 5, sleepQuality: 2, energy: 2, stress: 3, soreness: 4, steps: null, note: null });
    w.advance();
    await w.checkins.save(U, w.today(), w.today(), { sleepHours: 5.5, sleepQuality: 2, energy: 1, stress: 3, soreness: 4, steps: null, note: null });
    const list = await w.analytics.run(U);
    expect(list[0]!.ruleId).toBe('poor_recovery'); // предупреждения — первыми
  });
});

describe('уточнённый расход калорий', () => {
  it('3 недели: ест 2700 ккал, вес стоит → предложение новой нормы; «Применить» ставит её в профиль', async () => {
    w = await createWorld('2026-10-01');
    const U = await w.onboard({ goalType: 'maintain', weeklyRatePct: null, targetWeightKg: null });
    const formula = (await w.profile.getState(U))!.target!;
    expect(formula.kcal).toBe(2340); // формула: 1800 × 1,3 — поддержание
    const buckwheat = await food('food:cereals:Гречка варёная');
    for (let i = 0; i < 22; i++) {
      const d = w.today();
      await w.nutrition.addEntry(U, { date: d, mealType: 'lunch', ref: { kind: 'food', id: buckwheat }, grams: 2450 }); // ≈ 2695 ккал
      if (i % 2 === 0) await w.progress.weight.log(U, 82 + (i % 4 ? 0.2 : -0.2), d, d);
      w.advance();
    }
    w.advance(-1);
    const list = await w.analytics.run(U);
    const ins = list.find((i) => i.ruleId === 'adaptive_tdee');
    expect(ins).toBeDefined();
    const action = ins!.action as { tdee: number; kcal: number };
    expect(action.tdee).toBeGreaterThan(2600);
    expect(action.tdee).toBeLessThan(2800);

    await w.analytics.accept(U, ins!.id);
    const t = (await w.profile.getState(U))!.target!;
    expect(t.source).toBe('adaptive');
    expect(t.kcal).toBe(action.kcal);
    expect(t.explanation).toMatchObject({ adaptive: true, formulaTdee: 2340 });

    // новое взвешивание не сбрасывает уточнённую норму, смена цели — сбрасывает
    w.advance();
    await w.progress.weight.log(U, 81.5, w.today(), w.today());
    expect((await w.profile.getState(U))!.target!.source).toBe('adaptive');
    w.advance();
    await w.profile.changeGoal(U, { goalType: 'gain_muscle', weeklyRatePct: 0.25, targetWeightKg: null });
    expect((await w.profile.getState(U))!.target!.source).toBe('formula');
    // повторно то же предложение сразу не появляется
    expect((await w.analytics.run(U)).filter((i) => i.ruleId === 'adaptive_tdee' && i.status === 'new')).toHaveLength(0);
  }, 120_000);
});

describe('застой с причиной и недельный отчёт', () => {
  it('жим стоит две недели при недоборе белка → застой с причиной; отчёт за неделю', async () => {
    w = await createWorld('2026-10-05'); // понедельник
    const U = await w.onboard({ goalType: 'gain_muscle', weeklyRatePct: 0.25, targetWeightKg: null });
    const bench = await stableId(exerciseKey('Жим штанги лёжа'));
    const bread = await food('food:bakery:Хлеб пшеничный');
    const bests = [80, 82.5, 85, 85, 82.5, 85, 85, 82.5, 85, 82.5, 85];
    for (let i = 0; i < 21; i++) {
      const d = w.today();
      await w.nutrition.addEntry(U, { date: d, mealType: 'lunch', ref: { kind: 'food', id: bread }, grams: 700 });
      if (i % 2 === 0) await w.workout(U, [{ id: bench, sets: [[bests[i / 2]!, 5], [bests[i / 2]!, 5]] }]);
      w.advance();
    }
    w.advance(-1); // воскресенье 2026-10-25
    const list = await w.analytics.run(U);
    const stall = list.find((i) => i.ruleId === 'stall');
    expect(stall?.title).toBe('Жим штанги лёжа: застой');
    expect(stall?.message).toMatch(/белка/);

    w.advance(); // понедельник — отчёт за прошлую неделю 19–25 октября
    const r = await w.analytics.weeklyReport(U);
    expect(r.from).toBe('2026-10-19');
    expect(r.to).toBe('2026-10-25');
    expect(r.workouts).toBe(4); // 19, 21, 23 и 25 октября
    expect(r.plan).toBe(3);
    expect(r.loggedDays).toBe(7);
    expect(r.avgKcal).toBe(1694); // 700 г хлеба × 2,42
    expect(r.avgProteinG).toBe(57);
    expect(r.insights.length).toBeGreaterThan(0);
  }, 120_000);
});
