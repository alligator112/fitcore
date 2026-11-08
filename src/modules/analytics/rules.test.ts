import { describe, expect, it } from 'vitest';
import type { DailyCheckin, DailySummary } from '@/core/db/schemas';
import { addDays } from '@/core/time/dates';
import { estimateTdee } from './adaptive';
import {
  adaptiveTdee,
  goalTrend,
  imbalance,
  insufficientData,
  loadSpike,
  lowProtein,
  missedWorkouts,
  poorRecovery,
  progressStreak,
  runRules,
  stalls,
  type RuleContext, measurementsDue } from './rules';

const TODAY = '2026-11-08';
const U = '11111111-1111-4111-8111-111111111111';

function day(offset: number, over: Partial<DailySummary> = {}): DailySummary {
  const d = addDays(TODAY, offset);
  return {
    id: crypto.randomUUID(),
    createdAt: '2026-11-08T00:00:00.000Z',
    updatedAt: '2026-11-08T00:00:00.000Z',
    deletedAt: null,
    userId: U,
    localDate: d,
    kcal: 2000,
    proteinG: 150,
    fatG: 60,
    carbsG: 200,
    mealsCount: 3,
    targetKcal: 2000,
    targetProteinG: 150,
    trained: false,
    workoutVolumeKg: 0,
    workingSets: 0,
    avgRpe: null,
    weightKg: null,
    weightTrendKg: null,
    sleepHours: null,
    energy: null,
    soreness: null,
    steps: null,
    computedAt: '2026-11-08T00:00:00.000Z',
    ...over,
  };
}

function checkin(offset: number, over: Partial<DailyCheckin>): DailyCheckin {
  return {
    id: crypto.randomUUID(),
    createdAt: '2026-11-08T00:00:00.000Z',
    updatedAt: '2026-11-08T00:00:00.000Z',
    deletedAt: null,
    userId: U,
    localDate: addDays(TODAY, offset),
    sleepHours: 8,
    sleepQuality: 4,
    energy: 4,
    stress: 2,
    soreness: 2,
    steps: null,
    note: null,
    ...over,
  };
}

/** Благополучный пользователь: всё в порядке → ни одного предупреждения. */
function ctx(over: Partial<RuleContext> = {}): RuleContext {
  return {
    today: TODAY,
    since: addDays(TODAY, -60),
    age: 30,
    goalType: 'lose_fat',
    trainingDaysPerWeek: 3,
    weightKg: 80,
    target: { kcal: 2000, proteinG: 150, source: 'formula', tdee: 2440, minKcal: 1780 },
    summaries: Array.from({ length: 42 }, (_, i) => day(i - 41, { trained: i % 2 === 0, workoutVolumeKg: i % 2 === 0 ? 5000 : 0 })),
    exercises: [],
    patternSets: { push: 12, pull: 12, legs: 10, hinge: 8 },
    weightRate: { kgPerWeek: -0.4, spanDays: 21, weighIns: 8 },
    checkins: [],
    adaptive: null,
    lastMeasurement: addDays(TODAY, -3),
    lastBackup: addDays(TODAY, -3),
    ...over,
  };
}

describe('правила: благополучный сценарий', () => {
  it('всё в порядке — правила молчат', () => {
    expect(runRules(ctx())).toEqual([]);
  });
});

describe('мало данных о питании', () => {
  it('срабатывает при < 4 дней записей из 7', () => {
    const s = ctx().summaries.map((x) => (x.localDate > addDays(TODAY, -7) ? { ...x, mealsCount: x.localDate.endsWith('8') ? 2 : 0 } : x));
    const r = insufficientData(ctx({ summaries: s }));
    expect(r?.ruleId).toBe('insufficient_data');
    expect(r?.message).toMatch(/1 день/);
  });
  it('молчит в первую неделю использования', () => {
    expect(insufficientData(ctx({ since: addDays(TODAY, -3), summaries: [] }))).toBeNull();
  });
});

describe('белок', () => {
  const low = (p: number) => ctx().summaries.map((x) => (x.localDate > addDays(TODAY, -7) ? { ...x, proteinG: p } : x));
  it('5+ дней ниже 80% нормы → совет', () => {
    const r = lowProtein(ctx({ summaries: low(90) }));
    expect(r?.title).toBe('Белка меньше нормы');
    expect(r?.facts.join(' ')).toMatch(/1,1 г\/кг/);
    expect(r?.confidence).toBe('high');
  });
  it('85% нормы — не недобор; без нормы — молчит', () => {
    expect(lowProtein(ctx({ summaries: low(128) }))).toBeNull();
    expect(lowProtein(ctx({ summaries: low(90), target: null }))).toBeNull();
  });
});

