/**
 * Модуль «Профиль»: пользователь, версии профиля, цели, нормы КБЖУ.
 * Владелец таблиц users, userProfiles, goals, nutritionTargets.
 */
import type { EventBus } from '@/core/events/bus';
import { atomic } from '@/core/db/atomic';
import type { FitDB } from '@/core/db/database';
import { getMeta, setMeta } from '@/core/db/meta';
import type { Repositories } from '@/core/db/repository';
import type { Goal, NutritionTarget, User, UserProfile } from '@/core/db/schemas';
import { defaultTimeZone, toLocalDate, type LocalDate } from '@/core/time/dates';
import { defaultWeeklyRatePct } from '@/core/calc/energy';
import { WeightService, type WeightSummary } from '../progress/weight';
import { computeTargets, validateManualTargets, type TargetComputation } from './targets';
import {
  validateGoal,
  validateName,
  validateOnboarding,
  validateProfileFields,
  type FieldErrors,
  type GoalFields,
  type OnboardingInput,
  type ProfileFields,
} from './validation';

export class ProfileValidationError extends Error {
  constructor(readonly fields: FieldErrors) {
    super(Object.values(fields).join('; '));
    this.name = 'ProfileValidationError';
  }
}

export interface ProfileState {
  user: User;
  today: LocalDate;
  profile: UserProfile;
  profileHistory: UserProfile[]; // новые сверху
  activeGoal: Goal | null;
  goalHistory: Goal[]; // новые сверху
  target: NutritionTarget | null;
  targetHistory: NutritionTarget[]; // новые сверху
  weight: WeightSummary;
}

const PROFILE_KEYS: (keyof ProfileFields)[] = [
  'sex', 'birthDate', 'heightCm', 'activityLevel', 'experienceLevel',
  'trainingDaysPerWeek', 'trainingLocation', 'equipment', 'limitations',
];

const byEffectiveDesc = <T extends { effectiveFrom: string; updatedAt: string }>(a: T, b: T) =>
  b.effectiveFrom.localeCompare(a.effectiveFrom) || b.updatedAt.localeCompare(a.updatedAt);

export class ProfileService {
  readonly weight: WeightService;

  constructor(
    private db: FitDB,
    private repos: Repositories,
    private bus: EventBus,
    private now: () => Date = () => new Date(),
  ) {
    this.weight = new WeightService(db, repos, bus);
  }

  today(timezone: string = defaultTimeZone()): LocalDate {
    return toLocalDate(this.now(), timezone);
  }

  /**
   * Текущий пользователь устройства или null, если онбординг не пройден.
   * Пользователь считается готовым, только если у него есть профиль.
   * Если метка не задана (например, копия из старой версии) — берём единственного пользователя с профилем.
   */
  async getCurrentUserId(): Promise<string | null> {
    const hasProfile = async (id: string) =>
      Boolean(await this.repos.users.get(id)) && (await this.repos.userProfiles.where('userId', id)).length > 0;
    const id = await getMeta<string>(this.db, 'currentUserId');
    if (id) return (await hasProfile(id)) ? id : null;
    const users = await this.repos.users.getAll();
    const ready: string[] = [];
    for (const u of users) if (await hasProfile(u.id)) ready.push(u.id);
    return ready.length === 1 ? ready[0]! : null;
  }

  // ───────────────────────── Онбординг ─────────────────────────

  /** Создаёт пользователя, профиль, цель, первый замер веса и нормы — атомарно. */
  async completeOnboarding(input: OnboardingInput): Promise<string> {
    const timezone = input.timezone ?? defaultTimeZone();
    const today = this.today(timezone);
    const errors = validateOnboarding(input, today);
    if (Object.keys(errors).length) throw new ProfileValidationError(errors);

    const userId = await atomic(this.db, this.bus, async () => {
      const user = await this.repos.users.create({
        displayName: input.displayName.trim(),
        email: null,
        locale: 'ru',
        unitSystem: 'metric',
        timezone,
      });
      const profile = await this.repos.userProfiles.create({ userId: user.id, effectiveFrom: today, ...pickProfile(input) });
      const goal = await this.repos.goals.create({
        userId: user.id,
        type: input.goalType,
        targetWeightKg: input.targetWeightKg,
        weeklyRatePct: input.weeklyRatePct ?? defaultWeeklyRatePct(input.goalType),
        startedAt: today,
        endedAt: null,
        status: 'active',
      });
      await this.weight.log(user.id, input.weightKg, today, today);
      const computed = this.compute(profile, goal, { kg: input.weightKg, source: 'latest' }, today);
      const target = await this.repos.nutritionTargets.create(this.targetRow(user.id, goal.id, today, computed));
      await setMeta(this.db, 'currentUserId', user.id);
      await setMeta(this.db, 'onboardingCompleted', true);

      await this.bus.publish('ProfileUpdated', { profileId: profile.id }, { userId: user.id });
      await this.bus.publish('GoalChanged', { goalId: goal.id, previousGoalId: null }, { userId: user.id });
      await this.bus.publish('TargetsRecalculated', { targetId: target.id }, { userId: user.id });
      return user.id;
    });
    return userId;
  }

