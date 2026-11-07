import { useLiveQuery } from 'dexie-react-hooks';
import { profileService } from './services';
import type { ProfileState } from '@/modules/profile/service';

/**
 * Текущий пользователь. undefined — ещё загружается, null — онбординг не пройден.
 * useLiveQuery автоматически обновляет экран при изменении данных в БД.
 */
export function useCurrentUserId(): string | null | undefined {
  return useLiveQuery(() => profileService.getCurrentUserId(), []);
}

/** Полное состояние профиля (профиль, цель, нормы, вес). undefined — загрузка. */
export function useProfileState(userId: string | null | undefined): ProfileState | null | undefined {
  return useLiveQuery(async () => (userId ? profileService.getState(userId) : null), [userId]);
}
