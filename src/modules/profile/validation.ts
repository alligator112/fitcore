/**
 * Проверка данных профиля. Используется и формами (сообщения под полями), и сервисом (защита БД).
 */
import { SAFETY, inRange } from '@/core/calc/safety';
import type { z } from 'zod';
import type { ActivityLevel, Equipment, ExperienceLevel, GoalType, Sex, TrainingLocation } from '@/core/db/schemas';
import { ageOn, isLocalDate, type LocalDate } from '@/core/time/dates';

export interface ProfileFields {
  sex: z.infer<typeof Sex>;
  birthDate: LocalDate;
  heightCm: number;
  activityLevel: z.infer<typeof ActivityLevel>;
  experienceLevel: z.infer<typeof ExperienceLevel>;
  trainingDaysPerWeek: number;
  trainingLocation: z.infer<typeof TrainingLocation>;
  equipment: z.infer<typeof Equipment>[];
  limitations: string | null;
}

export interface GoalFields {
  goalType: z.infer<typeof GoalType>;
  weeklyRatePct: number | null;
  targetWeightKg: number | null;
}

export interface OnboardingInput extends ProfileFields, GoalFields {
  displayName: string;
  weightKg: number;
  timezone?: string;
}

export type FieldErrors = Partial<Record<keyof OnboardingInput, string>>;

export function validateName(name: string): string | undefined {
  const v = name.trim();
  if (!v) return 'Введите имя или никнейм';
  if (v.length > 60) return 'Не длиннее 60 символов';
  return undefined;
}

export function validateProfileFields(p: Partial<ProfileFields>, today: LocalDate): FieldErrors {
  const e: FieldErrors = {};
  if ('sex' in p && p.sex !== 'male' && p.sex !== 'female') e.sex = 'Выберите пол';
  if ('birthDate' in p) {
    if (!p.birthDate || !isLocalDate(p.birthDate)) e.birthDate = 'Укажите дату рождения';
    else {
      const age = ageOn(p.birthDate, today);
      const [min, max] = SAFETY.RANGES.age;
      if (age < min) e.birthDate = `Приложение рассчитано на возраст от ${min} лет`;
      else if (age > max) e.birthDate = 'Проверьте дату рождения';
    }
  }
  if ('heightCm' in p && !inRange(p.heightCm ?? NaN, SAFETY.RANGES.heightCm)) {
    e.heightCm = `Рост от ${SAFETY.RANGES.heightCm[0]} до ${SAFETY.RANGES.heightCm[1]} см`;
  }
  if ('trainingDaysPerWeek' in p) {
    const d = p.trainingDaysPerWeek ?? NaN;
    if (!Number.isInteger(d) || d < 0 || d > 7) e.trainingDaysPerWeek = 'От 0 до 7 дней';
  }
  if ('limitations' in p && p.limitations && p.limitations.length > 1000) e.limitations = 'Не длиннее 1000 символов';
  return e;
}

export function validateWeight(kg: number): string | undefined {
  const [min, max] = SAFETY.RANGES.weightKg;
  if (!inRange(kg, SAFETY.RANGES.weightKg)) return `Вес от ${min} до ${max} кг`;
  return undefined;
}

export function validateGoal(g: GoalFields, currentWeightKg: number | null): FieldErrors {
  const e: FieldErrors = {};
  if (g.weeklyRatePct !== null && (g.weeklyRatePct < -SAFETY.MAX_LOSS_RATE_PCT || g.weeklyRatePct > SAFETY.MAX_GAIN_RATE_PCT)) {
    e.weeklyRatePct = 'Недопустимый темп';
  }
  if (g.targetWeightKg !== null) {
    const err = validateWeight(g.targetWeightKg);
    if (err) e.targetWeightKg = err;
    else if (currentWeightKg !== null) {
      if (g.goalType === 'lose_fat' && g.targetWeightKg >= currentWeightKg) {
        e.targetWeightKg = 'Для снижения веса цель должна быть меньше текущего веса';
      }
      if (g.goalType === 'gain_muscle' && g.targetWeightKg <= currentWeightKg) {
        e.targetWeightKg = 'Для набора цель должна быть больше текущего веса';
      }
    }
  }
  return e;
}

export function validateOnboarding(input: OnboardingInput, today: LocalDate): FieldErrors {
  const e: FieldErrors = { ...validateProfileFields(input, today), ...validateGoal(input, input.weightKg) };
  const nameErr = validateName(input.displayName);
  if (nameErr) e.displayName = nameErr;
  const wErr = validateWeight(input.weightKg);
  if (wErr) e.weightKg = wErr;
  return e;
}

/** Разбор числа, введённого человеком: «82,5» и «82.5» одинаково. Пусто/мусор → NaN. */
export function parseDecimal(raw: string): number {
  const v = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(v)) return NaN;
  return Number(v);
}
