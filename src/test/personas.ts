import { addDays, dateRange, type LocalDate } from '@/core/time/dates';
import { stableId } from '@/core/ids';
import type { MealTypeKey } from '@/modules/nutrition/calc';
import type { OnboardingInput } from '@/modules/profile/validation';
import type { World } from './world';

/**
 * Генератор «персонажей»: виртуальные люди, которые месяцами пользуются приложением
 * через те же сервисы, что и настоящий интерфейс. Случайность детерминирована:
 * одинаковые параметры всегда дают одни и те же данные, поэтому ошибки воспроизводимы.
 */

export type PersonaKind = 'beginner_cut' | 'intermediate_bulk' | 'powerlifter' | 'skipper' | 'incomplete';

export const PERSONAS: PersonaKind[] = ['beginner_cut', 'intermediate_bulk', 'powerlifter', 'skipper', 'incomplete'];

export interface SimResult {
  userId: string;
  start: LocalDate;
  end: LocalDate;
  /** Какие правила аналитики срабатывали за всё время. */
  firedRules: Set<string>;
  /** Отчёты и рекомендации, собранные по ходу, для проверки на мусор вроде NaN. */
  snapshots: unknown[];
}

interface Spec {
  profile: Partial<OnboardingInput>;
  startKg: number;
  /** Изменение веса в неделю, кг. */
  weeklyKg: number;
  /** Доля от нормы калорий. */
  eat: number;
  /** Сколько белка добирать: доля суточных калорий из белковых продуктов. */
  proteinShare: number;
  logsFood: (i: number, dow: number, r: Rng) => boolean;
  weighs: (i: number, dow: number, r: Rng) => boolean;
  checksIn: (i: number, dow: number, r: Rng) => boolean;
  trains: (i: number, dow: number, r: Rng) => boolean;
  /** Ключ программы; null — свободные тренировки. */
  program: string | null;
  lifts: { name: string; startKg: number; sets: number; reps: number; weeklyKg: number }[];
  sleep: number;
}

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIFTS = {
  bench: 'Жим штанги лёжа',
  squat: 'Приседания со штангой',
  deadlift: 'Становая тяга',
  row: 'Тяга штанги в наклоне',
};

