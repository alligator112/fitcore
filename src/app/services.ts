/**
 * Точка сборки приложения: единая БД, шина событий, репозитории и сервисы модулей.
 * Модули получают доступ к данным только отсюда.
 */
import { bus } from '@/core/events/bus';
import { createDatabase } from '@/core/db/database';
import { createRepositories } from '@/core/db/repository';
import { ProfileService, registerProfileSubscriptions } from '@/modules/profile/service';
import { NutritionService } from '@/modules/nutrition/service';
import { seedFoods } from '@/modules/nutrition/seed/seed';
import { TrainingService } from '@/modules/training/service';
import { seedExercises } from '@/modules/training/seed/seed';
import { ProgramService, registerProgramSubscriptions } from '@/modules/training/programs/service';
import { seedPrograms } from '@/modules/training/programs/seed';
import { ageOn } from '@/core/time/dates';

export const db = createDatabase();
export const repos = createRepositories(db, bus);
export { bus };

export const profileService = new ProfileService(db, repos, bus);

export const trainingService = new TrainingService(db, repos, bus, {
  today: (userId) => profileService.todayFor(userId),
});

export const programService = new ProgramService(db, repos, bus, trainingService, {
  today: (userId) => profileService.todayFor(userId),
  profile: async (userId) => {
    const s = await profileService.getState(userId);
    if (!s) return null;
    return {
      age: ageOn(s.profile.birthDate, s.today),
      experienceLevel: s.profile.experienceLevel,
      trainingDaysPerWeek: s.profile.trainingDaysPerWeek,
      trainingLocation: s.profile.trainingLocation,
      goalType: s.activeGoal?.type ?? 'maintain',
    };
  },
});

export const nutritionService = new NutritionService(db, repos, bus, {
  getTargetOn: (userId, date) => profileService.getTargetOn(userId, date),
  // Тренировка в этот день → норма калорий и углеводов выше
  isTrainingDay: (userId, date) => trainingService.isTrainingDay(userId, date),
  today: (userId) => profileService.todayFor(userId),
});

// Подписки модулей на события друг друга
registerProfileSubscriptions(bus, profileService);
registerProgramSubscriptions(bus, db, programService);

/** Справочники: продукты и упражнения (загружаются/обновляются, только если версия устарела). */
export function seedReference(): Promise<void> {
  return Promise.all([seedFoods(db), seedExercises(db).then(() => seedPrograms(db))])
    .then(() => undefined)
    .catch((e) => console.error('[seed] не удалось загрузить справочники', e));
}

/** Однократная инициализация при старте. */
export const ready: Promise<void> = seedReference();

export const APP_VERSION = '0.5.0';
