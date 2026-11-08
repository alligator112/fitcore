/**
 * Сборка зависимостей аналитики из сервисов модулей. Одна функция — и для приложения, и для тестов,
 * чтобы проверялось ровно то, что работает у пользователя.
 */
import { ageOn } from '@/core/time/dates';
import type { ProfileService } from '../profile/service';
import type { NutritionService } from '../nutrition/service';
import type { TrainingService } from '../training/service';
import type { CheckinService } from '../recovery/service';
import type { AnalyticsDeps } from './service';

export function analyticsDeps(s: { profile: ProfileService; nutrition: NutritionService; training: TrainingService; checkins: CheckinService }): AnalyticsDeps {
  return {
    today: (u) => s.profile.todayFor(u),
    day: async (u, d) => {
      const day = await s.nutrition.getDay(u, d);
      return { totals: day.totals, mealsCount: day.meals.filter((m) => m.items.length > 0).length, target: day.target };
    },
    workouts: (u, f, t) => s.training.completedSummaries(u, f, t),
    weight: (u) => s.profile.weight.summary(u),
    weightFull: (u) => s.profile.weight.summary(u),
    checkin: (u, d) => s.checkins.get(u, d),
    checkins: (u, f, t) => s.checkins.range(u, f, t),
    profile: async (u) => {
      const st = await s.profile.getState(u);
      if (!st) return null;
      const ex = (st.target?.explanation ?? {}) as { tdee?: number; minKcal?: number };
      return {
        since: st.profileHistory.at(-1)!.effectiveFrom,
        age: ageOn(st.profile.birthDate, st.today),
        goalType: st.activeGoal?.type ?? 'maintain',
        trainingDaysPerWeek: st.profile.trainingDaysPerWeek,
        weightKg: st.weight.forCalc?.kg ?? null,
        target: st.target ? { kcal: st.target.kcal, proteinG: st.target.proteinG, source: st.target.source, tdee: ex.tdee ?? null, minKcal: ex.minKcal ?? null } : null,
      };
    },
    frequentExercises: (u, f, t, l) => s.training.frequentExercises(u, f, t, l),
    exerciseBest: async (u, id) => (await s.training.exerciseHistory(u, id)).sessions.map((x) => ({ date: x.date, bestE1rm: x.bestE1rm })),
    patternSets: (u, f, t) => s.training.patternSets(u, f, t),
    records: (u, f, t) => s.training.recordsBetween(u, f, t),
    applyAdaptive: (u, tdee, details) => s.profile.applyAdaptiveTargets(u, tdee, details),
  };
}