const SPECS: Record<PersonaKind, Spec> = {
  beginner_cut: {
    profile: { displayName: 'Новичок', experienceLevel: 'beginner', goalType: 'lose_fat', weightKg: 92, targetWeightKg: 80, trainingDaysPerWeek: 3 },
    startKg: 92,
    weeklyKg: -0.45,
    eat: 0.98,
    proteinShare: 0.4,
    logsFood: () => true,
    weighs: (_, __, r) => r() < 0.85,
    checksIn: (_, __, r) => r() < 0.7,
    trains: (_, dow) => dow === 1 || dow === 3 || dow === 5,
    program: null,
    lifts: [
      { name: LIFTS.squat, startKg: 40, sets: 3, reps: 10, weeklyKg: 2.5 },
      { name: LIFTS.bench, startKg: 35, sets: 3, reps: 10, weeklyKg: 1.25 },
      { name: LIFTS.row, startKg: 35, sets: 3, reps: 10, weeklyKg: 1.25 },
    ],
    sleep: 7.5,
  },
  intermediate_bulk: {
    profile: { displayName: 'Средний', experienceLevel: 'intermediate', goalType: 'gain_muscle', weightKg: 74, targetWeightKg: 80, weeklyRatePct: 0.25, trainingDaysPerWeek: 4 },
    startKg: 74,
    weeklyKg: 0.2,
    eat: 1.0,
    proteinShare: 0.35,
    logsFood: (_, __, r) => r() < 0.95,
    weighs: (_, dow) => dow === 1 || dow === 4,
    checksIn: (_, __, r) => r() < 0.5,
    trains: (_, dow) => dow === 1 || dow === 2 || dow === 4 || dow === 5,
    program: 'upper_lower',
    lifts: [],
    sleep: 7.5,
  },
  powerlifter: {
    profile: { displayName: 'Силовик', experienceLevel: 'advanced', goalType: 'strength', weightKg: 95, targetWeightKg: null, trainingDaysPerWeek: 4 },
    startKg: 95,
    weeklyKg: 0.02,
    eat: 1.0,
    proteinShare: 0.35,
    logsFood: (_, __, r) => r() < 0.9,
    weighs: (_, dow) => dow === 6,
    checksIn: (_, __, r) => r() < 0.8,
    trains: (_, dow) => dow === 1 || dow === 3 || dow === 4 || dow === 6,
    program: null,
    lifts: [
      { name: LIFTS.squat, startKg: 170, sets: 5, reps: 3, weeklyKg: 1.25 },
      { name: LIFTS.bench, startKg: 120, sets: 5, reps: 3, weeklyKg: 1.25 },
      { name: LIFTS.deadlift, startKg: 200, sets: 3, reps: 3, weeklyKg: 1.25 },
    ],
    sleep: 8,
  },
  skipper: {
    profile: { displayName: 'С пропусками', experienceLevel: 'intermediate', goalType: 'maintain', weightKg: 80, targetWeightKg: null, trainingDaysPerWeek: 4 },
    startKg: 80,
    weeklyKg: 0.05,
    eat: 1.1,
    proteinShare: 0.15,
    // две недели из каждых шести человека просто нет
    logsFood: (i, dow, r) => i % 42 >= 14 && dow !== 0 && r() < 0.6,
    weighs: (i, _, r) => i % 42 >= 14 && r() < 0.3,
    checksIn: (i, _, r) => i % 42 >= 14 && r() < 0.4,
    trains: (i, dow, r) => i % 42 >= 14 && (dow === 2 || dow === 5) && r() < 0.6,
    program: null,
    lifts: [
      { name: LIFTS.bench, startKg: 60, sets: 3, reps: 8, weeklyKg: 0 },
      { name: LIFTS.squat, startKg: 70, sets: 3, reps: 8, weeklyKg: 0 },
    ],
    sleep: 5.5,
  },
  incomplete: {
    profile: { displayName: 'Неполные данные', experienceLevel: 'none', goalType: 'health', weightKg: 66, targetWeightKg: null, trainingDaysPerWeek: 2, sex: 'female', heightCm: 165 },
    startKg: 66,
    weeklyKg: 0,
    eat: 0.8,
    proteinShare: 0.2,
    logsFood: (i) => i % 23 === 0,
    weighs: (i) => i % 61 === 0,
    checksIn: () => false,
    trains: () => false,
    program: null,
    lifts: [],
    sleep: 7,
  },
};

const r1 = (v: number) => Math.round(v * 10) / 10;
const plate = (v: number) => Math.round(v / 2.5) * 2.5;

