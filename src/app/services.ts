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

export const db = createDatabase();
export const repos = createRepositories(db, bus);
export { bus };

export const profileService = new ProfileService(db, repos, bus);

export const nutritionService = new NutritionService(db, repos, bus, {
  getTargetOn: (userId, date) => profileService.getTargetOn(userId, date),
  // Тренировочный день появится вместе с модулем тренировок (этап 4)
  isTrainingDay: async () => false,
  today: (userId) => profileService.todayFor(userId),
});

// Подписки модулей на события друг друга
registerProfileSubscriptions(bus, profileService);

/** Однократная инициализация при старте: стартовая база продуктов. */
export const ready: Promise<void> = seedFoods(db)
  .then(() => undefined)
  .catch((e) => console.error('[seed] не удалось загрузить базу продуктов', e));

export const APP_VERSION = '0.3.0';
