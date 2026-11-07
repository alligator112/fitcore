/**
 * Модуль «Прогресс» — вес тела. Владелец таблицы bodyMetrics.
 * Другие модули читают вес только через эти функции.
 */
import Dexie from 'dexie';
import type { EventBus } from '@/core/events/bus';
import type { FitDB } from '@/core/db/database';
import type { Repositories } from '@/core/db/repository';
import type { BodyMetric } from '@/core/db/schemas';
import { SAFETY, inRange } from '@/core/calc/safety';
import { smoothedTrend, weeklyRate, type TrendPoint } from '@/core/calc/trend';
import { isLocalDate, nowIso, type LocalDate } from '@/core/time/dates';

export interface WeightSummary {
  entries: BodyMetric[]; // по возрастанию даты
  latest: BodyMetric | null;
  trend: TrendPoint[];
  trendKg: number | null;
  weeklyRateKg: number | null;
  /** Вес для расчётов: тренд, если замеров ≥ 2, иначе последний замер. */
  forCalc: { kg: number; source: 'trend' | 'latest' } | null;
}

export class WeightError extends Error {}

export class WeightService {
  constructor(
    private db: FitDB,
    private repos: Repositories,
    private bus: EventBus,
  ) {}

  async log(userId: string, kg: number, localDate: LocalDate, today: LocalDate): Promise<BodyMetric> {
    if (!inRange(kg, SAFETY.RANGES.weightKg)) {
      throw new WeightError(`Вес должен быть от ${SAFETY.RANGES.weightKg[0]} до ${SAFETY.RANGES.weightKg[1]} кг`);
    }
    if (!isLocalDate(localDate)) throw new WeightError('Некорректная дата');
    if (localDate > today) throw new WeightError('Нельзя внести вес на будущую дату');
    const metric = await this.repos.bodyMetrics.create({
      userId,
      type: 'weight',
      value: Math.round(kg * 10) / 10,
      localDate,
      occurredAt: nowIso(),
      source: 'manual',
    });
    await this.bus.publish('BodyMetricLogged', { metricId: metric.id, type: 'weight' }, { userId, localDate });
    return metric;
  }

  async remove(id: string): Promise<void> {
    await this.repos.bodyMetrics.softDelete(id);
  }

  async entries(userId: string): Promise<BodyMetric[]> {
    const rows = await this.db.bodyMetrics
      .where('[userId+type+localDate]')
      .between([userId, 'weight', Dexie.minKey], [userId, 'weight', Dexie.maxKey])
      .filter((r) => !r.deletedAt)
      .toArray();
    return rows.sort((a, b) => (a.localDate === b.localDate ? a.occurredAt.localeCompare(b.occurredAt) : a.localDate.localeCompare(b.localDate)));
  }

  async summary(userId: string): Promise<WeightSummary> {
    const entries = await this.entries(userId);
    const trend = smoothedTrend(entries.map((e) => ({ localDate: e.localDate, value: e.value })));
    const latest = entries.at(-1) ?? null;
    const trendKg = trend.at(-1)?.trend ?? null;
    const forCalc =
      entries.length >= 2 && trendKg !== null
        ? { kg: trendKg, source: 'trend' as const }
        : latest
          ? { kg: latest.value, source: 'latest' as const }
          : null;
    return { entries, latest, trend, trendKg, weeklyRateKg: weeklyRate(trend), forCalc };
  }
}
