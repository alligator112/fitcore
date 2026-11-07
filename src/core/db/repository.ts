import type { z } from 'zod';
import type { EventBus } from '../events/bus';
import { newId } from '../ids';
import { nowIso } from '../time/dates';
import { tableOf, type FitDB } from './database';
import type { ActivityLogEntry } from './schemas';
import { TABLES, TABLE_NAMES, type EntityTableName, type RowOf } from './tables';

type Row<N extends EntityTableName> = RowOf<N>;
export type CreateInput<N extends EntityTableName> = Omit<Row<N>, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
  id?: string;
};
export type UpdatePatch<N extends EntityTableName> = Partial<Omit<Row<N>, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;

export class ValidationError extends Error {
  constructor(
    readonly table: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(`Ошибка данных в «${table}»: ${issues.map((i) => `${i.path.join('.') || '—'}: ${i.message}`).join('; ')}`);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(table: string, id: string) {
    super(`Запись ${id} не найдена в «${table}»`);
    this.name = 'NotFoundError';
  }
}

export interface RepositoryOptions {
  /** Источник времени (подменяется в тестах). */
  clock?: () => string;
}

function auditUserId(row: Record<string, unknown>): string | null {
  const v = row.userId ?? row.ownerUserId ?? null;
  return typeof v === 'string' ? v : null;
}

/**
 * Репозиторий таблицы — единственный путь записи данных.
 * Гарантирует: валидацию по схеме, служебные поля, мягкое удаление,
 * запись в журнал изменений (в той же транзакции) и публикацию событий.
 */
export class Repository<N extends EntityTableName> {
  private clock: () => string;

  constructor(
    private readonly db: FitDB,
    readonly name: N,
    private readonly bus: EventBus,
    opts: RepositoryOptions = {},
  ) {
    this.clock = opts.clock ?? nowIso;
  }

  private get table() {
    return tableOf(this.db, this.name);
  }

  private validate(candidate: unknown): Row<N> {
    const result = (TABLES[this.name].schema as z.ZodType).safeParse(candidate);
    if (!result.success) throw new ValidationError(this.name, result.error.issues);
    return result.data as Row<N>;
  }

  private logEntry(
    row: Record<string, unknown>,
    action: ActivityLogEntry['action'],
    diff: Record<string, unknown>,
    at: string,
  ): ActivityLogEntry {
    return { id: newId(), userId: auditUserId(row), entity: this.name, entityId: row.id as string, action, diff, occurredAt: at };
  }

  async create(input: CreateInput<N>): Promise<Row<N>> {
    const at = this.clock();
    const row = this.validate({ ...input, id: input.id ?? newId(), createdAt: at, updatedAt: at, deletedAt: null });
    await this.db.transaction('rw', [this.table, this.db.activityLog], async () => {
      await this.table.add(row);
      await this.db.activityLog.add(this.logEntry(row, 'create', {}, at));
    });
    await this.bus.publish('EntityCreated', { entity: this.name, entityId: row.id }, { userId: auditUserId(row), occurredAt: at });
    return row;
  }

  /**
   * Массовое создание одной транзакцией (справочники, импорт).
   * audit: false — не писать в журнал (например, стартовая база продуктов).
   */
  async bulkCreate(inputs: CreateInput<N>[], opts: { audit?: boolean } = {}): Promise<Row<N>[]> {
    const audit = opts.audit ?? true;
    const at = this.clock();
    const rows = inputs.map((input) =>
      this.validate({ ...input, id: input.id ?? newId(), createdAt: at, updatedAt: at, deletedAt: null }),
    );
    await this.db.transaction('rw', [this.table, this.db.activityLog], async () => {
      await this.table.bulkAdd(rows);
      if (audit) await this.db.activityLog.bulkAdd(rows.map((r) => this.logEntry(r, 'create', {}, at)));
    });
    return rows;
  }

