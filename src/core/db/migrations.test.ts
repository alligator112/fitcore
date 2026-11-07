import { describe, expect, it } from 'vitest';
import { createDatabase, createDatabaseV1, SCHEMA_VERSION } from './database';
import { TABLES, TABLE_NAMES } from './tables';
import { importAll } from './backup';

const at = '2026-11-01T10:00:00.000Z';
const oldFood = {
  id: '22222222-2222-4222-8222-222222222222',
  createdAt: at,
  updatedAt: at,
  deletedAt: null,
  ownerUserId: null,
  name: 'Овсянка',
  brand: null,
  barcode: null,
  kcal100: 352,
  protein100: 12.3,
  fat100: 6.1,
  carbs100: 59.5,
  fiber100: 8,
  source: 'seed',
  verified: true,
};

describe('миграции схемы', () => {
  it('v1 → v2: данные сохраняются, у продуктов появляется category = null, создаётся таблица шаблонов', async () => {
    const name = `mig-${crypto.randomUUID()}`;
    const v1 = createDatabaseV1(name);
    await v1.open();
    await v1.table('foods').add(oldFood);
    await v1.table('appMeta').put({ key: 'currentUserId', value: 'u1' });
    v1.close();

    const db = createDatabase(name);
    await db.open();
    expect(db.verno).toBe(SCHEMA_VERSION);
    const food = await db.foods.get(oldFood.id);
    expect(food).toMatchObject({ name: 'Овсянка', category: null });
    expect(TABLES.foods.schema.safeParse(food).success).toBe(true);
    expect(await db.mealTemplates.count()).toBe(0);
    expect((await db.appMeta.get('currentUserId'))?.value).toBe('u1');
    await db.delete();
  });

  it('реестр таблиц совпадает с итоговой схемой базы', async () => {
    const db = createDatabase(`mig-${crypto.randomUUID()}`);
    await db.open();
    const norm = (s: string) =>
      s
        .split(',')
        .map((x) => x.trim().replace(/^&/, ''))
        .sort()
        .join(',');
    for (const name of TABLE_NAMES) {
      const t = db.table(name);
      const actual = [t.schema.primKey.src, ...t.schema.indexes.map((i) => i.src)].join(',');
      expect(norm(actual), name).toBe(norm(TABLES[name].indexes));
    }
    await db.delete();
  });

  it('копия из версии 1 (без category) импортируется в версию 2', async () => {
    const db = createDatabase(`mig-${crypto.randomUUID()}`);
    const report = await importAll(db, { format: 'fitcore-backup', schemaVersion: 1, exportedAt: at, tables: { foods: [oldFood] } }, { mode: 'replace' });
    expect(report.rejected).toEqual([]);
    expect((await db.foods.get(oldFood.id))?.category).toBeNull();
    await db.delete();
  });
});
