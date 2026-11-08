import { useEffect, useState } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import { profileService } from './services';
import type { ProfileState } from '@/modules/profile/service';

/**
 * Текущий пользователь. undefined — ещё загружается, null — онбординг не пройден.
 * useDbQuery автоматически обновляет экран при изменении данных в БД.
 */
export function useCurrentUserId(): string | null | undefined {
  return useDbQuery(() => profileService.getCurrentUserId(), []);
}

/** Полное состояние профиля (профиль, цель, нормы, вес). undefined — загрузка. */
export function useProfileState(userId: string | null | undefined, day?: string): ProfileState | null | undefined {
  return useDbQuery(async () => (userId ? profileService.getState(userId) : null), [userId, day]);
}

/** Текущий день. Меняется, если приложение осталось открытым через полночь или вернулось из фона. */
export function useCurrentDay(): string {
  const [day, setDay] = useState(() => profileService.today());
  useEffect(() => {
    const check = () => setDay(profileService.today());
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return day;
}
