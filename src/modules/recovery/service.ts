/**
 * Модуль «Восстановление»: ежедневная отметка самочувствия (сон, энергия, стресс, боль в мышцах).
 * Владелец таблицы dailyCheckins. Одна отметка в день — повторная обновляет существующую.
 */
import type { EventBus } from '@/core/events/bus';
import type { FitDB } from '@/core/db/database';
import type { Repositories } from '@/core/db/repository';
import type { DailyCheckin } from '@/core/db/schemas';
import { isLocalDate, type LocalDate } from '@/core/time/dates';

export interface CheckinInput {
  sleepHours: number | null;
  sleepQuality: number | null;
  energy: number | null;
  stress: number | null;
  soreness: number | null;
  steps: number | null;
  note: string | null;
}

export class CheckinError extends Error {}

/** Подписи к шкалам 1–5. */
export const SCALES: Record<'sleepQuality' | 'energy' | 'stress' | 'soreness', { label: string; low: string; high: string }> = {
  sleepQuality: { label: 'Качество сна', low: 'плохо', high: 'отлично' },
  energy: { label: 'Энергия', low: 'без сил', high: 'полон сил' },
  stress: { label: 'Стресс', low: 'спокойно', high: 'очень высокий' },
  soreness: { label: 'Боль в мышцах', low: 'нет', high: 'сильная' },
};

export class CheckinService {
  constructor(
    private db: FitDB,
    private repos: Repositories,
    private bus: EventBus,
  ) {}

  async get(userId: string, date: LocalDate): Promise<DailyCheckin | null> {
    return (await this.repos.dailyCheckins.where('[userId+localDate]', [userId, date]))[0] ?? null;
  }

  async range(userId: string, from: LocalDate, to: LocalDate): Promise<DailyCheckin[]> {
    return (
      await this.db.dailyCheckins
        .where('[userId+localDate]')
        .between([userId, from], [userId, to], true, true)
        .filter((c) => !c.deletedAt)
        .toArray()
    ).sort((a, b) => a.localDate.localeCompare(b.localDate));
  }

  /** Сохранить отметку за день (создать или обновить). */
  async save(userId: string, date: LocalDate, today: LocalDate, input: CheckinInput): Promise<DailyCheckin> {
    if (!isLocalDate(date)) throw new CheckinError('Некорректная дата');
    if (date > today) throw new CheckinError('Нельзя отметить самочувствие на будущую дату');
    const values = Object.values(input).filter((v) => v !== null && v !== '');
    if (!values.length) throw new CheckinError('Отметьте хотя бы один показатель');
    if (input.sleepHours !== null && !(input.sleepHours >= 0 && input.sleepHours <= 24)) throw new CheckinError('Сон — от 0 до 24 часов');
    if (input.steps !== null && !(Number.isInteger(input.steps) && input.steps >= 0 && input.steps <= 150_000)) throw new CheckinError('Шаги — целое число до 150 000');
    for (const k of ['sleepQuality', 'energy', 'stress', 'soreness'] as const) {
      const v = input[k];
      if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 5)) throw new CheckinError(`${SCALES[k].label}: от 1 до 5`);
    }
    const clean = { ...input, sleepHours: input.sleepHours === null ? null : Math.round(input.sleepHours * 10) / 10, note: input.note?.trim() || null };
    const existing = await this.get(userId, date);
    const row = existing ? await this.repos.dailyCheckins.update(existing.id, clean) : await this.repos.dailyCheckins.create({ userId, localDate: date, ...clean });
    await this.bus.publish('CheckinLogged', { checkinId: row.id }, { userId, localDate: date });
    return row;
  }
}

