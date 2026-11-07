import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '@/core/events/bus';
import { createDatabase, type FitDB } from '@/core/db/database';
import { getMeta } from '@/core/db/meta';
import { createRepositories, type Repositories } from '@/core/db/repository';
import { ProfileService, ProfileValidationError, registerProfileSubscriptions } from './service';
import type { OnboardingInput } from './validation';

let db: FitDB;
let bus: EventBus;
let repos: Repositories;
let service: ProfileService;
let now: Date;
let off: () => void;

const setDay = (iso: string) => {
  now = new Date(`${iso}T09:00:00Z`);
};

const input: OnboardingInput = {
  displayName: '  Олег  ',
  sex: 'male',
  birthDate: '1996-05-10',
  heightCm: 180,
  weightKg: 80,
  activityLevel: 'light',
  experienceLevel: 'beginner',
  trainingDaysPerWeek: 3,
  trainingLocation: 'gym',
  equipment: ['barbell', 'dumbbell'],
  limitations: '   ',
  goalType: 'lose_fat',
  weeklyRatePct: null,
  targetWeightKg: 75,
  timezone: 'UTC',
};

beforeEach(async () => {
  db = createDatabase(`test-${crypto.randomUUID()}`);
  await db.open();
  bus = new EventBus();
  repos = createRepositories(db, bus);
  setDay('2026-11-07');
  service = new ProfileService(db, repos, bus, () => now);
  off = registerProfileSubscriptions(bus, service);
});

afterEach(async () => {
  off();
  await db.delete();
});

async function onboard(over: Partial<OnboardingInput> = {}) {
  const userId = await service.completeOnboarding({ ...input, ...over });
  return { userId, state: (await service.getState(userId))! };
}

describe('онбординг', () => {
  it('создаёт пользователя, профиль, цель, вес и нормы', async () => {
    const { userId, state } = await onboard();
    expect(await service.getCurrentUserId()).toBe(userId);
    expect(await getMeta(db, 'onboardingCompleted')).toBe(true);
    expect(state.user.displayName).toBe('Олег'); // пробелы обрезаны
    expect(state.profile).toMatchObject({ effectiveFrom: '2026-11-07', heightCm: 180, limitations: null });
    expect(state.activeGoal).toMatchObject({ type: 'lose_fat', weeklyRatePct: -0.5, status: 'active', targetWeightKg: 75 });
    expect(state.weight.entries).toHaveLength(1);
    expect(state.weight.latest!.value).toBe(80);
    expect(state.target).toMatchObject({ kcal: 1874, proteinG: 160, source: 'formula', goalId: state.activeGoal!.id });
    expect(state.targetHistory).toHaveLength(1);
  });

  it('события уходят подписчикам только после сохранения', async () => {
    const seen: string[] = [];
    bus.onAny(async (e) => {
      // подписчик видит уже сохранённые данные
      if (e.type === 'TargetsRecalculated') expect(await repos.nutritionTargets.count()).toBe(1);
      seen.push(e.type);
    });
    await onboard();
    expect(seen).toEqual(expect.arrayContaining(['ProfileUpdated', 'GoalChanged', 'TargetsRecalculated', 'BodyMetricLogged']));
  });

  it('некорректные данные — ошибки по полям, в базе пусто', async () => {
    await expect(
      service.completeOnboarding({ ...input, displayName: '', heightCm: 300, birthDate: '2020-01-01', weightKg: 10 }),
    ).rejects.toSatisfy((e: unknown) => {
      const f = (e as ProfileValidationError).fields;
      return Boolean(f.displayName && f.heightCm && f.birthDate && f.weightKg);
    });
    expect(await repos.users.count()).toBe(0);
  });

  it('целевой вес должен соответствовать цели', async () => {
    await expect(service.completeOnboarding({ ...input, targetWeightKg: 85 })).rejects.toBeInstanceOf(ProfileValidationError);
    await expect(
      service.completeOnboarding({ ...input, goalType: 'gain_muscle', targetWeightKg: 70 }),
    ).rejects.toBeInstanceOf(ProfileValidationError);
  });

  it('атомарность: сбой на последнем шаге откатывает всё', async () => {
    const delivered = vi.fn();
    bus.onAny(delivered);
    vi.spyOn(repos.nutritionTargets, 'create').mockRejectedValueOnce(new Error('сбой диска'));
    await expect(service.completeOnboarding(input)).rejects.toThrow('сбой диска');
    for (const t of ['users', 'userProfiles', 'goals', 'bodyMetrics', 'activityLog'] as const) {
      expect(await db.table(t).count(), t).toBe(0);
    }
    expect(await service.getCurrentUserId()).toBeNull();
    expect(delivered).not.toHaveBeenCalled();
  });

  it('подросток: норма без дефицита', async () => {
    const { state } = await onboard({ birthDate: '2010-03-01', weightKg: 60, targetWeightKg: null });
    const ex = state.target!.explanation as { tdee: number; isMinor: boolean };
    expect(ex.isMinor).toBe(true);
    expect(state.target!.kcal).toBe(ex.tdee);
  });
});

