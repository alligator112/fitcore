import { createContext, useContext, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useCurrentUserId } from './hooks';

const UserIdContext = createContext<string | null>(null);

/** Пускает в приложение только после онбординга; ниже по дереву id пользователя доступен через useUserId(). */
export function RequireUser({ children }: { children: ReactNode }) {
  const userId = useCurrentUserId();
  if (userId === undefined) return <div className="splash" aria-busy="true" />;
  if (userId === null) return <Navigate to="/onboarding" replace />;
  return <UserIdContext.Provider value={userId}>{children}</UserIdContext.Provider>;
}

export function useUserId(): string {
  const id = useContext(UserIdContext);
  if (!id) throw new Error('useUserId вне RequireUser');
  return id;
}
