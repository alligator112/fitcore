/** Расчёты питания — чистые функции без БД. */

export interface Per100 {
  kcal100: number;
  protein100: number;
  fat100: number;
  carbs100: number;
  fiber100?: number | null;
}

export interface Nutrients {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export const ZERO: Nutrients = { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** КБЖУ для заданного веса продукта. */
export function scale(per100: Per100, grams: number): Nutrients {
  const k = grams / 100;
  return {
    kcal: r1(per100.kcal100 * k),
    proteinG: r1(per100.protein100 * k),
    fatG: r1(per100.fat100 * k),
    carbsG: r1(per100.carbs100 * k),
  };
}

/** Пересчёт уже записанной порции на новый вес (из снимка, без обращения к справочнику). */
export function rescale(n: Nutrients, fromGrams: number, toGrams: number): Nutrients {
  if (fromGrams <= 0) return { ...ZERO };
  const k = toGrams / fromGrams;
  return { kcal: r1(n.kcal * k), proteinG: r1(n.proteinG * k), fatG: r1(n.fatG * k), carbsG: r1(n.carbsG * k) };
}

export function sum(list: Nutrients[]): Nutrients {
  const t = list.reduce(
    (a, n) => ({ kcal: a.kcal + n.kcal, proteinG: a.proteinG + n.proteinG, fatG: a.fatG + n.fatG, carbsG: a.carbsG + n.carbsG }),
    { ...ZERO },
  );
  return { kcal: r1(t.kcal), proteinG: r1(t.proteinG), fatG: r1(t.fatG), carbsG: r1(t.carbsG) };
}

/**
 * Состав рецепта на 100 г готового блюда.
 * totalWeightG — вес готового блюда (после варки/жарки); если не указан — сумма ингредиентов.
 */
export function recipePer100(ingredients: { food: Per100; grams: number }[], totalWeightG: number | null): Per100 {
  const total = sum(ingredients.map((i) => scale(i.food, i.grams)));
  const weight = totalWeightG && totalWeightG > 0 ? totalWeightG : ingredients.reduce((a, i) => a + i.grams, 0);
  if (weight <= 0) return { kcal100: 0, protein100: 0, fat100: 0, carbs100: 0 };
  const k = 100 / weight;
  return { kcal100: r1(total.kcal * k), protein100: r1(total.proteinG * k), fat100: r1(total.fatG * k), carbs100: r1(total.carbsG * k) };
}

/**
 * Проверка согласованности: калории ≈ 4·Б + 9·Ж + 4·У + 2·клетчатка.
 * Допуск: 15% или 20 ккал (для малокалорийных продуктов важнее абсолютная разница).
 */
export function kcalConsistency(p: Per100): { expected: number; ok: boolean } {
  const expected = 4 * p.protein100 + 9 * p.fat100 + 4 * p.carbs100 + 2 * (p.fiber100 ?? 0);
  const diff = Math.abs(expected - p.kcal100);
  return { expected: Math.round(expected), ok: diff <= 20 || diff <= p.kcal100 * 0.15 };
}

export type MealTypeKey = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEAL_ORDER: MealTypeKey[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL: Record<MealTypeKey, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

/** Приём пищи по умолчанию по времени суток. */
export function defaultMealType(hour: number): MealTypeKey {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 21) return 'dinner';
  return 'snack';
}

/** Нормализация для поиска: регистр, ё→е, без знаков препинания. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}%,.\s]/gu, ' ')
    .replace(/[,.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Релевантность названия запросу. null — не подходит (не все слова запроса найдены).
 * Каждое слово запроса должно быть началом какого-либо слова названия
 * («греч вар» → «Гречка варёная»).
 */
export function matchScore(name: string, query: string): number | null {
  const q = normalize(query);
  if (!q) return null;
  const n = normalize(name);
  const tokens = q.split(' ');
  const words = n.split(' ');
  for (const t of tokens) {
    if (!words.some((w) => w.startsWith(t)) && !n.includes(t)) return null;
  }
  let score = 0;
  if (n === q) score += 1000;
  if (n.startsWith(q)) score += 300;
  if (words[0]!.startsWith(tokens[0]!)) score += 150;
  // каждое слово — с начала слова, а не из середины
  score += tokens.filter((t) => words.some((w) => w.startsWith(t))).length * 40;
  score -= n.length * 0.5; // короче = точнее
  return score;
}

/** Разбор порций из строки seed-данных: "1 шт:120|1 стакан:250". */
export function parsePortions(spec: string | undefined): { name: string; grams: number }[] {
  if (!spec) return [];
  return spec.split('|').map((part) => {
    const idx = part.lastIndexOf(':');
    return { name: part.slice(0, idx).trim(), grams: Number(part.slice(idx + 1)) };
  });
}
