import { describe, expect, it } from 'vitest';
import { SEED_EXERCISES } from '../seed/exercises';
import { LIBRARY, RULE_PRESETS } from './library';
import { validateProgram } from './validate';

const byName = new Map(SEED_EXERCISES.map((r) => [r[0], r]));
const TRACK = { w: 'weight_reps', r: 'reps', t: 'time', d: 'distance_time' } as const;

function toValidateInput(p: (typeof LIBRARY)[number]) {
  return {
    name: p.name,
    daysPerWeek: p.daysPerWeek,
    days: p.days.map((d) => ({
      name: d.name,
      exercises: d.ex.map(([name, sets, repsMin, repsMax]) => {
        const r = byName.get(name)!;
        return { primaryMuscle: r[1], secondaryMuscles: r[2] ? r[2].split(',') : [], movementPattern: r[5], trackingType: TRACK[r[6]], sets, repsMin, repsMax };
      }),
    })),
  };
}

describe('библиотека программ', () => {
  it('14 программ, все уровни, ключи и названия уникальны', () => {
    expect(LIBRARY).toHaveLength(14);
    expect(new Set(LIBRARY.map((p) => p.level))).toEqual(new Set(['beginner', 'intermediate', 'advanced', 'pro']));
    expect(new Set(LIBRARY.map((p) => p.key)).size).toBe(14);
    expect(new Set(LIBRARY.map((p) => p.name)).size).toBe(14);
  });

  it('все упражнения есть в каталоге, правила существуют', () => {
    const missing = LIBRARY.flatMap((p) => p.days.flatMap((d) => d.ex.filter(([n]) => !byName.has(n)).map(([n]) => `${p.key}: ${n}`)));
    expect(missing).toEqual([]);
    for (const p of LIBRARY) for (const d of p.days) for (const e of d.ex) expect(RULE_PRESETS[e[4]], `${p.key} ${e[0]}`).toBeDefined();
  });

  it('процентные правила — только для упражнений с весом; RPE-цель задана для правил по RPE', () => {
    for (const p of LIBRARY)
      for (const d of p.days)
        for (const [name, , , , rule, , rpe] of d.ex) {
          if (rule.startsWith('wave') || rule.startsWith('block')) expect(byName.get(name)![6], name).toBe('w');
          if (rpe !== undefined) expect(rpe).toBeGreaterThanOrEqual(6);
        }
  });

  it('домашняя программа не требует оборудования зала', () => {
    const gymOnly = new Set(['barbell', 'machine', 'cable', 'smith', 'trap_bar', 'ez_bar']);
    for (const p of LIBRARY.filter((x) => x.location === 'home'))
      for (const d of p.days) for (const [name] of d.ex) expect(gymOnly.has(byName.get(name)![3]), name).toBe(false);
  });

  for (const p of LIBRARY) {
    it(`«${p.name}» проходит проверку без ошибок и предупреждений`, () => {
      const r = validateProgram(toValidateInput(p));
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
    });
  }
});
