import type { Per100 } from './calc';

/** «Чем добрать белок»: что съесть из обычных продуктов, чтобы закрыть остаток и не выйти за калории. */

export interface Candidate {
  id: string;
  name: string;
  per100: Per100;
}

export interface FoodIdea {
  id: string;
  name: string;
  grams: number;
  proteinG: number;
  kcal: number;
}

const MIN_PROTEIN_LEFT = 15;
const MIN_KCAL_LEFT = 80;
const MAX_KCAL_PER_G_PROTEIN = 13;
const MAX_GRAMS = 300;
const MIN_GRAMS = 50;
/** Продукты в сыром виде («куриная грудка сырая») для совета не годятся; сыр — годится. */
const RAW = /(^|[^а-яё])сыр(ая|ой|ое|ые)([^а-яё]|$)/i; // обычная граница слова в JS не понимает кириллицу

/** Кандидаты в порядке приоритета: сначала то, что человек обычно ест. */
export function suggestFoods(left: { kcal: number; proteinG: number }, candidates: Candidate[], limit = 3): FoodIdea[] {
  if (left.proteinG < MIN_PROTEIN_LEFT || left.kcal < MIN_KCAL_LEFT) return [];
  const seen = new Set<string>();
  const ideas: FoodIdea[] = [];
  for (const c of candidates) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const { kcal100, protein100 } = c.per100;
    if (protein100 < 8 || kcal100 <= 0 || kcal100 / protein100 > MAX_KCAL_PER_G_PROTEIN || RAW.test(c.name)) continue;
    const exact = Math.min((left.proteinG / protein100) * 100, (left.kcal / kcal100) * 100, MAX_GRAMS);
    const grams = Math.floor(exact / 10) * 10;
    if (grams < MIN_GRAMS) continue;
    ideas.push({ id: c.id, name: c.name, grams, proteinG: Math.round((protein100 * grams) / 100), kcal: Math.round((kcal100 * grams) / 100) });
    if (ideas.length >= limit) break;
  }
  return ideas;
}
