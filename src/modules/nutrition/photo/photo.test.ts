import { afterEach, describe, expect, it } from 'vitest';
import { createWorld, type World } from '@/test/world';
import { buildPrompt, parseRecognition } from './recognize';

const buckwheat = { name: 'Гречка варёная', grams: 180, kcal100: 110, protein100: 4.2, fat100: 1.1, carbs100: 21.3 };

describe('разбор ответа модели', () => {
  it('принимает корректные строки и округляет вес', () => {
    const r = parseRecognition({ items: [{ ...buckwheat, grams: 179.6, kcal100: 110.4 }], note: ' масло не видно ' });
    expect(r.items).toEqual([{ name: 'Гречка варёная', grams: 180, per100: { kcal100: 110, protein100: 4.2, fat100: 1.1, carbs100: 21.3 } }]);
    expect(r.note).toBe('масло не видно');
  });

  it.each([
    ['вес ноль', { grams: 0 }],
    ['вес больше предела', { grams: 6000 }],
    ['отрицательный белок', { protein100: -1 }],
    ['калорий больше, чем у чистого жира', { kcal100: 950 }],
    ['БЖУ больше 100 г на 100 г', { protein100: 50, fat100: 40, carbs100: 30 }],
    ['пустое название', { name: '   ' }],
    ['вес строкой', { grams: '180' }],
  ])('отбрасывает строку: %s, остальные сохраняет', (_, bad) => {
    const r = parseRecognition({ items: [{ ...buckwheat, ...bad }, buckwheat] });
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.grams).toBe(180);
  });

  it.each([[null], ['текст'], [{}], [{ items: 'нет' }]])('не падает на ответе неверной формы: %j', (raw) => {
    expect(parseRecognition(raw)).toEqual({ items: [], note: null });
  });

  it('уточнение пользователя попадает в запрос, а без него строки нет', () => {
    expect(buildPrompt(' порция 400 г ')).toContain('Уточнение от пользователя (важнее твоей оценки): порция 400 г');
    expect(buildPrompt('  ')).not.toContain('Уточнение от пользователя');
  });
});

describe('запись блюд по фото', () => {
  let w: World;
  afterEach(async () => {
    await w?.db.delete();
  });

  const items = [
    { name: 'Гречка варёная', grams: 180, per100: { kcal100: 110, protein100: 4.2, fat100: 1.1, carbs100: 21.3 } },
    { name: 'Куриная грудка', grams: 120, per100: { kcal100: 165, protein100: 31, fat100: 3.6, carbs100: 0 } },
  ];

  it('считает КБЖУ, кладёт всё в один приём и не засоряет справочник', async () => {
    w = await createWorld('2026-11-01');
    const off = w.withAnalyticsSubscriptions();
    const U = await w.onboard();
    const d = w.today();
    const created = await w.nutrition.addFromPhoto(U, { date: d, mealType: 'lunch', items });

    expect(created.map((i) => i.kcal)).toEqual([198, 198]);
    expect(created[1]).toMatchObject({ foodId: null, recipeId: null, nameSnapshot: 'Куриная грудка', proteinG: 37.2 });
    expect(new Set(created.map((i) => i.mealId)).size).toBe(1);
    expect(await w.nutrition.listOwnFoods(U)).toEqual([]);
    expect(await w.nutrition.recent(U)).toEqual([]);

    const [s] = await w.analytics.aggregator.range(U, d, d);
    expect(s).toMatchObject({ kcal: 396, mealsCount: 1 });
    off();
  });

  it('запись можно поправить и удалить как обычную', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const d = w.today();
    const [first, second] = await w.nutrition.addFromPhoto(U, { date: d, mealType: 'lunch', items });

    await w.nutrition.updateEntry(U, first!.id, { grams: 90 });
    expect((await w.db.mealItems.get(first!.id))!.kcal).toBe(99);

    await w.nutrition.removeEntry(U, second!.id);
    expect((await w.db.mealItems.get(second!.id))!.deletedAt).toBeTruthy();
  });

  it('при неверном весе не записывает ни одной строки', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const bad = [items[0]!, { ...items[1]!, grams: 0 }];
    await expect(w.nutrition.addFromPhoto(U, { date: w.today(), mealType: 'lunch', items: bad })).rejects.toThrow();
    expect(await w.db.mealItems.count()).toBe(0);
  });
});
