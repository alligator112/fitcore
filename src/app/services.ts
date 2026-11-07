/**
 * Точка сборки приложения: единая БД, шина событий, репозитории и сервисы модулей.
 * Модули получают доступ к данным только отсюда.
 */
import { bus } from '@/core/events/bus';
import { createDatabase } from '@/core/db/database';
import { createRepositories } from '@/core/db/repository';
import { ProfileService, registerProfileSubscriptions } from '@/modules/profile/service';

export const db = createDatabase();
export const repos = createRepositories(db, bus);
export { bus };

export const profileService = new ProfileService(db, repos, bus);

// Подписки модулей на события друг друга
registerProfileSubscriptions(bus, profileService);

export const APP_VERSION = '0.2.0';
