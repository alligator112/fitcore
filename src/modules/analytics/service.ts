/**
 * Модуль «Аналитика». Владелец dailySummaries и insights. Остальные данные только читает —
 * через сервисы модулей. Сам ничего в чужих данных не меняет: изменение (например, новая норма)
 * применяет модуль-владелец, когда пользователь нажал «Применить».
 */
import { getMeta } from '@/core/db/meta';
import type { EventBus } from '@/core/events/bus';
import type { FitDB } from '@/core/db/database';
import type { Repositories } from '@/core/db/repository';
import type { DailyCheckin, Exercise, Insight } from '@/core/db/schemas';
import type { TrendPoint } from '@/core/calc/trend';
import { addDays, diffDays, startOfWeek, type LocalDate } from '@/core/time/dates';
import { atomic } from '@/core/db/atomic';
import { estimateTdee } from './adaptive';
import { Aggregator, type AggregatorDeps } from './aggregator';
import { bySeverity, runRules, type InsightDraft, type RuleContext } from './rules';

export interface AnalyticsProfile {
  since: LocalDate;
  age: number;
  goalType: string;
  trainingDaysPerWeek: number;
  weightKg: number | null;
  target: { kcal: number; proteinG: number; source: string; tdee: number | null; minKcal: number | null } | null;
}

export interface AnalyticsDeps extends AggregatorDeps {
  today(userId: string): Promise<LocalDate>;
  profile(userId: string): Promise<AnalyticsProfile | null>;
  weightFull(userId: string): Promise<{ entries: { localDate: string; value: number }[]; trend: TrendPoint[]; weeklyRateKg: number | null }>;
  frequentExercises(userId: string, from: LocalDate, to: LocalDate, limit: number): Promise<Exercise[]>;
  exerciseBest(userId: string, exerciseId: string): Promise<{ date: LocalDate; bestE1rm: number | null }[]>;
  patternSets(userId: string, from: LocalDate, to: LocalDate): Promise<{ push: number; pull: number; legs: number; hinge: number }>;
  checkins(userId: string, from: LocalDate, to: LocalDate): Promise<DailyCheckin[]>;
  records(userId: string, from: LocalDate, to: LocalDate): Promise<{ exerciseName: string; recordType: string; value: number; previous: number; date: LocalDate }[]>;
  applyAdaptive(userId: string, tdee: number, details: Record<string, unknown>): Promise<unknown>;
}

export interface InsightView extends Insight {
  facts: string[];
  link: string | null;
}

const ACTIVE = new Set(['new', 'seen']);
/** После «Не согласен» / «Применить» то же наблюдение не показываем столько дней. */
const SNOOZE_DAYS = 14;

function toView(i: Insight): InsightView {
  const e = i.explanation as { facts?: string[]; link?: string | null };
  return { ...i, facts: e.facts ?? [], link: e.link ?? null };
}

export class AnalyticsService {
  readonly aggregator: Aggregator;

  private lastRun = new Map<string, number>();

  constructor(
    private db: FitDB,
    private repos: Repositories,
    private bus: EventBus,
    private deps: AnalyticsDeps,
    private now: () => Date = () => new Date(),
  ) {
    this.aggregator = new Aggregator(db, deps);
  }

  // ───────────────────────── Контекст и запуск правил ─────────────────────────

