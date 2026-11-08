import { mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { exportAll, importAll, wipeAll } from '@/core/db/backup';
import { addDays, dateRange } from '@/core/time/dates';
import { PERSONAS, simulate, type PersonaKind, type SimResult } from './personas';
import { createWorld, type World } from './world';

const SIX_MONTHS = 180;
const TIMEOUT = 240_000;

/** Находит в данных то, чего там быть не должно: NaN, бесконечность и «undefined» в текстах. */
function garbage(value: unknown, path = '$', found: string[] = []): string[] {
  if (typeof value === 'number' && !Number.isFinite(value)) found.push(`${path} = ${value}`);
  else if (typeof value === 'string' && /\b(NaN|undefined|Infinity)\b/.test(value)) found.push(`${path} = "${value}"`);
  else if (Array.isArray(value)) value.forEach((v, i) => garbage(v, `${path}[${i}]`, found));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) garbage(v, `${path}.${k}`, found);
  return found;
}

/** Общие требования: выполняются для любого человека, какими бы ни были его данные. */
async function checkInvariants(w: World, sim: SimResult) {
  const U = sim.userId;

  // сводка дня совпадает с записями дневника
  const summaries = await w.analytics.aggregator.range(U, sim.start, sim.end);
  expect(summaries.length).toBe(dateRange(sim.start, sim.end).length);
  const meals = await w.db.meals.filter((m) => m.userId === U && !m.deletedAt).toArray();
  const items = await w.db.mealItems.filter((i) => !i.deletedAt).toArray();
  const dateOf = new Map(meals.map((m) => [m.id, m.localDate]));
  const perDay = new Map<string, number>();
  for (const i of items) perDay.set(dateOf.get(i.mealId)!, (perDay.get(dateOf.get(i.mealId)!) ?? 0) + i.kcal);
  for (const s of summaries) expect(s.kcal, `калории за ${s.localDate}`).toBeCloseTo(perDay.get(s.localDate) ?? 0, 0);

  // в рекомендациях нет повторов, у каждой есть обоснование
  const active = await w.analytics.active(U);
  const rows = await w.db.insights.filter((x) => x.userId === U && (x.status === 'new' || x.status === 'seen')).toArray();
  const keys = rows.map((x) => `${x.ruleId}:${(x.explanation as { key?: string }).key ?? ''}`);
  expect(new Set(keys).size).toBe(keys.length);
  for (const a of active) expect(a.facts.length, a.ruleId).toBeGreaterThan(0);

  // норма никогда не ниже безопасного минимума
  const state = (await w.profile.getState(U))!;
  const minKcal = state.profile.sex === 'female' ? 1200 : 1500;
  for (const t of await w.db.nutritionTargets.filter((x) => x.userId === U).toArray()) expect(t.kcal).toBeGreaterThanOrEqual(minKcal);

  // ни на одном экране нет NaN и «undefined»
  const period = { from: addDays(sim.end, -29), to: sim.end };
  const before = { from: addDays(sim.end, -59), to: addDays(sim.end, -30) };
  const screens = {
    summaries,
    active,
    body: await w.progress.body(U),
    strength: await w.progress.strength(U),
    regularity: await w.progress.regularity(U, period),
    compare: await w.progress.compare(U, period, before),
    records: await w.training.records(U),
    history: sim.snapshots,
  };
  expect(garbage(screens)).toEqual([]);

  // рекорды, посчитанные на лету, совпадают с пересчитанными с нуля
  const dump = async () => (await w.db.personalRecords.filter((r) => r.userId === U && !r.deletedAt).toArray()).map((r) => `${r.exerciseId}|${r.recordType}|${r.value}`).sort();
  const live = await dump();
  for (const id of new Set((await w.db.personalRecords.toArray()).map((r) => r.exerciseId))) await w.training.recomputeRecords(U, id);
  expect(await dump()).toEqual(live);

  // копия восстанавливается один в один
  const primary = ['users', 'meals', 'mealItems', 'workoutSessions', 'workoutSets', 'bodyMetrics', 'nutritionTargets'] as const;
  const backup = await exportAll(w.db);
  const counts = () => Promise.all(primary.map((t) => w.db.table(t).count()));
  const was = await counts();
  await wipeAll(w.db);
  const report = await importAll(w.db, JSON.parse(JSON.stringify(backup)), { mode: 'replace' });
  expect(report.rejected).toEqual([]);
  expect(await counts()).toEqual(was);
}

// Долго (минуты), поэтому не входит в обычный npm test. Запуск: npm run test:qa
describe.runIf(process.env.npm_lifecycle_event === 'test:qa')('персонажи: полгода использования', () => {
  let w: World;
  afterEach(async () => {
    await w?.db.delete();
  });

  async function run(kind: PersonaKind) {
    w = await createWorld('2026-05-01');
    const t0 = performance.now();
    const sim = await simulate(w, kind, { days: SIX_MONTHS });
    console.log(`[${kind}] ${Math.round(performance.now() - t0)} мс, правила: ${[...sim.firedRules].sort().join(', ')}`);
    await checkInvariants(w, sim);
    return sim;
  }

  // что аналитика обязана заметить и чего не должна выдумывать, зная поведение человека
  const EXPECT: Record<PersonaKind, { fires: string[]; silent: string[] }> = {
    beginner_cut: { fires: ['adaptive_tdee'], silent: ['stall', 'insufficient_data', 'missed_workouts', 'poor_recovery', 'load_spike', 'goal_trend'] },
    intermediate_bulk: { fires: ['progress'], silent: ['insufficient_data', 'missed_workouts', 'poor_recovery', 'goal_trend'] },
    powerlifter: { fires: [], silent: ['stall', 'insufficient_data', 'missed_workouts', 'poor_recovery', 'goal_trend'] },
    skipper: { fires: ['missed_workouts', 'poor_recovery', 'insufficient_data'], silent: ['adaptive_tdee', 'progress'] },
    incomplete: { fires: ['insufficient_data'], silent: ['adaptive_tdee', 'stall', 'progress', 'goal_trend', 'poor_recovery', 'load_spike', 'imbalance'] },
  };

  it.each(PERSONAS)('%s: данные согласованы, выводы соответствуют поведению', async (kind) => {
    const { firedRules } = await run(kind);
    for (const rule of EXPECT[kind].fires) expect([...firedRules], `должно сработать: ${rule}`).toContain(rule);
    for (const rule of EXPECT[kind].silent) expect([...firedRules], `не должно сработать: ${rule}`).not.toContain(rule);
  }, TIMEOUT);

  it('файл с годом данных для замера скорости в браузере', async () => {
    w = await createWorld('2025-11-01');
    await simulate(w, 'powerlifter', { days: 365 });
    mkdirSync('node_modules/.cache/fitcore', { recursive: true });
    writeFileSync('node_modules/.cache/fitcore/year-backup.json', JSON.stringify(await exportAll(w.db)));
  }, 500_000);

  it('рекорды не накапливают удалённых копий', async () => {
    w = await createWorld('2026-05-01');
    const sim = await simulate(w, 'powerlifter', { days: 42 });
    const all = await w.db.personalRecords.filter((r) => r.userId === sim.userId).toArray();
    const alive = all.filter((r) => !r.deletedAt).length;
    // при ежедневной правке истории удалённых было бы в разы больше живых
    expect(all.length).toBe(alive);
  }, TIMEOUT);
});