describe('вес и цель', () => {
  it('похудение, а вес растёт → предупреждение с причиной по калориям', () => {
    const s = ctx().summaries.map((x) => ({ ...x, kcal: 2400 }));
    const r = goalTrend(ctx({ weightRate: { kgPerWeek: 0.3, spanDays: 21, weighIns: 6 }, summaries: s }));
    expect(r?.key).toBe('up_while_losing');
    expect(r?.message).toMatch(/больше нормы/);
  });
  it('набор, а вес падает', () => {
    expect(goalTrend(ctx({ goalType: 'gain_muscle', weightRate: { kgPerWeek: -0.3, spanDays: 21, weighIns: 6 } }))?.key).toBe('down_while_gaining');
  });
  it('слишком быстрое снижение (> 1% в неделю)', () => {
    const r = goalTrend(ctx({ weightRate: { kgPerWeek: -1.2, spanDays: 21, weighIns: 8 } }));
    expect(r?.key).toBe('too_fast');
  });
  it('мало взвешиваний или короткий период — молчит', () => {
    expect(goalTrend(ctx({ weightRate: { kgPerWeek: 0.5, spanDays: 10, weighIns: 6 } }))).toBeNull();
    expect(goalTrend(ctx({ weightRate: { kgPerWeek: 0.5, spanDays: 21, weighIns: 3 } }))).toBeNull();
  });
});

describe('напоминание о замерах', () => {
  it('давно не мерились или не мерились вообще — напоминает', () => {
    expect(measurementsDue(ctx({ lastMeasurement: addDays(TODAY, -21) }))?.facts[0]).toMatch(/21 дн/);
    expect(measurementsDue(ctx({ lastMeasurement: null }))?.facts[0]).toMatch(/ещё не было/);
  });
  it('недавно мерились или только начали — молчит', () => {
    expect(measurementsDue(ctx({ lastMeasurement: addDays(TODAY, -20) }))).toBeNull();
    expect(measurementsDue(ctx({ lastMeasurement: null, since: addDays(TODAY, -10) }))).toBeNull();
  });
});

describe('застой', () => {
  const ex = (bests: number[], lastDaysAgo = 2, step = 7) => ({
    id: 'e1',
    name: 'Жим штанги лёжа',
    sessions: bests.map((b, i) => ({ date: addDays(TODAY, -lastDaysAgo - (bests.length - 1 - i) * step), best: b })),
  });
  it('3 тренировки и 2 недели без роста → совет; причина — белок', () => {
    const s = ctx().summaries.map((x) => ({ ...x, proteinG: 90 }));
    const r = stalls(ctx({ exercises: [ex([90, 95, 100, 98, 100, 99])], summaries: s }));
    expect(r).toHaveLength(1);
    expect(r[0]!.message).toMatch(/белка/);
    expect(r[0]!.link).toBe('/training/exercise/e1');
  });
  it('рост есть — нет застоя; мало тренировок — молчит; давно не делали — не застой', () => {
    expect(stalls(ctx({ exercises: [ex([90, 95, 100, 98, 101, 99])] }))).toEqual([]);
    expect(stalls(ctx({ exercises: [ex([90, 95, 94, 93])] }))).toEqual([]);
    expect(stalls(ctx({ exercises: [ex([90, 95, 100, 98, 100, 99], 40)] }))).toEqual([]);
  });
  it('три тренировки за одну неделю — ещё не застой', () => {
    expect(stalls(ctx({ exercises: [ex([90, 95, 100, 98, 100, 99], 2, 2)] }))).toEqual([]);
  });
});

describe('резкий рост нагрузки', () => {
  it('неделя в 2+ раза тяжелее обычного → предупреждение', () => {
    const s = Array.from({ length: 42 }, (_, i) => day(i - 41, { workoutVolumeKg: i >= 35 ? (i % 2 ? 9000 : 0) : i % 3 === 0 ? 3000 : 0 }));
    const r = loadSpike(ctx({ summaries: s }));
    expect(r?.severity).toBe('warning');
  });
  it('ровная нагрузка — молчит; меньше 4 недель учёта — молчит', () => {
    expect(loadSpike(ctx())).toBeNull();
    expect(loadSpike(ctx({ since: addDays(TODAY, -20) }))).toBeNull();
  });
});

describe('пропуски тренировок', () => {
  it('2 из 6 запланированных → совет', () => {
    const s = ctx().summaries.map((x) => ({ ...x, trained: x.localDate === addDays(TODAY, -2) || x.localDate === addDays(TODAY, -9) }));
    expect(missedWorkouts(ctx({ summaries: s }))?.message).toMatch(/2 из 6/);
  });
  it('по плану — молчит; план 0 — молчит', () => {
    expect(missedWorkouts(ctx())).toBeNull();
    expect(missedWorkouts(ctx({ trainingDaysPerWeek: 0, summaries: ctx().summaries.map((x) => ({ ...x, trained: false })) }))).toBeNull();
  });
});