  async buildContext(userId: string): Promise<RuleContext | null> {
    const profile = await this.deps.profile(userId);
    if (!profile) return null;
    const today = await this.deps.today(userId);
    const summaries = await this.aggregator.ensure(userId, today, 42, profile.since);
    const weight = await this.deps.weightFull(userId);
    const from21 = addDays(today, -20);
    const recentWeights = weight.entries.filter((e) => e.localDate >= from21);
    const weightRate =
      recentWeights.length >= 2 && weight.weeklyRateKg !== null
        ? { kgPerWeek: weight.weeklyRateKg, spanDays: diffDays(recentWeights[0]!.localDate, recentWeights.at(-1)!.localDate), weighIns: recentWeights.length }
        : null;
    const exList = await this.deps.frequentExercises(userId, addDays(today, -60), today, 8);
    const exercises = await Promise.all(
      exList.map(async (e) => ({
        id: e.id,
        name: e.name,
        sessions: (await this.deps.exerciseBest(userId, e.id))
          .filter((s) => s.bestE1rm !== null)
          .map((s) => ({ date: s.date, best: s.bestE1rm! }))
          .sort((a, b) => a.date.localeCompare(b.date)),
      })),
    );
    const window = summaries.filter((s) => s.localDate >= from21);
    const adaptive = estimateTdee({
      days: window.map((s) => ({ date: s.localDate, kcal: s.kcal, logged: s.mealsCount > 0 })),
      trend: weight.trend,
      weighIns: recentWeights.length,
    });
    return {
      today,
      since: profile.since,
      age: profile.age,
      goalType: profile.goalType,
      trainingDaysPerWeek: profile.trainingDaysPerWeek,
      weightKg: profile.weightKg,
      target: profile.target,
      summaries,
      exercises,
      patternSets: await this.deps.patternSets(userId, addDays(today, -13), today),
      weightRate,
      checkins: await this.deps.checkins(userId, addDays(today, -21), today),
      adaptive,
      lastMeasurement: await this.lastMeasurement(userId),
      lastBackup: (await getMeta<LocalDate>(this.db, 'lastBackupAt')) ?? null,
    };
  }

  private async lastMeasurement(userId: string): Promise<LocalDate | null> {
    const rows = await this.db.bodyMetrics.filter((m) => m.userId === userId && !m.deletedAt && m.type !== 'weight').toArray();
    return rows.reduce<LocalDate | null>((max, m) => (max === null || m.localDate > max ? m.localDate : max), null);
  }

  /**
   * Запустить правила и обновить список выводов:
   * новые — создаются; повторяющиеся — обновляются (без дублей); пропавшие — устаревают;
   * отклонённые и принятые не возвращаются 14 дней.
   */
  async run(userId: string): Promise<InsightView[]> {
    const ctx = await this.buildContext(userId);
    if (!ctx) return [];
    const drafts = runRules(ctx);
    const now = this.now();
    const nowStr = now.toISOString();
    const existing = await this.repos.insights.where('userId', userId);
    const keyOf = (i: Insight) => `${i.ruleId}:${(i.explanation as { key?: string }).key ?? ''}`;
    const draftKeys = new Set(drafts.map((d) => `${d.ruleId}:${d.key}`));
    this.lastRun.set(userId, now.getTime());

    // одной транзакцией: экран обновится один раз
    await atomic(this.db, this.bus, async () => {
    for (const d of drafts) {
      const k = `${d.ruleId}:${d.key}`;
      const same = existing.filter((i) => keyOf(i) === k);
      const active = same.find((i) => ACTIVE.has(i.status) && (!i.expiresAt || i.expiresAt > nowStr));
      const snoozed = same.some((i) => (i.status === 'dismissed' || i.status === 'accepted') && diffDays(i.updatedAt.slice(0, 10), ctx.today) < SNOOZE_DAYS);
      const fields = this.fields(d, now);
      if (active) {
        // срок действия не продлеваем при каждом запуске — обновляем только содержание
        const { expiresAt: _keep, ...content } = fields;
        await this.repos.insights.update(active.id, content);
      } else if (!snoozed) {
        const created = await this.repos.insights.create({ userId, ...fields, status: 'new', feedback: null });
        await this.bus.publish('InsightCreated', { insightId: created.id, ruleId: d.ruleId }, { userId });
      }
    }
    for (const i of existing) {
      if (!ACTIVE.has(i.status)) continue;
      const expired = i.expiresAt !== null && i.expiresAt <= nowStr;
      if (!draftKeys.has(keyOf(i)) || expired) await this.repos.insights.update(i.id, { status: 'expired' });
    }
    });
    return this.active(userId);
  }

  /** Запустить анализ, если он не выполнялся последнюю минуту (при открытии экранов). */
  async runIfStale(userId: string, maxAgeMs = 60_000): Promise<InsightView[]> {
    const last = this.lastRun.get(userId) ?? 0;
    if (this.now().getTime() - last < maxAgeMs) return this.active(userId);
    return this.run(userId);
  }

  private fields(d: InsightDraft, now: Date) {
    return {
      ruleId: d.ruleId,
      category: d.category,
      severity: d.severity,
      title: d.title,
      message: d.message,
      explanation: { key: d.key, facts: d.facts, link: d.link },
      dataRefs: [] as { entity: string; id: string }[],
      confidence: d.confidence,
      action: d.action,
      expiresAt: new Date(now.getTime() + d.ttlDays * 86_400_000).toISOString(),
    };
  }