describe('история профиля', () => {
  it('в тот же день правится текущая версия, в новый — создаётся новая', async () => {
    const { userId } = await onboard();
    await service.updateProfile(userId, { heightCm: 181 });
    let s = (await service.getState(userId))!;
    expect(s.profileHistory).toHaveLength(1);
    expect(s.profile.heightCm).toBe(181);

    setDay('2026-11-10');
    await service.updateProfile(userId, { heightCm: 182, activityLevel: 'active' });
    s = (await service.getState(userId))!;
    expect(s.profileHistory.map((p) => [p.effectiveFrom, p.heightCm])).toEqual([
      ['2026-11-10', 182],
      ['2026-11-07', 181],
    ]);
    // нормы пересчитались под новую активность и записались новой версией
    expect(s.target!.effectiveFrom).toBe('2026-11-10');
    expect(s.targetHistory).toHaveLength(2);
    expect(s.target!.kcal).toBeGreaterThan(s.targetHistory[1]!.kcal);
  });

  it('изменение без разницы ничего не пишет', async () => {
    const { userId } = await onboard();
    const before = await db.activityLog.count();
    await service.updateProfile(userId, { heightCm: 180 });
    expect(await db.activityLog.count()).toBe(before);
  });

  it('имя меняется в пользователе, профиль не трогается', async () => {
    const { userId } = await onboard();
    await service.updateProfile(userId, {}, 'Олег П.');
    const s = (await service.getState(userId))!;
    expect(s.user.displayName).toBe('Олег П.');
    expect(s.profileHistory).toHaveLength(1);
  });

  it('отклоняет некорректные изменения', async () => {
    const { userId } = await onboard();
    await expect(service.updateProfile(userId, { heightCm: 50 })).rejects.toBeInstanceOf(ProfileValidationError);
    await expect(service.updateProfile(userId, {}, '')).rejects.toBeInstanceOf(ProfileValidationError);
  });
});

describe('цели', () => {
  it('смена цели в другой день закрывает старую и пересчитывает нормы', async () => {
    const { userId, state: s0 } = await onboard();
    setDay('2026-12-01');
    await service.changeGoal(userId, { goalType: 'gain_muscle', weeklyRatePct: 0.25, targetWeightKg: null });
    const s = (await service.getState(userId))!;
    expect(s.goalHistory).toHaveLength(2);
    expect(s.goalHistory[1]).toMatchObject({ type: 'lose_fat', status: 'abandoned', endedAt: '2026-12-01' });
    expect(s.activeGoal).toMatchObject({ type: 'gain_muscle', startedAt: '2026-12-01' });
    expect(s.target!.goalId).toBe(s.activeGoal!.id);
    expect(s.target!.kcal).toBeGreaterThan(s0.target!.kcal);
  });

  it('смена в тот же день правит цель, а не плодит записи', async () => {
    const { userId } = await onboard();
    await service.changeGoal(userId, { goalType: 'maintain', weeklyRatePct: null, targetWeightKg: null });
    const s = (await service.getState(userId))!;
    expect(s.goalHistory).toHaveLength(1);
    expect(s.activeGoal!.type).toBe('maintain');
    expect(s.target!.kcal).toBe((s.target!.explanation as { tdee: number }).tdee);
  });

  it('те же параметры — ничего не происходит', async () => {
    const { userId } = await onboard();
    const before = await db.activityLog.count();
    await service.changeGoal(userId, { goalType: 'lose_fat', weeklyRatePct: -0.5, targetWeightKg: 75 });
    expect(await db.activityLog.count()).toBe(before);
  });
});

