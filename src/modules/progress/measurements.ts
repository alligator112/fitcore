/**
 * Модуль «Прогресс» — замеры тела (обхваты, % жира). Вес — в weight.ts. Владелец таблицы bodyMetrics.
 */
import Dexie from 'dexie';
import type { EventBus } from '@/core/events/bus';
import { atomic } from '@/core/db/atomic';
import type { FitDB } from '@/core/db/database';
import type { Repositories } from '@/core/db/repository';
import type { BodyMetric } from '@/core/db/schemas';
import { isLocalDate, nowIso, type LocalDate } from '@/core/time/dates';

export type MeasurementType = 'waist' | 'chest' | 'hips' | 'arm' | 'thigh' | 'neck' | 'calf' | 'body_fat_pct';

export const MEASUREMENTS: { type: MeasurementType; label: string; unit: string; min: number; max: number; hint: string }[] = [
  { type: 'waist', label: 'Талия', unit: 'см', min: 40, max: 200, hint: 'На уровне пупка, на выдохе, не втягивая живот' },
  { type: 'chest', label: 'Грудь', unit: 'см', min: 50, max: 200, hint: 'По самой выступающей части, руки опущены' },
  { type: 'hips', label: 'Бёдра (таз)', unit: 'см', min: 50, max: 200, hint: 'По самой широкой части ягодиц' },
  { type: 'arm', label: 'Рука', unit: 'см', min: 15, max: 70, hint: 'Середина плеча, рука расслаблена' },
  { type: 'thigh', label: 'Бедро', unit: 'см', min: 25, max: 100, hint: 'Самая широкая часть бедра' },
  { type: 'neck', label: 'Шея', unit: 'см', min: 20, max: 70, hint: 'Под кадыком — нужна для оценки % жира' },
  { type: 'calf', label: 'Голень', unit: 'см', min: 20, max: 70, hint: 'Самая широкая часть икры' },
  { type: 'body_fat_pct', label: '% жира', unit: '%', min: 3, max: 70, hint: 'Если измеряете весами или калипером' },
];

export const MEASUREMENT_BY_TYPE = Object.fromEntries(MEASUREMENTS.map((m) => [m.type, m])) as Record<MeasurementType, (typeof MEASUREMENTS)[number]>;

export class MeasurementError extends Error {}

export class MeasurementService {
  constructor(
    private db: FitDB,
    private repos: Repositories,
    private bus: EventBus,
  ) {}

  /** Записать несколько замеров за раз. Пустые значения пропускаются. */
  async log(userId: string, localDate: LocalDate, today: LocalDate, values: Partial<Record<MeasurementType, number>>): Promise<BodyMetric[]> {
    if (!isLocalDate(localDate)) throw new MeasurementError('Некорректная дата');
    if (localDate > today) throw new MeasurementError('Нельзя внести замеры на будущую дату');
    const entries = Object.entries(values).filter(([, v]) => v !== undefined && v !== null) as [MeasurementType, number][];
    if (!entries.length) throw new MeasurementError('Введите хотя бы один замер');
    for (const [type, v] of entries) {
      const m = MEASUREMENT_BY_TYPE[type];
      if (!m) throw new MeasurementError('Неизвестный замер');
      if (!(Number.isFinite(v) && v >= m.min && v <= m.max)) throw new MeasurementError(`${m.label}: от ${m.min} до ${m.max} ${m.unit}`);
    }
    const rows = await atomic(this.db, this.bus, async () => {
      const out: BodyMetric[] = [];
      for (const [type, v] of entries) {
        const metric = await this.repos.bodyMetrics.create({ userId, type, value: Math.round(v * 10) / 10, localDate, occurredAt: nowIso(), source: 'manual' });
        await this.bus.publish('BodyMetricLogged', { metricId: metric.id, type }, { userId, localDate });
        out.push(metric);
      }
      return out;
    });
    return rows;
  }

  async remove(id: string): Promise<void> {
    await this.repos.bodyMetrics.softDelete(id);
  }

  /** Все замеры типа по возрастанию даты. */
  async series(userId: string, type: MeasurementType): Promise<BodyMetric[]> {
    const rows = await this.db.bodyMetrics
      .where('[userId+type+localDate]')
      .between([userId, type, Dexie.minKey], [userId, type, Dexie.maxKey])
      .filter((r) => !r.deletedAt)
      .toArray();
    return rows.sort((a, b) => a.localDate.localeCompare(b.localDate) || a.occurredAt.localeCompare(b.occurredAt));
  }

  /** Последнее значение каждого замера (на дату или вообще). */
  async latest(userId: string, onOrBefore?: LocalDate): Promise<Partial<Record<MeasurementType, BodyMetric>>> {
    const out: Partial<Record<MeasurementType, BodyMetric>> = {};
    for (const m of MEASUREMENTS) {
      const s = (await this.series(userId, m.type)).filter((r) => !onOrBefore || r.localDate <= onOrBefore);
      if (s.length) out[m.type] = s.at(-1)!;
    }
    return out;
  }
}
