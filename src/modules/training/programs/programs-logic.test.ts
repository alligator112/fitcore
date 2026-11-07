import { describe, expect, it } from 'vitest';
import { suggest, plateStep, type PastSet, type Prescription, type Rule, type SuggestContext } from './progression';
import { validateProgram, type ValidateExercise } from './validate';

const P = (sets: number, repsMin: number, repsMax: number, extra: Partial<Prescription> = {}): Prescription => ({
  sets,
  repsMin,
  repsMax,
  intensityType: 'weight',
  intensityValue: null,
  ...extra,
});
const S = (w: number | null, r: number, rpe: number | null = null): PastSet => ({ weightKg: w, reps: r, rpe });
const ctx = (rule: Rule, p: Prescription, history: PastSet[][], over: Partial<SuggestContext> = {}): SuggestContext => ({
  rule,
  prescription: p,
  history,
  trackingType: 'weight_reps',
  equipment: 'barbell',
  week: 1,
  ...over,
});

describe('линейная прогрессия', () => {
  const rule: Rule = { type: 'linear', params: { stepKg: 2.5, failLimit: 2, deloadPct: 10 } };

  it('успех → +шаг', () => {
    const s = suggest(ctx(rule, P(3, 5, 5), [[S(60, 5), S(60, 5), S(60, 5)]]));
    expect(s).toMatchObject({ weightKg: 62.5, reps: 5, sets: 3, deload: false });
    expect(s.note).toMatch(/\+2,5 кг/);
  });

  it('провал → тот же вес; два провала подряд → −10%', () => {
    const fail = [S(80, 5), S(80, 4), S(80, 3)];
    expect(suggest(ctx(rule, P(3, 5, 5), [fail])).weightKg).toBe(80);
    const s = suggest(ctx(rule, P(3, 5, 5), [fail, fail]));
    expect(s.weightKg).toBe(72.5);
    expect(s.note).toMatch(/снижение/);
  });

  it('без истории — подбор веса, без цифры', () => {
    const s = suggest(ctx(rule, P(3, 5, 5), []));
    expect(s.weightKg).toBeNull();
    expect(s.note).toMatch(/Подберите/);
  });

  it('безопасность: шаг не больше 10% от веса', () => {
    const big: Rule = { type: 'linear', params: { stepKg: 20 } };
    expect(suggest(ctx(big, P(3, 5, 5), [[S(50, 5), S(50, 5), S(50, 5)]])).weightKg).toBe(55);
    expect(suggest(ctx(big, P(3, 5, 5), [[S(100, 5), S(100, 5), S(100, 5)]])).weightKg).toBe(110);
  });

  it('лёгкий вес: разрешён один минимальный шаг (пустой гриф 20 → 22,5)', () => {
    expect(suggest(ctx(rule, P(3, 5, 5), [[S(20, 5), S(20, 5), S(20, 5)]])).weightKg).toBe(22.5);
  });
});

describe('двойная прогрессия', () => {
  const rule: Rule = { type: 'double', params: {} };

  it('не все подходы на верх диапазона → тот же вес, +1 повтор', () => {
    const s = suggest(ctx(rule, P(3, 8, 12), [[S(40, 10), S(40, 9), S(40, 9)]], { equipment: 'dumbbell' }));
    expect(s).toMatchObject({ weightKg: 40, reps: 10 });
  });

  it('все подходы на верх → +шаг по оборудованию, повторы с низа диапазона', () => {
    expect(suggest(ctx(rule, P(3, 8, 12), [[S(20, 12), S(20, 12), S(20, 12)]], { equipment: 'dumbbell' }))).toMatchObject({ weightKg: 22, reps: 8 });
    expect(suggest(ctx(rule, P(3, 8, 12), [[S(60, 12), S(60, 12), S(60, 12)]], { equipment: 'machine' })).weightKg).toBe(62.5);
  });

  it('упражнения без веса: прогрессия по повторам', () => {
    const s = suggest(ctx(rule, P(3, 5, 10), [[S(null, 7), S(null, 6), S(null, 6)]], { trackingType: 'reps', equipment: 'pullup_bar' }));
    expect(s).toMatchObject({ weightKg: null, reps: 8 });
    const top = suggest(ctx(rule, P(3, 5, 10), [[S(null, 10), S(null, 10), S(null, 10)]], { trackingType: 'reps', equipment: 'pullup_bar' }));
    expect(top.note).toMatch(/усложнить/);
  });
});

describe('процентная волна', () => {
  const rule: Rule = { type: 'percent_wave', params: { weeks: [[70, 5], [75, 5], [80, 3]] } };

  it('вес = % от тренировочного максимума по неделям, округление до блина', () => {
    expect(suggest(ctx(rule, P(4, 5, 5, { intensityType: 'percent_1rm' }), [], { trainingMaxKg: 140, week: 1 }))).toMatchObject({ weightKg: 97.5, reps: 5 });
    expect(suggest(ctx(rule, P(4, 5, 5), [], { trainingMaxKg: 140, week: 3 }))).toMatchObject({ weightKg: 112.5, reps: 3 });
    // за пределами таблицы — последняя неделя
    expect(suggest(ctx(rule, P(4, 5, 5), [], { trainingMaxKg: 140, week: 9 })).reps).toBe(3);
  });

  it('без максимума — оценка по истории (90% от расчётного 1ПМ), иначе просьба указать', () => {
    const s = suggest(ctx(rule, P(4, 5, 5), [[S(100, 5)]], { week: 1 }));
    expect(s.weightKg).toBe(72.5); // 114,6 × 0,9 × 0,7 = 72,2 → 72,5
    expect(suggest(ctx(rule, P(4, 5, 5), [], { week: 1 })).weightKg).toBeNull();
  });
});

