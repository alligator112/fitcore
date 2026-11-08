/**
 * Агрегатор дневных сводок — «точка встречи» всех модулей (концепция, раздел 6.3).
 * Сводка за день собирает питание, норму, тренировки, вес с трендом и самочувствие.
 * Таблица производная: её можно удалить и пересобрать из первичных данных.
 * Пишется напрямую (с проверкой схемы), без журнала изменений — чтобы не засорять журнал пересчётами.
 */
import type { FitDB } from '@/core/db/database';
import { DailySummarySchema, type DailyCheckin, type DailySummary } from '@/core/db/schemas';
import type { TrendPoint } from '@/core/calc/trend';
import { newId } from '@/core/ids';
import { addDays, dateRange, nowIso, type LocalDate } from '@/core/time/dates';

export interface AggregatorDeps {
  day(userId: string, date: LocalDate): Promise<{ totals: { kcal: number; proteinG: number; fatG: number; carbsG: number }; mealsCount: number; target: { kcal: number; proteinG: number } | null }>;
  workouts(userId: string, from: LocalDate, to: LocalDate): Promise<{ date: LocalDate; volumeKg: number; workingSets: number; sessionRpe?: number | null }[]>;
  weight(userId: string): Promise<{ entries: { localDate: string; value: number }[]; trend: TrendPoint[] }>;
  checkin(userId: string, date: LocalDate): Promise<DailyCheckin | null>;
}

export class Aggregator {
  constructor(
    private db: FitDB,
    private deps: AggregatorDeps,
  ) {}

  /**
   * Запись сводок — строго по одной. Анализ и отчёт стартуют одновременно: оба видели, что сводки за
   * день ещё нет, оба создавали строку, и второй падал на уникальном индексе. Анализ молча обрывался,
   * а экран писал «Всё в порядке» (найдено при внешней проверке).
   */
  private queue: Promise<unknown> = Promise.resolve();
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Пересчитать сводку за день (создать или заменить). */
  async computeDay(userId: string, date: LocalDate, cache?: { weight?: Awaited<ReturnType<AggregatorDeps['weight']>> }): Promise<DailySummary> {
    return this.serial(async () => {
      const row = await this.buildDay(userId, date, cache);
      await this.db.dailySummaries.put(row);
      return row;
    });
  }

  /** Построить сводку дня без записи (для пакетного сохранения). */
  private async buildDay(userId: string, date: LocalDate, cache?: { weight?: Awaited<ReturnType<AggregatorDeps['weight']>> }): Promise<DailySummary> {
    const [day, workouts, weight, checkin] = await Promise.all([
      this.deps.day(userId, date),
      this.deps.workouts(userId, date, date),
      cache?.weight ? Promise.resolve(cache.weight) : this.deps.weight(userId),
      this.deps.checkin(userId, date),
    ]);
    const weighIns = weight.entries.filter((e) => e.localDate === date).map((e) => e.value);
    const trendPoint = [...weight.trend].reverse().find((p) => p.localDate <= date) ?? null;
    const rpes = workouts.map((w) => w.sessionRpe).filter((r): r is number => typeof r === 'number');
    const existing = await this.db.dailySummaries.where('[userId+localDate]').equals([userId, date]).first();
    const at = nowIso();
    const row = DailySummarySchema.parse({
      id: existing?.id ?? newId(),
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
      deletedAt: null,
      userId,
      localDate: date,
      kcal: day.totals.kcal,
      proteinG: day.totals.proteinG,
      fatG: day.totals.fatG,
      carbsG: day.totals.carbsG,
      mealsCount: day.mealsCount,
      targetKcal: day.target?.kcal ?? null,
      targetProteinG: day.target?.proteinG ?? null,
      trained: workouts.length > 0,
      workoutVolumeKg: Math.round(workouts.reduce((a, w) => a + w.volumeKg, 0)),
      workingSets: workouts.reduce((a, w) => a + w.workingSets, 0),
      avgRpe: rpes.length ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null,
      weightKg: weighIns.length ? Math.round((weighIns.reduce((a, b) => a + b, 0) / weighIns.length) * 10) / 10 : null,
      weightTrendKg: trendPoint?.trend ?? null,
      sleepHours: checkin?.sleepHours ?? null,
      energy: checkin?.energy ?? null,
      soreness: checkin?.soreness ?? null,
      steps: checkin?.steps ?? null,
      computedAt: at,
    });
    return row;
  }

  /** Несколько дней — одной записью в базу: экран обновится один раз, а не на каждый день. */
  private async computeMany(userId: string, dates: LocalDate[]): Promise<DailySummary[]> {
    if (!dates.length) return [];
    return this.serial(async () => {
      const weight = await this.deps.weight(userId);
      const rows: DailySummary[] = [];
      for (const d of dates) rows.push(await this.buildDay(userId, d, { weight }));
      await this.db.dailySummaries.bulkPut(rows);
      return rows;
    });
  }

  /** Пересобрать сводки за период (например, после импорта или изменения веса — тренд меняется дальше по датам). */
  async rebuild(userId: string, from: LocalDate, to: LocalDate): Promise<DailySummary[]> {
    return this.computeMany(userId, dateRange(from, to));
  }

  /** Сводки за период по возрастанию даты; отсутствующие дни не создаются. */
  async range(userId: string, from: LocalDate, to: LocalDate): Promise<DailySummary[]> {
    return (
      await this.db.dailySummaries
        .where('[userId+localDate]')
        .between([userId, from], [userId, to], true, true)
        .toArray()
    ).sort((a, b) => a.localDate.localeCompare(b.localDate));
  }

  /**
   * Гарантирует, что сводки за последние n дней есть: досчитывает недостающие и всегда
   * пересчитывает последнюю неделю — на случай изменений без событий (импорт, правка задним числом).
   */
  async ensure(userId: string, today: LocalDate, days: number, since: LocalDate): Promise<DailySummary[]> {
    const from = addDays(today, -(days - 1)) > since ? addDays(today, -(days - 1)) : since;
    const have = new Set((await this.range(userId, from, today)).map((s) => s.localDate));
    const fresh = addDays(today, -6);
    const missing = dateRange(from, today).filter((d) => !have.has(d) || d >= fresh);
    await this.computeMany(userId, missing);
    return this.range(userId, from, today);
  }
}