describe('вес → нормы (через события)', () => {
  it('новый вес пересчитывает норму по тренду', async () => {
    const { userId, state: s0 } = await onboard();
    setDay('2026-11-14');
    await service.weight.log(userId, 78, '2026-11-14', '2026-11-14');
    const s = (await service.getState(userId))!;
    expect(s.weight.entries).toHaveLength(2);
    expect(s.weight.forCalc!.source).toBe('trend');
    expect(s.target!.explanation).toMatchObject({ weightSource: 'trend' });
    expect(s.target!.proteinG).toBeLessThan(s0.target!.proteinG);
  });

  it('удаление замера тоже пересчитывает норму', async () => {
    const { userId } = await onboard();
    setDay('2026-11-14');
    const m = await service.weight.log(userId, 70, '2026-11-14', '2026-11-14');
    const withLow = (await service.getState(userId))!.target!.proteinG;
    await service.weight.remove(m.id);
    const s = (await service.getState(userId))!;
    expect(s.weight.entries).toHaveLength(1);
    expect(s.target!.proteinG).toBeGreaterThan(withLow);
  });

  it('проверки веса: диапазон и будущая дата', async () => {
    const { userId } = await onboard();
    await expect(service.weight.log(userId, 10, '2026-11-07', '2026-11-07')).rejects.toThrow(/Вес должен быть/);
    await expect(service.weight.log(userId, 80, '2026-11-08', '2026-11-07')).rejects.toThrow(/будущую/);
  });
});

describe('ручная норма', () => {
  it('сохраняется и не перезаписывается при новом весе', async () => {
    const { userId } = await onboard();
    const t = await service.setManualTargets(userId, { proteinG: 170, fatG: 70, carbsG: 200 });
    expect(t).toMatchObject({ source: 'manual', kcal: 170 * 4 + 70 * 9 + 200 * 4 });

    setDay('2026-11-09');
    await service.weight.log(userId, 79, '2026-11-09', '2026-11-09');
    expect((await service.getState(userId))!.target!.source).toBe('manual');
  });

  it('ниже безопасного минимума — отказ', async () => {
    const { userId } = await onboard();
    await expect(service.setManualTargets(userId, { proteinG: 80, fatG: 40, carbsG: 100 })).rejects.toThrow(/минимума/);
  });

  it('смена цели и «вернуть авто» возвращают расчёт по формуле', async () => {
    const { userId } = await onboard();
    await service.setManualTargets(userId, { proteinG: 170, fatG: 70, carbsG: 200 });
    await service.recalculateTargets(userId, { force: true });
    expect((await service.getState(userId))!.target!.source).toBe('formula');

    await service.setManualTargets(userId, { proteinG: 170, fatG: 70, carbsG: 200 });
    setDay('2026-11-20');
    await service.changeGoal(userId, { goalType: 'maintain', weeklyRatePct: null, targetWeightKg: null });
    expect((await service.getState(userId))!.target!.source).toBe('formula');
  });
});

describe('текущий пользователь', () => {
  it('нет пользователя или нет профиля → null', async () => {
    expect(await service.getCurrentUserId()).toBeNull();
    await repos.users.create({ displayName: 'Без профиля', email: null, locale: 'ru', unitSystem: 'metric', timezone: 'UTC' });
    expect(await service.getCurrentUserId()).toBeNull();
  });

  it('без метки берётся единственный пользователь с профилем', async () => {
    const { userId } = await onboard();
    await db.appMeta.delete('currentUserId');
    expect(await service.getCurrentUserId()).toBe(userId);
  });
});