describe('прогрессия по RPE', () => {
  const rule: Rule = { type: 'rpe', params: { targetRpe: 8, adjustPctPerRpe: 3 } };

  it('легче цели → вес выше, тяжелее → ниже, без RPE → тот же', () => {
    expect(suggest(ctx(rule, P(3, 5, 5), [[S(100, 5, 6), S(100, 5, 6)]])).weightKg).toBe(105);
    expect(suggest(ctx(rule, P(3, 5, 5), [[S(100, 5, 9.5)]])).weightKg).toBe(95);
    expect(suggest(ctx(rule, P(3, 5, 5), [[S(100, 5)]])).weightKg).toBe(100);
  });

  it('цель берётся из предписания, если задана', () => {
    expect(suggest(ctx(rule, P(3, 5, 5, { intensityType: 'rpe', intensityValue: 7 }), [[S(100, 5, 7)]])).weightKg).toBe(100);
  });
});

describe('разгрузка и мезоцикл', () => {
  const rule: Rule = { type: 'double', params: { deloadWeeks: [5], addSetsPerWeek: 0.5 } };
  const hist = [[S(50, 10), S(50, 10), S(50, 10)]];

  it('подходы растут по неделям, не больше +2', () => {
    expect(suggest(ctx(rule, P(3, 8, 12), hist, { week: 1 })).sets).toBe(3);
    expect(suggest(ctx(rule, P(3, 8, 12), hist, { week: 3 })).sets).toBe(4);
    expect(suggest(ctx(rule, P(3, 8, 12), hist, { week: 4 })).sets).toBe(4);
    expect(suggest(ctx({ ...rule, params: { addSetsPerWeek: 1 } }, P(3, 8, 12), hist, { week: 9 })).sets).toBe(5);
  });

  it('разгрузочная неделя: вдвое меньше подходов и −15% веса', () => {
    const s = suggest(ctx(rule, P(3, 8, 12), hist, { week: 5 }));
    expect(s).toMatchObject({ deload: true, sets: 2, weightKg: 42.5 });
    expect(s.note).toMatch(/Разгрузочная/);
  });
});

it('шаг веса по оборудованию', () => {
  expect(plateStep('barbell')).toBe(2.5);
  expect(plateStep('dumbbell')).toBe(2);
  expect(plateStep('bodyweight')).toBe(0.5);
});

describe('проверка программы', () => {
  const E = (primaryMuscle: string, movementPattern: string, sets = 3, secondary: string[] = []): ValidateExercise => ({
    primaryMuscle,
    secondaryMuscles: secondary,
    movementPattern,
    trackingType: 'weight_reps',
    sets,
    repsMin: 8,
    repsMax: 12,
  });
  const balanced = [
    E('quads', 'squat'),
    E('hamstrings', 'hinge'),
    E('chest', 'horizontal_push', 3, ['triceps']),
    E('lats', 'vertical_pull', 3, ['biceps']),
    E('front_delts', 'vertical_push'),
    E('upper_back', 'horizontal_pull'),
  ];

  it('сбалансированная фулбоди 3×/нед — без ошибок и предупреждений', () => {
    const r = validateProgram({ name: 'Фулбоди', daysPerWeek: 3, days: [{ name: 'A', exercises: balanced }] });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.weeklySets.chest).toBe(9);
    expect(r.weeklySets.arms).toBe(9); // доп. мышцы с весом 0,5: (3+3)×3×0,5
  });

  it('цикл из 2 дней при 3 тренировках в неделю: каждый день 1,5 раза', () => {
    const r = validateProgram({ name: 'А/Б', daysPerWeek: 3, days: [{ name: 'A', exercises: balanced }, { name: 'B', exercises: balanced }] });
    expect(r.weeklySets.chest).toBe(9);
  });

  it('структурные ошибки блокируют', () => {
    expect(validateProgram({ name: '', daysPerWeek: 3, days: [] }).errors.length).toBeGreaterThanOrEqual(2);
    expect(validateProgram({ name: 'x', daysPerWeek: 3, days: [{ name: 'A', exercises: [] }] }).errors[0]).toMatch(/нет упражнений/);
    expect(validateProgram({ name: 'x', daysPerWeek: 8, days: [{ name: 'A', exercises: balanced }] }).errors[0]).toMatch(/от 1 до 7/);
    expect(validateProgram({ name: 'x', daysPerWeek: 3, days: [{ name: 'A', exercises: [{ ...balanced[0]!, repsMin: 12, repsMax: 8 }] }] }).errors[0]).toMatch(/диапазон/);
  });

  it('предупреждения: только жимы, нет ног, длинная тренировка, мало объёма', () => {
    const pushOnly = validateProgram({ name: 'x', daysPerWeek: 1, days: [{ name: 'A', exercises: [E('chest', 'horizontal_push', 16), E('front_delts', 'vertical_push', 10), E('triceps', 'isolation', 10)] }] });
    const text = pushOnly.warnings.join(' ');
    expect(text).toMatch(/нет тяг/);
    expect(text).toMatch(/Нет упражнений на ноги/);
    expect(text).toMatch(/слишком длинной/);
    expect(text).toMatch(/Спина: 0 подх/);
    expect(text).toMatch(/разбить на два дня/);
  });

  it('нет задней цепи при наличии приседа', () => {
    const r = validateProgram({ name: 'x', daysPerWeek: 3, days: [{ name: 'A', exercises: balanced.filter((e) => e.movementPattern !== 'hinge') }] });
    expect(r.warnings.join(' ')).toMatch(/заднюю цепь/);
  });
});
