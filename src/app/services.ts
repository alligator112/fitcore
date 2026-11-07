/**
 * Точка сборки приложения: единая БД, шина событий и репозитории.
 * Модули получают доступ к данным только отсюда.
 */
import { bus } from '@/core/events/bus';
import { createDatabase } from '@/core/db/database';
import { createRepositories } from '@/core/db/repository';

export const db = createDatabase();
export const repos = createRepositories(db, bus);
export { bus };

export const APP_VERSION = '0.1.0';
