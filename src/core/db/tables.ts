/**
 * Реестр таблиц — единое место, откуда берутся:
 *  - схема хранения Dexie (индексы),
 *  - схема валидации Zod (при записи и импорте),
 *  - модуль-владелец (только он пишет в таблицу).
 *
 * Новая таблица = одна строка здесь + новая версия схемы в database.ts.
 */
import type { z } from 'zod';
import * as S from './schemas';

export type ModuleName =
  | 'core'
  | 'profile'
  | 'nutrition'
  | 'training'
  | 'progress'
  | 'recovery'
  | 'analytics';

interface TableDef {
  schema: z.ZodType;
  /** Индексы Dexie: первый — первичный ключ. */
  indexes: string;
  owner: ModuleName;
  /** Производная таблица — можно удалить и пересчитать. */
  derived?: boolean;
  /** Служебная таблица без полей BaseEntity (нет мягкого удаления). */
  system?: boolean;
}

export const TABLES = {
  // Профиль
  users: { schema: S.UserSchema, indexes: 'id', owner: 'profile' },
  userProfiles: { schema: S.UserProfileSchema, indexes: 'id, userId, [userId+effectiveFrom]', owner: 'profile' },
  goals: { schema: S.GoalSchema, indexes: 'id, userId, [userId+startedAt], [userId+status]', owner: 'profile' },
  nutritionTargets: { schema: S.NutritionTargetSchema, indexes: 'id, userId, [userId+effectiveFrom]', owner: 'profile' },

  // Питание
  foods: { schema: S.FoodSchema, indexes: 'id, ownerUserId, name, barcode, category', owner: 'nutrition' },
  foodPortions: { schema: S.FoodPortionSchema, indexes: 'id, foodId', owner: 'nutrition' },
  recipes: { schema: S.RecipeSchema, indexes: 'id, ownerUserId', owner: 'nutrition' },
  recipeIngredients: { schema: S.RecipeIngredientSchema, indexes: 'id, recipeId, foodId', owner: 'nutrition' },
  meals: { schema: S.MealSchema, indexes: 'id, userId, [userId+localDate]', owner: 'nutrition' },
  mealItems: { schema: S.MealItemSchema, indexes: 'id, mealId, foodId, recipeId', owner: 'nutrition' },
  mealTemplates: { schema: S.MealTemplateSchema, indexes: 'id, userId', owner: 'nutrition' },

  // Тренировки
  exercises: { schema: S.ExerciseSchema, indexes: 'id, ownerUserId, name, primaryMuscle', owner: 'training' },
  programs: { schema: S.ProgramSchema, indexes: 'id, ownerUserId, level', owner: 'training' },
  programDays: { schema: S.ProgramDaySchema, indexes: 'id, programId', owner: 'training' },
  programExercises: { schema: S.ProgramExerciseSchema, indexes: 'id, programDayId, exerciseId', owner: 'training' },
  progressionRules: { schema: S.ProgressionRuleSchema, indexes: 'id', owner: 'training' },
  userPrograms: { schema: S.UserProgramSchema, indexes: 'id, userId, programId, [userId+status]', owner: 'training' },
  workoutSessions: {
    schema: S.WorkoutSessionSchema,
    indexes: 'id, userId, userProgramId, [userId+localDate], [userId+status]',
    owner: 'training',
  },
  workoutExercises: { schema: S.WorkoutExerciseSchema, indexes: 'id, sessionId, exerciseId', owner: 'training' },
  workoutSets: { schema: S.WorkoutSetSchema, indexes: 'id, workoutExerciseId', owner: 'training' },
  personalRecords: {
    schema: S.PersonalRecordSchema,
    indexes: 'id, userId, exerciseId, [userId+exerciseId]',
    owner: 'training',
    derived: true,
  },

  // Прогресс и восстановление
  bodyMetrics: {
    schema: S.BodyMetricSchema,
    indexes: 'id, userId, [userId+localDate], [userId+type+localDate]',
    owner: 'progress',
  },
  progressPhotos: { schema: S.ProgressPhotoSchema, indexes: 'id, userId, [userId+localDate]', owner: 'progress' },
  dailyCheckins: { schema: S.DailyCheckinSchema, indexes: 'id, userId, [userId+localDate]', owner: 'recovery' },

  // Аналитика
  dailySummaries: {
    schema: S.DailySummarySchema,
    indexes: 'id, userId, &[userId+localDate]',
    owner: 'analytics',
    derived: true,
  },
  insights: { schema: S.InsightSchema, indexes: 'id, userId, ruleId, [userId+status]', owner: 'analytics' },

  // Служебные
  activityLog: {
    schema: S.ActivityLogSchema,
    indexes: 'id, userId, entity, entityId, occurredAt',
    owner: 'core',
    system: true,
  },
  appMeta: { schema: S.AppMetaSchema, indexes: 'key', owner: 'core', system: true },
} as const satisfies Record<string, TableDef>;

export type TableName = keyof typeof TABLES;
export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

/** Тип строки таблицы по её имени. */
export type RowOf<T extends TableName> = z.infer<(typeof TABLES)[T]['schema']>;

/** Таблицы с полями BaseEntity (поддерживают репозиторий и мягкое удаление). */
export type EntityTableName = {
  [K in TableName]: (typeof TABLES)[K] extends { system: true } ? never : K;
}[TableName];
