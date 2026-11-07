/** Поиск по тексту — общий для продуктов, упражнений и т.д. */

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

