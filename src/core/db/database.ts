import Dexie, { type Table } from 'dexie';
import { TABLES, TABLE_NAMES, type RowOf, type TableName } from './tables';

export const DB_NAME = 'fitcore';

/**
 * Текущая версия схемы хранения.
 *
 * Как менять схему (миграция):
 *  1. Добавить/изменить таблицу в tables.ts.
 *  2. Увеличить SCHEMA_VERSION и добавить блок в applyMigrations:
 *       db.version(2).stores({...новые индексы}).upgrade(tx => {...перенос данных});
 *  3. Написать тест миграции в database.test.ts.
 * Старые версии не удаляются — Dexie проводит пользователя через все шаги по очереди.
 */
export const SCHEMA_VERSION = 1;

type Tables = { [K in TableName]: Table<RowOf<K>, string> };

export type FitDB = Dexie & Tables;

function storesFromRegistry(): Record<string, string> {
  return Object.fromEntries(TABLE_NAMES.map((name) => [name, TABLES[name].indexes]));
}

function applyMigrations(db: Dexie): void {
  db.version(1).stores(storesFromRegistry());
  // Будущие версии:
  // db.version(2).stores({ ... }).upgrade(async (tx) => { ... });
}

/** Создаёт экземпляр БД. В тестах — с уникальным именем, в приложении — DB_NAME. */
export function createDatabase(name: string = DB_NAME): FitDB {
  const db = new Dexie(name) as FitDB;
  applyMigrations(db);
  return db;
}

export function tableOf<T extends TableName>(db: FitDB, name: T): Table<RowOf<T>, string> {
  return db.table(name) as Table<RowOf<T>, string>;
}