  // ───────────────────────── Чтение ─────────────────────────

  async getState(userId: string): Promise<ProfileState | null> {
    const user = await this.repos.users.get(userId);
    if (!user) return null;
    const today = this.today(user.timezone);
    const [profiles, goals, targets, weight] = await Promise.all([
      this.repos.userProfiles.where('userId', userId),
      this.repos.goals.where('userId', userId),
      this.repos.nutritionTargets.where('userId', userId),
      this.weight.summary(userId),
    ]);
    const profileHistory = profiles.filter((p) => p.effectiveFrom <= today).sort(byEffectiveDesc);
    const profile = profileHistory[0];
    if (!profile) return null;
    const goalHistory = goals.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.createdAt.localeCompare(a.createdAt));
    const targetHistory = targets.sort(byEffectiveDesc);
    return {
      user,
      today,
      profile,
      profileHistory,
      activeGoal: goalHistory.find((g) => g.status === 'active') ?? null,
      goalHistory,
      target: targetHistory[0] ?? null,
      targetHistory,
      weight,
    };
  }

  /** Норма, действовавшая в указанный день (для дневника питания за любую дату). */
  async getTargetOn(userId: string, date: LocalDate): Promise<NutritionTarget | null> {
    const targets = await this.repos.nutritionTargets.where('userId', userId);
    return targets.filter((t) => t.effectiveFrom <= date).sort(byEffectiveDesc)[0] ?? null;
  }

  /** «Сегодня» в часовом поясе пользователя. */
  async todayFor(userId: string): Promise<LocalDate> {
    const user = await this.repos.users.get(userId);
    return this.today(user?.timezone);
  }

  /** Человек сменил часовой пояс (поездка): следующие записи считаются по новому местному времени. Старые не меняются. */
  async syncTimezone(userId: string, timezone: string = defaultTimeZone()): Promise<void> {
    const user = await this.repos.users.get(userId);
    if (user && user.timezone !== timezone) await this.repos.users.update(userId, { timezone });
  }

  private async requireState(userId: string): Promise<ProfileState> {
    const s = await this.getState(userId);
    if (!s) throw new Error('Профиль не найден');
    return s;
  }

  // ───────────────────────── Изменения ─────────────────────────

  /**
   * Изменение профиля. История сохраняется: в новый день создаётся новая версия,
   * в тот же день — правится сегодняшняя (журнал хранит каждое изменение).
   */
  async updateProfile(userId: string, patch: Partial<ProfileFields>, displayName?: string): Promise<void> {
    const state = await this.requireState(userId);
    const errors = validateProfileFields(patch, state.today);
    if (displayName !== undefined) {
      const nameErr = validateName(displayName);
      if (nameErr) errors.displayName = nameErr;
    }
    if (Object.keys(errors).length) throw new ProfileValidationError(errors);

    const clean = pickProfile({ ...pickProfile(state.profile), ...patch });
    const changed = PROFILE_KEYS.some((k) => JSON.stringify(clean[k]) !== JSON.stringify(state.profile[k]));

    await atomic(this.db, this.bus, async () => {
      if (displayName !== undefined && displayName.trim() !== state.user.displayName) {
        await this.repos.users.update(userId, { displayName: displayName.trim() });
      }
      if (!changed) return;
      let profileId: string;
      if (state.profile.effectiveFrom === state.today) {
        profileId = (await this.repos.userProfiles.update(state.profile.id, clean)).id;
      } else {
        profileId = (await this.repos.userProfiles.create({ userId, effectiveFrom: state.today, ...clean })).id;
      }
      await this.bus.publish('ProfileUpdated', { profileId }, { userId });
    });
    if (changed) await this.recalculateTargets(userId);
  }

  /** Смена цели: текущая закрывается (остаётся в истории), создаётся новая, нормы пересчитываются. */
  async changeGoal(userId: string, g: GoalFields, closeAs: 'completed' | 'abandoned' = 'abandoned'): Promise<void> {
    const state = await this.requireState(userId);
    const errors = validateGoal(g, state.weight.forCalc?.kg ?? null);
    if (Object.keys(errors).length) throw new ProfileValidationError(errors);
    const rate = g.weeklyRatePct ?? defaultWeeklyRatePct(g.goalType);
    const cur = state.activeGoal;
    if (cur && cur.type === g.goalType && cur.weeklyRatePct === rate && cur.targetWeightKg === g.targetWeightKg) return;

    await atomic(this.db, this.bus, async () => {
      if (cur) {
        // цель, начатая сегодня, просто правится — не плодим однодневные записи
        if (cur.startedAt === state.today) {
          await this.repos.goals.update(cur.id, { type: g.goalType, weeklyRatePct: rate, targetWeightKg: g.targetWeightKg });
          await this.bus.publish('GoalChanged', { goalId: cur.id, previousGoalId: cur.id }, { userId });
          return;
        }
        await this.repos.goals.update(cur.id, { status: closeAs, endedAt: state.today });
      }
      const goal = await this.repos.goals.create({
        userId,
        type: g.goalType,
        targetWeightKg: g.targetWeightKg,
        weeklyRatePct: rate,
        startedAt: state.today,
        endedAt: null,
        status: 'active',
      });
      await this.bus.publish('GoalChanged', { goalId: goal.id, previousGoalId: cur?.id ?? null }, { userId });
    });
    // новая цель = новая норма, даже если стояла ручная
    await this.recalculateTargets(userId, { force: true });
  }

  /**
   * Пересчёт нормы по актуальным профилю, цели и весу (тренду).
   * Ручная норма не перезаписывается без force. Если цифры не изменились — ничего не пишем.
   */
  async recalculateTargets(userId: string, opts: { force?: boolean } = {}): Promise<NutritionTarget | null> {
    const state = await this.requireState(userId);
    if (!state.activeGoal || !state.weight.forCalc) return state.target;
    // ручная и уточнённая по данным нормы не перезаписываются автоматически
    if ((state.target?.source === 'manual' || state.target?.source === 'adaptive') && !opts.force) return state.target;

    const computed = this.compute(state.profile, state.activeGoal, state.weight.forCalc, state.today);
    const row = this.targetRow(userId, state.activeGoal.id, state.today, computed);
    const cur = state.target;
    const same =
      cur &&
      cur.source === 'formula' &&
      cur.goalId === row.goalId &&
      cur.kcal === row.kcal &&
      cur.proteinG === row.proteinG &&
      cur.fatG === row.fatG &&
      cur.carbsG === row.carbsG &&
      cur.trainingDayKcalDelta === row.trainingDayKcalDelta;
    if (same) return cur;

    const saved =
      cur && cur.effectiveFrom === state.today
        ? await this.repos.nutritionTargets.update(cur.id, row)
        : await this.repos.nutritionTargets.create(row);
    await this.bus.publish('TargetsRecalculated', { targetId: saved.id }, { userId });
    return saved;
  }

  /**
   * Норма по уточнённому расходу (адаптивный TDEE из аналитики). Поправка цели и все ограничители
   * безопасности применяются как обычно — меняется только оценка расхода.
   */
  async applyAdaptiveTargets(userId: string, tdee: number, details: Record<string, unknown> = {}): Promise<NutritionTarget> {
    const state = await this.requireState(userId);
    if (!state.activeGoal || !state.weight.forCalc) throw new Error('Нет цели или веса');
    const formula = this.compute(state.profile, state.activeGoal, state.weight.forCalc, state.today);
    const computed = computeTargets({
      sex: state.profile.sex,
      birthDate: state.profile.birthDate,
      heightCm: state.profile.heightCm,
      activityLevel: state.profile.activityLevel,
      goalType: state.activeGoal.type,
      weeklyRatePct: state.activeGoal.weeklyRatePct,
      weightKg: state.weight.forCalc.kg,
      weightSource: state.weight.forCalc.source,
      today: state.today,
      tdeeOverride: tdee,
    });
    const row = {
      ...this.targetRow(userId, state.activeGoal.id, state.today, computed),
      source: 'adaptive' as const,
      explanation: { ...computed.explanation, adaptive: true, formulaTdee: formula.explanation.tdee, ...details },
    };
    const cur = state.target;
    const saved = cur && cur.effectiveFrom === state.today ? await this.repos.nutritionTargets.update(cur.id, row) : await this.repos.nutritionTargets.create(row);
    await this.bus.publish('TargetsRecalculated', { targetId: saved.id }, { userId });
    return saved;
  }

  /** Ручная норма: пользователь задаёт БЖУ, калории считаются. Ограничители безопасности действуют. */
  async setManualTargets(userId: string, m: { proteinG: number; fatG: number; carbsG: number }): Promise<NutritionTarget> {
    const state = await this.requireState(userId);
    if (!state.activeGoal || !state.weight.forCalc) throw new Error('Нет цели или веса');
    const auto = this.compute(state.profile, state.activeGoal, state.weight.forCalc, state.today);
    const { kcal, errors } = validateManualTargets(m, {
      sex: state.profile.sex,
      bmr: auto.explanation.bmr,
      weightKg: state.weight.forCalc.kg,
    });
    if (errors.length) throw new Error(errors.join(' '));
    const row = {
      ...this.targetRow(userId, state.activeGoal.id, state.today, auto),
      kcal,
      proteinG: Math.round(m.proteinG),
      fatG: Math.round(m.fatG),
      carbsG: Math.round(m.carbsG),
      source: 'manual' as const,
      explanation: { ...auto.explanation, manual: true, autoKcal: auto.kcal },
    };
    const cur = state.target;
    const saved =
      cur && cur.effectiveFrom === state.today
        ? await this.repos.nutritionTargets.update(cur.id, row)
        : await this.repos.nutritionTargets.create(row);
    await this.bus.publish('TargetsRecalculated', { targetId: saved.id }, { userId });
    return saved;
  }

  // ───────────────────────── Внутреннее ─────────────────────────

  private compute(
    profile: Pick<UserProfile, 'sex' | 'birthDate' | 'heightCm' | 'activityLevel'>,
    goal: Pick<Goal, 'type' | 'weeklyRatePct'>,
    weight: { kg: number; source: 'trend' | 'latest' },
    today: LocalDate,
  ): TargetComputation {
    return computeTargets({
      sex: profile.sex,
      birthDate: profile.birthDate,
      heightCm: profile.heightCm,
      activityLevel: profile.activityLevel,
      goalType: goal.type,
      weeklyRatePct: goal.weeklyRatePct,
      weightKg: weight.kg,
      weightSource: weight.source,
      today,
    });
  }

  private targetRow(userId: string, goalId: string, today: LocalDate, c: TargetComputation) {
    return {
      userId,
      effectiveFrom: today,
      goalId,
      kcal: c.kcal,
      proteinG: c.proteinG,
      fatG: c.fatG,
      carbsG: c.carbsG,
      trainingDayKcalDelta: c.trainingDayKcalDelta,
      source: 'formula' as const,
      explanation: c.explanation,
    };
  }
}

function pickProfile(p: ProfileFields): ProfileFields {
  return {
    sex: p.sex,
    birthDate: p.birthDate,
    heightCm: p.heightCm,
    activityLevel: p.activityLevel,
    experienceLevel: p.experienceLevel,
    trainingDaysPerWeek: p.trainingDaysPerWeek,
    trainingLocation: p.trainingLocation,
    equipment: [...p.equipment],
    limitations: p.limitations?.trim() ? p.limitations.trim() : null,
  };
}

/**
 * Подписки модуля: вес изменился (внесён или удалён) → пересчитать норму.
 * Профиль не знает, кто и где внёс вес, — он реагирует на событие.
 */
export function registerProfileSubscriptions(bus: EventBus, service: ProfileService): () => void {
  const offLogged = bus.on('BodyMetricLogged', async (e) => {
    if (e.payload.type === 'weight' && e.userId) await service.recalculateTargets(e.userId);
  });
  const offDeleted = bus.on('EntityDeleted', async (e) => {
    if (e.payload.entity === 'bodyMetrics' && e.userId) await service.recalculateTargets(e.userId);
  });
  return () => {
    offLogged();
    offDeleted();
  };
}