  async update(id: string, patch: UpdatePatch<N>): Promise<Row<N>> {
    const at = this.clock();
    let result!: Row<N>;
    let changed: string[] = [];
    let missing = false;
    await this.db.transaction('rw', [this.table, this.db.activityLog], async () => {
      const existing = await this.table.get(id);
      // Ошибку бросаем после транзакции: Dexie заворачивает исключения изнутри в свои.
      if (!existing || existing.deletedAt) {
        missing = true;
        return;
      }
      // служебные поля менять нельзя
      const { id: _i, createdAt: _c, updatedAt: _u, deletedAt: _d, ...safePatch } = patch as Record<string, unknown>;
      const candidate = this.validate({ ...existing, ...safePatch, updatedAt: at });

      const diff: Record<string, { from: unknown; to: unknown }> = {};
      for (const key of Object.keys(candidate)) {
        if (key === 'updatedAt') continue;
        const from = (existing as Record<string, unknown>)[key];
        const to = (candidate as Record<string, unknown>)[key];
        if (JSON.stringify(from) !== JSON.stringify(to)) diff[key] = { from, to };
      }
      changed = Object.keys(diff);
      if (changed.length === 0) {
        result = existing;
        return;
      }
      await this.table.put(candidate);
      await this.db.activityLog.add(this.logEntry(candidate, 'update', diff, at));
      result = candidate;
    });
    if (missing) throw new NotFoundError(this.name, id);
    if (changed.length > 0) {
      await this.bus.publish(
        'EntityUpdated',
        { entity: this.name, entityId: id, changedFields: changed },
        { userId: auditUserId(result), occurredAt: at },
      );
    }
    return result;
  }

  /** Мягкое удаление: запись скрывается, но остаётся в базе и может быть восстановлена. */
  async softDelete(id: string): Promise<void> {
    await this.setDeleted(id, true);
  }

  async restore(id: string): Promise<Row<N>> {
    return this.setDeleted(id, false);
  }

  private async setDeleted(id: string, deleted: boolean): Promise<Row<N>> {
    const at = this.clock();
    let row!: Row<N>;
    let noop = false;
    let missing = false;
    await this.db.transaction('rw', [this.table, this.db.activityLog], async () => {
      const existing = await this.table.get(id);
      if (!existing) {
        missing = true;
        return;
      }
      if (Boolean(existing.deletedAt) === deleted) {
        row = existing;
        noop = true;
        return;
      }
      row = { ...existing, deletedAt: deleted ? at : null, updatedAt: at };
      await this.table.put(row);
      await this.db.activityLog.add(this.logEntry(row, deleted ? 'delete' : 'restore', {}, at));
    });
    if (missing) throw new NotFoundError(this.name, id);
    if (!noop) {
      await this.bus.publish(
        deleted ? 'EntityDeleted' : 'EntityRestored',
        { entity: this.name, entityId: id },
        { userId: auditUserId(row), occurredAt: at },
      );
    }
    return row;
  }

  async get(id: string, opts: { includeDeleted?: boolean } = {}): Promise<Row<N> | undefined> {
    const row = await this.table.get(id);
    if (!row) return undefined;
    if (row.deletedAt && !opts.includeDeleted) return undefined;
    return row;
  }

  async getAll(opts: { includeDeleted?: boolean } = {}): Promise<Row<N>[]> {
    const rows = await this.table.toArray();
    return opts.includeDeleted ? rows : rows.filter((r) => !r.deletedAt);
  }

  /** Выборка по индексу (простому или составному), без удалённых. */
  async where(index: string, value: string | number | (string | number)[]): Promise<Row<N>[]> {
    return this.table
      .where(index)
      .equals(value)
      .filter((r) => !r.deletedAt)
      .toArray();
  }

  async count(opts: { includeDeleted?: boolean } = {}): Promise<number> {
    if (opts.includeDeleted) return this.table.count();
    return this.table.filter((r) => !r.deletedAt).count();
  }
}

export type Repositories = { [K in EntityTableName]: Repository<K> };

/** Создаёт репозитории для всех таблиц с полями BaseEntity. */
export function createRepositories(db: FitDB, bus: EventBus, opts: RepositoryOptions = {}): Repositories {
  const entries = TABLE_NAMES.filter((n) => !('system' in TABLES[n])).map((n) => [
    n,
    new Repository(db, n as EntityTableName, bus, opts),
  ]);
  return Object.fromEntries(entries) as Repositories;
}