describe('восстановление', () => {
  it('плохой сон + низкая энергия 2 дня → облегчить тренировку, без диагнозов', () => {
    const r = poorRecovery(ctx({ checkins: [checkin(-1, { sleepHours: 5, energy: 2 }), checkin(0, { sleepHours: 5.5, energy: 2 })] }));
    expect(r?.severity).toBe('warning');
    expect(r?.message).toMatch(/облегчить/);
    expect(r?.message).toMatch(/врачу/);
  });
  it('один признак, одна отметка или старые отметки — молчит', () => {
    expect(poorRecovery(ctx({ checkins: [checkin(-1, { sleepHours: 5 }), checkin(0, { sleepHours: 5.5 })] }))).toBeNull();
    expect(poorRecovery(ctx({ checkins: [checkin(0, { sleepHours: 5, energy: 1 })] }))).toBeNull();
    expect(poorRecovery(ctx({ checkins: [checkin(-5, { sleepHours: 5, energy: 1 }), checkin(-4, { sleepHours: 5, energy: 1 })] }))).toBeNull();
  });
});

describe('прогресс и баланс', () => {
  it('три роста подряд и новый максимум → позитивное наблюдение', () => {
    const r = progressStreak(ctx({ exercises: [{ id: 'e1', name: 'Присед', sessions: [80, 85, 90, 95].map((b, i) => ({ date: addDays(TODAY, -9 + i * 3), best: b })) }] }));
    expect(r[0]?.severity).toBe('info');
    expect(r[0]?.message).toMatch(/\+15 кг/);
  });
  it('жимов вдвое больше тяг → совет; ноги без наклонов → совет', () => {
    expect(imbalance(ctx({ patternSets: { push: 20, pull: 8, legs: 10, hinge: 6 } }))?.key).toBe('push_pull');
    expect(imbalance(ctx({ patternSets: { push: 10, pull: 10, legs: 12, hinge: 0 } }))?.key).toBe('posterior');
    expect(imbalance(ctx({ patternSets: { push: 4, pull: 0, legs: 0, hinge: 0 } }))).toBeNull();
  });
});

describe('адаптивный расход', () => {
  const days = (kcal: number, n = 21, logged = n) => Array.from({ length: n }, (_, i) => ({ date: addDays(TODAY, i - n + 1), kcal, logged: i < logged }));
  const trend = (start: number, perDay: number, n = 21) => Array.from({ length: n }, (_, i) => ({ localDate: addDays(TODAY, i - n + 1), trend: start + perDay * i }));

  it('вес стоит → расход = потребление', () => {
    const e = estimateTdee({ days: days(2500), trend: trend(80, 0), weighIns: 8 });
    expect(e?.tdee).toBe(2500);
    expect(e?.confidence).toBe('high');
  });
  it('худеет 0,5 кг/нед при 2000 ккал → расход ≈ 2550', () => {
    const e = estimateTdee({ days: days(2000), trend: trend(80, -0.5 / 7), weighIns: 8 });
    expect(e!.tdee).toBeGreaterThan(2500);
    expect(e!.tdee).toBeLessThan(2600);
  });
  it('мало дней с питанием или взвешиваний → нет оценки; неправдоподобно → нет оценки', () => {
    expect(estimateTdee({ days: days(2500, 21, 10), trend: trend(80, 0), weighIns: 8 })).toBeNull();
    expect(estimateTdee({ days: days(2500), trend: trend(80, 0), weighIns: 3 })).toBeNull();
    expect(estimateTdee({ days: days(800), trend: trend(80, 0), weighIns: 8 })).toBeNull();
  });
  it('предложение новой нормы: сохраняет поправку цели и не опускается ниже минимума', () => {
    const a = { tdee: 2800, avgIntake: 2800, loggedDays: 20, windowDays: 21, weightChangeKg: 0, spanDays: 20, confidence: 'high' as const };
    const r = adaptiveTdee(ctx({ adaptive: a }));
    expect(r?.action).toEqual({ type: 'apply_adaptive_targets', tdee: 2800, kcal: 2360 }); // 2800 − 440
    const low = adaptiveTdee(ctx({ adaptive: { ...a, tdee: 1900 } }));
    expect(low?.action?.kcal).toBe(1780); // 1900 − 440 = 1460 → безопасный минимум 1780
    expect(low?.facts.join(' ')).toMatch(/безопасным минимумом/);
  });
  it('разница меньше 150 ккал или ручная норма — молчит', () => {
    const a = { tdee: 2500, avgIntake: 2500, loggedDays: 20, windowDays: 21, weightChangeKg: 0, spanDays: 20, confidence: 'high' as const };
    expect(adaptiveTdee(ctx({ adaptive: a }))).toBeNull();
    expect(adaptiveTdee(ctx({ adaptive: { ...a, tdee: 3000 }, target: { kcal: 2000, proteinG: 150, source: 'manual', tdee: 2440, minKcal: 1780 } }))).toBeNull();
  });
});
