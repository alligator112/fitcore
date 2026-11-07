import type { FitDB } from '@/core/db/database';
import { getMeta, setMeta } from '@/core/db/meta';
import { stableId } from '@/core/ids';
import { ExerciseSchema, type Exercise } from '@/core/db/schemas';
import { nowIso } from '@/core/time/dates';
import { SEED_EXERCISES } from './exercises';

/** Увеличивайте при каждом изменении каталога. */
export const EXERCISE_SEED_VERSION = 1;

const MECH = { c: 'compound', i: 'isolation' } as const;
const TRACK = { w: 'weight_reps', r: 'reps', t: 'time', d: 'distance_time' } as const;
const LEVEL = { b: 'beginner', i: 'intermediate', a: 'advanced', p: 'pro' } as const;

export const exerciseKey = (name: string) => `exercise:${name}`;

/**
 * Аналоги: та же основная мышца и тот же тип движения (например, «горизонтальный жим груди»).
 * Если таких мало — добавляем упражнения на ту же мышцу.
 */
export function computeAlternatives(all: Pick<Exercise, 'id' | 'primaryMuscle' | 'movementPattern' | 'trackingType'>[], limit = 6): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const e of all) {
    const samePattern = all.filter((o) => o.id !== e.id && o.primaryMuscle === e.primaryMuscle && o.movementPattern === e.movementPattern);
    const sameMuscle = all.filter((o) => o.id !== e.id && o.primaryMuscle === e.primaryMuscle && o.movementPattern !== e.movementPattern && o.trackingType !== 'distance_time');
    map.set(e.id, [...samePattern, ...sameMuscle].slice(0, limit).map((o) => o.id));
  }
  return map;
}

export async function buildExerciseRows(at: string): Promise<Exercise[]> {
  const draft = await Promise.all(
    SEED_EXERCISES.map(async ([name, primary, secondary, equipment, mech, pattern, track, level, instructions]) => ({
      id: await stableId(exerciseKey(name)),
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      ownerUserId: null,
      name,
      primaryMuscle: primary,
      secondaryMuscles: secondary ? secondary.split(',') : [],
      equipment,
      mechanic: MECH[mech],
      movementPattern: pattern,
      trackingType: TRACK[track],
      difficulty: LEVEL[level],
      instructions,
      alternatives: [] as string[],
    })),
  );
  const alt = computeAlternatives(draft as Exercise[]);
  return draft.map((d) => ExerciseSchema.parse({ ...d, alternatives: alt.get(d.id) ?? [] }));
}

/** Загружает/обновляет каталог упражнений. Убранные из списка помечаются удалёнными (история тренировок не страдает). */
export async function seedExercises(db: FitDB): Promise<{ updated: boolean; count: number }> {
  const current = (await getMeta<number>(db, 'exerciseSeedVersion')) ?? 0;
  if (current >= EXERCISE_SEED_VERSION) return { updated: false, count: 0 };
  const at = nowIso();
  const rows = await buildExerciseRows(at);
  const ids = new Set(rows.map((r) => r.id));
  await db.transaction('rw', db.exercises, db.appMeta, async () => {
    const old = await db.exercises.filter((e) => e.ownerUserId === null).toArray();
    const created = new Map(old.map((e) => [e.id, e.createdAt]));
    await db.exercises.bulkPut(rows.map((r) => ({ ...r, createdAt: created.get(r.id) ?? r.createdAt })));
    const removed = old.filter((e) => !ids.has(e.id) && !e.deletedAt);
    if (removed.length) await db.exercises.bulkPut(removed.map((e) => ({ ...e, deletedAt: at, updatedAt: at })));
    await setMeta(db, 'exerciseSeedVersion', EXERCISE_SEED_VERSION);
  });
  return { updated: true, count: rows.length };
}
