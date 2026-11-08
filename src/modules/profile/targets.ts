/**
 * Расчёт норм КБЖУ — чистая функция без доступа к БД.
 * Возвращает и сами нормы, и полное объяснение расчёта для экрана «Почему такая норма».
 */
import {
  ACTIVITY_FACTORS,
  FAT_MIN_PER_KG,
  PROTEIN_PER_KG,
  bmrMifflin,
  calorieTarget,
  macroTargets,
  tdeeFromActivity,
  trainingDayBonus,
  type ActivityLevel,
  type GoalType,
} from '@/core/calc/energy';
import { isMinor, minKcal, type Sex } from '@/core/calc/safety';
import { ageOn, type LocalDate } from '@/core/time/dates';

export interface TargetInput {
  sex: Sex;
  birthDate: LocalDate;
  heightCm: number;
  activityLevel: ActivityLevel;
  goalType: GoalType;
  /** Желаемый темп, % массы в неделю; null — по умолчанию для цели. */
  weeklyRatePct: number | null;
  weightKg: number;
  /** Откуда взят вес: сглаженный тренд или единственный замер. */
  weightSource: 'trend' | 'latest';
  today: LocalDate;
  /** Расход, уточнённый по реальным данным (адаптивный), — вместо формулы. */
  tdeeOverride?: number;
}

export interface TargetExplanation {
  [key: string]: unknown;
  formula: 'mifflin_st_jeor';
  age: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  weightSource: 'trend' | 'latest';
  bmr: number;
  activityLevel: ActivityLevel;
  activityFactor: number;
  tdee: number;
  goalType: GoalType;
  requestedRatePct: number | null;
  appliedRatePct: number;
  goalKcalDelta: number;
  adjustments: string[];
  minKcal: number;
  proteinPerKg: number;
  fatMinPerKg: number;
  trainingDayKcalDelta: number;
  isMinor: boolean;
}

export interface TargetComputation {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  trainingDayKcalDelta: number;
  explanation: TargetExplanation;
}

export function computeTargets(input: TargetInput): TargetComputation {
  const age = ageOn(input.birthDate, input.today);
  const body = { sex: input.sex, weightKg: input.weightKg, heightCm: input.heightCm, age };
  const bmr = Math.round(bmrMifflin(body));
  const formulaTdee = Math.round(tdeeFromActivity(bmr, input.activityLevel));
  const tdee = input.tdeeOverride ? Math.round(input.tdeeOverride) : formulaTdee;
  const target = calorieTarget({
    tdee,
    bmr,
    sex: input.sex,
    age,
    weightKg: input.weightKg,
    goal: input.goalType,
    weeklyRatePct: input.weeklyRatePct ?? undefined,
  });
  const macros = macroTargets(target.kcal, input.weightKg, input.goalType);
  const trainingDayKcalDelta = trainingDayBonus(input.weightKg);

  return {
    kcal: target.kcal,
    ...macros,
    trainingDayKcalDelta,
    explanation: {
      formula: 'mifflin_st_jeor',
      age,
      sex: input.sex,
      heightCm: input.heightCm,
      weightKg: Math.round(input.weightKg * 10) / 10,
      weightSource: input.weightSource,
      bmr,
      activityLevel: input.activityLevel,
      activityFactor: ACTIVITY_FACTORS[input.activityLevel],
      tdee,
      goalType: input.goalType,
      requestedRatePct: input.weeklyRatePct,
      appliedRatePct: target.weeklyRatePct,
      goalKcalDelta: target.kcal - tdee,
      adjustments: target.adjustments,
      minKcal: minKcal(input.sex, bmr),
      proteinPerKg: PROTEIN_PER_KG[input.goalType],
      fatMinPerKg: FAT_MIN_PER_KG,
      trainingDayKcalDelta,
      isMinor: isMinor(age),
    },
  };
}

/** Норма на конкретный день: в тренировочный день — надбавка к калориям за счёт углеводов. */
export function targetsForDay(
  t: { kcal: number; proteinG: number; fatG: number; carbsG: number; trainingDayKcalDelta: number },
  trainingDay: boolean,
) {
  if (!trainingDay) return { kcal: t.kcal, proteinG: t.proteinG, fatG: t.fatG, carbsG: t.carbsG };
  return {
    kcal: t.kcal + t.trainingDayKcalDelta,
    proteinG: t.proteinG,
    fatG: t.fatG,
    carbsG: t.carbsG + Math.round(t.trainingDayKcalDelta / 4),
  };
}

/** Средняя норма за неделю с учётом числа тренировок. */
export function weeklyAverageKcal(kcal: number, trainingDayKcalDelta: number, trainingDaysPerWeek: number): number {
  const days = Math.min(7, Math.max(0, trainingDaysPerWeek));
  return Math.round(kcal + (trainingDayKcalDelta * days) / 7);
}

export const MANUAL_FAT_MIN_PER_KG = 0.5;

/**
 * Проверка ручной нормы. Калорийность считается из БЖУ.
 * Жёсткие ограничители: калории не ниже безопасного минимума, жиры не ниже 0,5 г/кг.
 */
export function validateManualTargets(
  m: { proteinG: number; fatG: number; carbsG: number },
  ctx: { sex: Sex; bmr: number; weightKg: number },
): { kcal: number; errors: string[] } {
  const errors: string[] = [];
  for (const [k, v] of Object.entries(m)) {
    if (!Number.isFinite(v) || v < 0) errors.push(`Некорректное значение: ${k}`);
  }
  const kcal = Math.round(m.proteinG * 4 + m.fatG * 9 + m.carbsG * 4);
  const floor = minKcal(ctx.sex, ctx.bmr);
  if (kcal < floor) errors.push(`Калорийность ${kcal} ккал ниже безопасного минимума ${floor} ккал.`);
  const fatMin = Math.round(ctx.weightKg * MANUAL_FAT_MIN_PER_KG);
  if (m.fatG < fatMin) errors.push(`Жиров должно быть не меньше ${fatMin} г (0,5 г на кг веса).`);
  return { kcal, errors };
}
