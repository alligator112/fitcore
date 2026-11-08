import type { FitDB } from './database';
import type { ActivityLogEntry } from './schemas';

/** Ключи служебных настроек. */
export type MetaKey = 'lastBackupAt' | 'currentUserId' | 'onboardingCompleted' | 'seedVersion' | 'exerciseSeedVersion' | 'programSeedVersion';

export async function getMeta<T = unknown>(db: FitDB, key: MetaKey): Promise<T | undefined> {
  const row = await db.appMeta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(db: FitDB, key: MetaKey, value: unknown): Promise<void> {
  await db.appMeta.put({ key, value });
}

/** Последние записи журнала изменений (новые сверху). */
export async function recentActivity(db: FitDB, limit = 50): Promise<ActivityLogEntry[]> {
  return db.activityLog.orderBy('occurredAt').reverse().limit(limit).toArray();
}