  /** Актуальные выводы: сначала предупреждения, потом советы и наблюдения. */
  async active(userId: string): Promise<InsightView[]> {
    const nowStr = this.now().toISOString();
    return (await this.repos.insights.where('userId', userId))
      .filter((i) => ACTIVE.has(i.status) && (!i.expiresAt || i.expiresAt > nowStr))
      .sort((a, b) => bySeverity(a, b) || b.createdAt.localeCompare(a.createdAt))
      .map(toView);
  }

  private async owned(userId: string, id: string): Promise<Insight> {
    const i = await this.repos.insights.get(id);
    if (!i || i.userId !== userId) throw new Error('Рекомендация не найдена');
    return i;
  }

  /** «Применить»: действие выполняет модуль-владелец (например, профиль ставит новую норму). */
  async accept(userId: string, id: string): Promise<void> {
    const i = await this.owned(userId, id);
    const action = i.action as { type?: string; tdee?: number } | null;
    if (action?.type === 'apply_adaptive_targets' && action.tdee) {
      await this.deps.applyAdaptive(userId, action.tdee, { insightId: i.id });
    }
    await this.repos.insights.update(id, { status: 'accepted' });
  }

  /** «Не согласен» / «Скрыть»: с причиной (необязательно) — пригодится для настройки правил. */
  async dismiss(userId: string, id: string, feedback: string | null = null): Promise<void> {
    await this.owned(userId, id);
    await this.repos.insights.update(id, { status: 'dismissed', feedback: feedback?.slice(0, 500) ?? null });
  }

  async markSeen(userId: string, ids: string[]): Promise<void> {
    for (const id of ids) {
      const i = await this.repos.insights.get(id);
      if (i && i.userId === userId && i.status === 'new') await this.repos.insights.update(id, { status: 'seen' });
    }
  }

  // ───────────────────────── Недельный отчёт ─────────────────────────

  /** Пересобрать сводки недели отчёта и предыдущей (для сравнения). Пишет в базу — вызывать вне реактивных запросов. */
  async prepareWeek(userId: string, weekStart: LocalDate): Promise<void> {
    const profile = await this.deps.profile(userId);
    const today = await this.deps.today(userId);
    const to = addDays(weekStart, 6);
    const prevFrom = addDays(weekStart, -7);
    const since = profile?.since ?? prevFrom;
    const start = prevFrom > since ? prevFrom : since;
    const end = to < today ? to : today;
    if (start <= end) await this.aggregator.rebuild(userId, start, end);
  }

  /**
   * Отчёт за неделю (пн–вс). По умолчанию — за прошлую полную неделю.
   * refresh: false — только чтение (для экрана: запись внутри реактивного запроса зациклила бы его).
   */
  async weeklyReport(userId: string, weekStart?: LocalDate, opts: { refresh?: boolean } = {}) {
    const profile = await this.deps.profile(userId);
    const today = await this.deps.today(userId);
    const from = weekStart ?? addDays(startOfWeek(today), -7);
    const to = addDays(from, 6);
    const prevFrom = addDays(from, -7);
    const since = profile?.since ?? prevFrom;
    if (opts.refresh !== false) await this.prepareWeek(userId, from);
    const all = await this.aggregator.range(userId, prevFrom, to);
    const week = all.filter((s) => s.localDate >= from);
    const prev = all.filter((s) => s.localDate < from);
    const logged = week.filter((s) => s.mealsCount > 0);
    const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const mean1 = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
    const weight = await this.deps.weightFull(userId);
    const trendAt = (d: LocalDate) => [...weight.trend].reverse().find((p) => p.localDate <= d)?.trend ?? null;
    const wStart = trendAt(addDays(from, -1)) ?? weight.trend.find((p) => p.localDate >= from && p.localDate <= to)?.trend ?? null;
    const wEnd = trendAt(to);
    const checkins = week.filter((s) => s.sleepHours !== null || s.energy !== null);
    return {
      from,
      to,
      daysTracked: Math.max(0, diffDays(from > since ? from : since, to) + 1),
      workouts: week.filter((s) => s.trained).length,
      plan: profile?.trainingDaysPerWeek ?? null,
      workingSets: week.reduce((a, s) => a + s.workingSets, 0),
      volumeKg: week.reduce((a, s) => a + s.workoutVolumeKg, 0),
      prevVolumeKg: prev.reduce((a, s) => a + s.workoutVolumeKg, 0),
      loggedDays: logged.length,
      avgKcal: mean(logged.map((s) => s.kcal)),
      avgProteinG: mean(logged.map((s) => s.proteinG)),
      avgTargetKcal: mean(logged.map((s) => s.targetKcal).filter((v): v is number => v !== null)),
      avgTargetProteinG: mean(logged.map((s) => s.targetProteinG).filter((v): v is number => v !== null)),
      weightStart: wStart,
      weightEnd: wEnd,
      weightChange: wStart !== null && wEnd !== null ? Math.round((wEnd - wStart) * 100) / 100 : null,
      records: await this.deps.records(userId, from, to),
      avgSleep: mean1(checkins.map((s) => s.sleepHours).filter((v): v is number => v !== null)),
      avgEnergy: mean1(checkins.map((s) => s.energy).filter((v): v is number => v !== null)),
      insights: (await this.active(userId)).slice(0, 3),
    };
  }
}

