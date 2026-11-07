import type { FitDB } from '@/core/db/database';
import { getMeta, setMeta } from '@/core/db/meta';
import { stableId } from '@/core/ids';
import { ProgramDaySchema, ProgramExerciseSchema, ProgramSchema, ProgressionRuleSchema, type Program, type ProgramDay, type ProgramExercise } from '@/core/db/schemas';
import { nowIso } from '@/core/time/dates';
import { exerciseKey } from '../seed/seed';
import { LIBRARY, RULE_PRESETS, type RuleKey } from './library';

/** Увеличивайте при изменении библиотеки или правил. */
export const PROGRAM_SEED_VERSION = 2;

export const ruleId = (key: RuleKey) => stableId(`rule:${key}`);

let ruleIdCache: Promise<Map<string, RuleKey>> | null = null;
/** Обратная карта: id правила → ключ пресета. */
export function ruleKeysById(): Promise<Map<string, RuleKey>> {
  ruleIdCache ??= Promise.all((Object.keys(RULE_PRESETS) as RuleKey[]).map(async (k) => [await ruleId(k), k] as const)).then((e) => new Map(e));
  return ruleIdCache;
}

export function intensityFor(rule: RuleKey, rpe?: number): { intensityType: 'weight' | 'percent_1rm' | 'rpe'; intensityValue: number | null } {
  if (RULE_PRESETS[rule].type === 'percent_wave') return { intensityType: 'percent_1rm', intensityValue: null };
  if (rpe !== undefined) return { intensityType: 'rpe', intensityValue: rpe };
  return { intensityType: 'weight', intensityValue: null };
}

/** Загружает библиотеку программ и готовые правила прогрессии (идемпотентно, по версии). */
export async function seedPrograms(db: FitDB): Promise<{ updated: boolean }> {
  const current = (await getMeta<number>(db, 'programSeedVersion')) ?? 0;
  if (current >= PROGRAM_SEED_VERSION) return { updated: false };
  const at = nowIso();
  const base = { createdAt: at, updatedAt: at, deletedAt: null };

  const rules = await Promise.all(
    (Object.keys(RULE_PRESETS) as RuleKey[]).map(async (k) =>
      ProgressionRuleSchema.parse({ ...base, id: await ruleId(k), type: RULE_PRESETS[k].type, params: RULE_PRESETS[k].params }),
    ),
  );
  const programs: Program[] = [];
  const days: ProgramDay[] = [];
  const exercises: ProgramExercise[] = [];
  for (const p of LIBRARY) {
    const programId = await stableId(`program:${p.key}`);
    programs.push(
      ProgramSchema.parse({
        ...base,
        id: programId,
        ownerUserId: null,
        name: p.name,
        description: p.description,
        level: p.level,
        goal: p.goal,
        splitType: p.splitType,
        daysPerWeek: p.daysPerWeek,
        durationWeeks: p.durationWeeks,
        location: p.location,
        basedOnProgramId: null,
      }),
    );
    for (let i = 0; i < p.days.length; i++) {
      const d = p.days[i]!;
      const dayId = await stableId(`programDay:${p.key}:${i}`);
      days.push(ProgramDaySchema.parse({ ...base, id: dayId, programId, weekIndex: null, dayIndex: i, name: d.name }));
      for (let j = 0; j < d.ex.length; j++) {
        const [name, sets, repsMin, repsMax, rule, restSec, rpe] = d.ex[j]!;
        exercises.push(
          ProgramExerciseSchema.parse({
            ...base,
            id: await stableId(`programEx:${p.key}:${i}:${j}`),
            programDayId: dayId,
            exerciseId: await stableId(exerciseKey(name)),
            order: j,
            supersetGroup: null,
            sets,
            repsMin,
            repsMax,
            ...intensityFor(rule, rpe),
            restSec,
            progressionRuleId: await ruleId(rule),
            notes: null,
          }),
        );
      }
    }
  }

  const ids = new Set(programs.map((p) => p.id));
  await db.transaction('rw', [db.programs, db.programDays, db.programExercises, db.progressionRules], async () => {
    await db.progressionRules.bulkPut(rules);
    const old = await db.programs.filter((p) => p.ownerUserId === null).toArray();
    const removed = old.filter((p) => !ids.has(p.id) && !p.deletedAt);
    if (removed.length) await db.programs.bulkPut(removed.map((p) => ({ ...p, deletedAt: at, updatedAt: at })));
    // дни и упражнения библиотечных программ пересоздаём целиком (у них стабильные id)
    const oldDays = await db.programDays.filter((d) => ids.has(d.programId) || removed.some((r) => r.id === d.programId)).toArray();
    const newDayIds = new Set(days.map((d) => d.id));
    const staleDays = oldDays.filter((d) => !newDayIds.has(d.id));
    if (staleDays.length) await db.programDays.bulkPut(staleDays.map((d) => ({ ...d, deletedAt: at, updatedAt: at })));
    const newExIds = new Set(exercises.map((e) => e.id));
    const staleEx = await db.programExercises.filter((e) => oldDays.some((d) => d.id === e.programDayId) && !newExIds.has(e.id)).toArray();
    if (staleEx.length) await db.programExercises.bulkPut(staleEx.map((e) => ({ ...e, deletedAt: at, updatedAt: at })));
    await db.programs.bulkPut(programs);
    await db.programDays.bulkPut(days);
    await db.programExercises.bulkPut(exercises);
  });
  // версию пишем отдельно, чтобы не держать блокировку служебной таблицы
  await setMeta(db, 'programSeedVersion', PROGRAM_SEED_VERSION);
  return { updated: true };
}
