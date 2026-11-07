import type { FitDB } from '@/core/db/database';
import { getMeta, setMeta } from '@/core/db/meta';
import { FoodPortionSchema, FoodSchema, type Food, type FoodPortion } from '@/core/db/schemas';
import { nowIso } from '@/core/time/dates';
import { parsePortions } from '../calc';
import { SEED_FOODS, type FoodCategory } from './foods';
import { stableId } from '@/core/ids';

export { stableId };

/** Увеличивайте при каждом изменении списка продуктов. */
export const SEED_VERSION = 1;

export async function buildSeedRows(at: string): Promise<{ foods: Food[]; portions: FoodPortion[] }> {
  const foods: Food[] = [];
  const portions: FoodPortion[] = [];
  for (const [category, rows] of Object.entries(SEED_FOODS) as [FoodCategory, (typeof SEED_FOODS)[FoodCategory]][]) {
    for (const [name, kcal, p, f, c, fiber, portionSpec] of rows) {
      const id = await stableId(`food:${category}:${name}`);
      foods.push(
        FoodSchema.parse({
          id,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
          ownerUserId: null,
          name,
          brand: null,
          barcode: null,
          kcal100: kcal,
          protein100: p,
          fat100: f,
          carbs100: c,
          fiber100: fiber ?? null,
          source: 'seed',
          verified: true,
          category,
        }),
      );
      for (const portion of parsePortions(portionSpec)) {
        portions.push(
          FoodPortionSchema.parse({
            id: await stableId(`portion:${id}:${portion.name}`),
            createdAt: at,
            updatedAt: at,
            deletedAt: null,
            foodId: id,
            name: portion.name,
            grams: portion.grams,
          }),
        );
      }
    }
  }
  return { foods, portions };
}

/**
 * Загружает/обновляет стартовую базу продуктов, если её версия устарела.
 * Продукты, убранные из списка, помечаются удалёнными (история дневника не страдает — там снимки).
 */
export async function seedFoods(db: FitDB): Promise<{ updated: boolean; foods: number }> {
  const current = (await getMeta<number>(db, 'seedVersion')) ?? 0;
  if (current >= SEED_VERSION) return { updated: false, foods: 0 };

  const at = nowIso();
  const { foods, portions } = await buildSeedRows(at);
  const ids = new Set(foods.map((f) => f.id));
  const portionIds = new Set(portions.map((p) => p.id));

  await db.transaction('rw', db.foods, db.foodPortions, db.appMeta, async () => {
    // индекс IndexedDB не хранит null, поэтому глобальные продукты выбираем фильтром
    const oldSeed = await db.foods.filter((f) => f.source === 'seed' && f.ownerUserId === null).toArray();
    const createdById = new Map(oldSeed.map((f) => [f.id, f.createdAt]));
    await db.foods.bulkPut(foods.map((f) => ({ ...f, createdAt: createdById.get(f.id) ?? f.createdAt })));
    const removed = oldSeed.filter((f) => !ids.has(f.id) && !f.deletedAt);
    if (removed.length) await db.foods.bulkPut(removed.map((f) => ({ ...f, deletedAt: at, updatedAt: at })));

    const seedFoodIds = new Set(oldSeed.map((f) => f.id));
    const oldPortions = await db.foodPortions.filter((p) => seedFoodIds.has(p.foodId)).toArray();
    await db.foodPortions.bulkPut(portions);
    const removedPortions = oldPortions.filter((p) => !portionIds.has(p.id) && !p.deletedAt);
    if (removedPortions.length) await db.foodPortions.bulkPut(removedPortions.map((p) => ({ ...p, deletedAt: at, updatedAt: at })));

    await setMeta(db, 'seedVersion', SEED_VERSION);
  });
  return { updated: true, foods: foods.length };
}