export type WeeklyReport = Awaited<ReturnType<AnalyticsService['weeklyReport']>>;

/**
 * Подписки: любое изменение данных пересчитывает сводку дня и (с задержкой) выводы.
 * debounceMs = 0 — синхронно (для тестов); в приложении — с задержкой, чтобы не тормозить запись.
 */
export function registerAnalyticsSubscriptions(bus: EventBus, db: FitDB, service: AnalyticsService, opts: { debounceMs: number; today: (userId: string) => Promise<LocalDate> }): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const schedule = async (userId: string) => {
    if (opts.debounceMs === 0) {
      await service.run(userId);
      return;
    }
    clearTimeout(timers.get(userId));
    timers.set(
      userId,
      setTimeout(() => {
        timers.delete(userId);
        void service.run(userId).catch((e) => console.error('[analytics]', e));
      }, opts.debounceMs),
    );
  };
  const day = async (userId: string | null, date: LocalDate) => {
    if (!userId) return;
    await service.aggregator.computeDay(userId, date);
    await schedule(userId);
  };
  const fromDate = async (userId: string | null, date: LocalDate) => {
    if (!userId) return;
    const today = await opts.today(userId);
    // тренд веса меняется и в последующие дни — пересчитываем до сегодня (не дальше 6 недель назад)
    const start = date < addDays(today, -41) ? addDays(today, -41) : date;
    if (start <= today) await service.aggregator.rebuild(userId, start, today);
    await schedule(userId);
  };
  const offs = [
    // после восстановления из копии пересобираем сводки всех пользователей за 6 недель
    bus.on('DataImported', async () => {
      for (const u of await db.users.filter((x) => !x.deletedAt).toArray()) await fromDate(u.id, '0000-01-01');
    }),
    bus.on('MealLogged', (e) => day(e.userId, e.localDate)),
    bus.on('MealEdited', (e) => day(e.userId, e.localDate)),
    bus.on('MealDeleted', (e) => day(e.userId, e.localDate)),
    bus.on('WorkoutCompleted', (e) => day(e.userId, e.localDate)),
    bus.on('CheckinLogged', (e) => day(e.userId, e.localDate)),
    bus.on('BodyMetricLogged', (e) => (e.payload.type === 'weight' ? fromDate(e.userId, e.localDate) : Promise.resolve())),
    bus.on('TargetsRecalculated', async (e) => {
      if (e.userId) await fromDate(e.userId, await opts.today(e.userId));
    }),
    bus.on('EntityDeleted', async (e) => {
      if (!e.userId) return;
      if (e.payload.entity === 'workoutSessions') {
        const s = await db.workoutSessions.get(e.payload.entityId);
        if (s) await day(e.userId, s.localDate);
      } else if (e.payload.entity === 'bodyMetrics') {
        const m = await db.bodyMetrics.get(e.payload.entityId);
        if (m?.type === 'weight') await fromDate(e.userId, m.localDate);
      }
    }),
  ];
  return () => {
    for (const off of offs) off();
    for (const t of timers.values()) clearTimeout(t);
  };
}