const PROTEIN_FOODS = ['куриная грудка', 'творог', 'яйцо'];
const OTHER_FOODS = ['гречка варёная', 'рис варёный', 'овсяная каша', 'яблоко', 'банан', 'хлеб'];
const MEALS: MealTypeKey[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export async function simulate(w: World, kind: PersonaKind, opts: { end?: LocalDate; days?: number } = {}): Promise<SimResult> {
  const spec = SPECS[kind];
  const end = opts.end ?? '2026-11-01';
  const days = opts.days ?? 180;
  const start = addDays(end, -(days - 1));
  const rng = mulberry32([...kind].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0);

  w.setDate(start);
  const U = await w.onboard(spec.profile);

  const foodCache = new Map<string, { id: string; kcal: number }>();
  async function food(query: string) {
    let f = foodCache.get(query);
    if (!f) {
      const [hit] = await w.nutrition.search(U, query);
      if (!hit) throw new Error(`В базе нет продукта: ${query}`);
      f = { id: hit.id, kcal: hit.per100.kcal100 };
      foodCache.set(query, f);
    }
    return f;
  }

  const exercises = await w.db.exercises.toArray();
  const exerciseId = (name: string) => {
    const e = exercises.find((x) => x.name === name) ?? exercises.find((x) => x.name.startsWith(name));
    if (!e) throw new Error(`В базе нет упражнения: ${name}`);
    return e.id;
  };

  if (spec.program) await w.programs.enroll(U, await stableId(`program:${spec.program}`));

  const firedRules = new Set<string>();
  const snapshots: unknown[] = [];

  for (const [i, date] of dateRange(start, end).entries()) {
    w.setDate(date);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weeks = i / 7;
    const kg = r1(spec.startKg + spec.weeklyKg * weeks + (rng() - 0.5) * 0.8);

    if (spec.logsFood(i, dow, rng)) {
      const target = (await w.profile.getTargetOn(U, date))!.kcal;
      const dayKcal = target * spec.eat * (0.92 + rng() * 0.16);
      const protein = await food(PROTEIN_FOODS[Math.floor(rng() * PROTEIN_FOODS.length)]!);
      await w.nutrition.addEntry(U, { date, mealType: 'lunch', ref: { kind: 'food', id: protein.id }, grams: Math.min(1500, Math.round(((dayKcal * spec.proteinShare) / protein.kcal) * 100)) });
      const rest = dayKcal * (1 - spec.proteinShare);
      for (const mealType of MEALS.filter((m) => m !== 'lunch')) {
        const other = await food(OTHER_FOODS[Math.floor(rng() * OTHER_FOODS.length)]!);
        await w.nutrition.addEntry(U, { date, mealType, ref: { kind: 'food', id: other.id }, grams: Math.min(1500, Math.round(((rest / 3) / other.kcal) * 100)) });
      }
    }

    if (spec.weighs(i, dow, rng)) await w.progress.weight.log(U, kg, date, date);

    if (spec.checksIn(i, dow, rng)) {
      await w.checkins.save(U, date, date, {
        sleepHours: r1(spec.sleep + (rng() - 0.5) * 1.5),
        sleepQuality: 3 + Math.floor(rng() * 3),
        energy: spec.sleep < 6 ? 2 : 3 + Math.floor(rng() * 3),
        stress: 1 + Math.floor(rng() * 4),
        soreness: 1 + Math.floor(rng() * 3),
        steps: 4000 + Math.floor(rng() * 8000),
        note: null,
      });
    }

    if (spec.trains(i, dow, rng)) {
      if (spec.program) {
        // программа закончилась — человек начинает её заново
        if (!(await w.programs.active(U))) await w.programs.enroll(U, await stableId(`program:${spec.program}`));
        await programWorkout(w, U);
      }
      if (!spec.program) {
        await w.workout(
          U,
          spec.lifts.map((l) => ({
            id: exerciseId(l.name),
            sets: Array.from({ length: l.sets }, () => [plate(l.startKg + l.weeklyKg * weeks), l.reps] as [number, number]),
          })),
        );
      }
    }

    if (i % 7 === 6) {
      const list = await w.analytics.run(U);
      for (const x of list) firedRules.add(x.ruleId);
      snapshots.push(list, await w.analytics.weeklyReport(U, addDays(date, -6)));
    }
  }

  for (const x of await w.analytics.run(U)) firedRules.add(x.ruleId);
  return { userId: U, start, end, firedRules, snapshots };
}

const START_KG: Record<string, number> = { barbell: 40, dumbbell: 12, kettlebell: 12, machine: 30, cable: 25, smith: 30, trap_bar: 50, ez_bar: 20, other: 10, pullup_bar: 10 };

async function programWorkout(w: World, U: string) {
  const s = await w.programs.startWorkout(U);
  const view = await w.training.getWorkout(U, s.id);
  for (const b of view.blocks) {
    const t = b.exercise.trackingType;
    for (const set of b.sets) {
      await w.training.updateSet(U, set.id, {
        weightKg: t === 'weight_reps' ? (set.weightKg ?? START_KG[b.exercise.equipment] ?? 20) : null,
        reps: t === 'time' ? null : (set.reps ?? 8),
        durationSec: t === 'time' ? (set.durationSec ?? 30) : null,
        rpe: 8,
        completed: true,
      });
    }
  }
  await w.training.finish(U, s.id);
}
