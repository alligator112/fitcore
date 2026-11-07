import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type FitDB } from '@/core/db/database';
import { setMeta } from '@/core/db/meta';
import { kcalConsistency, normalize } from '../calc';
import { FOOD_CATEGORIES, SEED_FOODS } from './foods';
import { buildSeedRows, seedFoods, stableId } from './seed';

describe('данные стартовой базы', () => {
  const all = Object.entries(SEED_FOODS).flatMap(([cat, rows]) => rows.map((r) => ({ cat, r })));

  it('в базе ≥ 400 продуктов во всех категориях', () => {
    expect(all.length).toBeGreaterThanOrEqual(400);
    for (const cat of Object.keys(FOOD_CATEGORIES)) expect(SEED_FOODS[cat as keyof typeof SEED_FOODS].length, cat).toBeGreaterThan(0);
  });

  it('калории согласованы с БЖУ (ловит опечатки); алкоголь — исключение', () => {
    const bad = all
      .filter(({ cat }) => cat !== 'alcohol')
      .map(({ r }) => ({ name: r[0], ...kcalConsistency({ kcal100: r[1], protein100: r[2], fat100: r[3], carbs100: r[4], fiber100: r[5] ?? null }), kcal: r[1] }))
      .filter((x) => !x.ok);
    expect(bad).toEqual([]);
  });

  it('белки + жиры + углеводы + клетчатка ≤ 100 г на 100 г', () => {
    const bad = all.filter(({ r }) => r[2] + r[3] + r[4] + (r[5] ?? 0) > 100.5).map(({ r }) => r[0]);
    expect(bad).toEqual([]);
  });

  it('названия уникальны (без учёта регистра и ё)', () => {
    const names = all.map(({ r }) => normalize(r[0]));
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    expect(dup).toEqual([]);
  });

  it('все строки проходят схему БД, порции разобраны', async () => {
    const { foods, portions } = await buildSeedRows('2026-11-07T10:00:00.000Z');
    expect(foods).toHaveLength(all.length);
    expect(portions.length).toBeGreaterThan(250);
    expect(portions.every((p) => p.grams > 0 && p.grams < 2000)).toBe(true);
  });

  it('стабильные id: одинаковые для одной строки и корректный UUID', async () => {
    const a = await stableId('food:cereals:Гречка сухая');
    expect(a).toBe(await stableId('food:cereals:Гречка сухая'));
    expect(a).not.toBe(await stableId('food:cereals:Рис белый сухой'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('загрузка стартовой базы', () => {
  let db: FitDB;
  beforeEach(async () => {
    db = createDatabase(`seed-${crypto.randomUUID()}`);
    await db.open();
  });
  afterEach(async () => {
    await db.delete();
  });

  it('загружает один раз, повторный вызов ничего не делает', async () => {
    const first = await seedFoods(db);
    expect(first.updated).toBe(true);
    const count = await db.foods.count();
    expect(count).toBe(first.foods);
    expect(await seedFoods(db)).toEqual({ updated: false, foods: 0 });
    expect(await db.foods.count()).toBe(count);
  });

  it('обновление версии: без дублей, убранные продукты помечаются удалёнными', async () => {
    await seedFoods(db);
    const count = await db.foods.count();
    const ghostId = await stableId('food:cereals:Несуществующая крупа');
    const any = (await db.foods.limit(1).toArray())[0]!;
    await db.foods.put({ ...any, id: ghostId, name: 'Несуществующая крупа' });
    await setMeta(db, 'seedVersion', 0);
    await seedFoods(db);
    expect(await db.foods.count()).toBe(count + 1);
    expect((await db.foods.get(ghostId))!.deletedAt).not.toBeNull();
  });
});
