import type { LocalDate } from '../time/dates';

/**
 * Каталог доменных событий системы.
 * Модуль-владелец публикует событие, остальные модули подписываются.
 * Новая функция = новый подписчик; существующие модули не меняются.
 */
export interface DomainEventMap {
  // Общие — генерируются репозиториями при любом изменении данных
  EntityCreated: { entity: string; entityId: string };
  EntityUpdated: { entity: string; entityId: string; changedFields: string[] };
  EntityDeleted: { entity: string; entityId: string };
  EntityRestored: { entity: string; entityId: string };
  DataImported: { tables: Record<string, number> };

  // Профиль
  ProfileUpdated: { profileId: string };
  GoalChanged: { goalId: string; previousGoalId: string | null };
  TargetsRecalculated: { targetId: string };

  // Питание
  MealLogged: { mealId: string };
  MealEdited: { mealId: string };
  MealDeleted: { mealId: string };

  // Тренировки
  WorkoutStarted: { sessionId: string };
  WorkoutCompleted: { sessionId: string; totalVolumeKg: number; setsCount: number };
  PRAchieved: { recordId: string; exerciseId: string };
  ProgramEnrolled: { userProgramId: string; programId: string };

  // Прогресс и восстановление
  BodyMetricLogged: { metricId: string; type: string };
  CheckinLogged: { checkinId: string };

  // Аналитика
  InsightCreated: { insightId: string; ruleId: string };
}

export type DomainEventType = keyof DomainEventMap;

export interface DomainEvent<T extends DomainEventType = DomainEventType> {
  type: T;
  userId: string | null;
  occurredAt: string;
  localDate: LocalDate;
  payload: DomainEventMap[T];
}
