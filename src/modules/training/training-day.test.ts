import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stableId } from '@/core/ids';
import { exerciseKey } from '@/modules/training/seed/seed';
import { createWorld, type World } from '@/test/world';

describe('тренировочный день для нормы калорий', () => {
  let w: World;
  let U: string;
  let bench: string;

  beforeEach(async () => {
    w = await createWorld('2026-11-01');
    U = await w.onboard();
    bench = await stableId(exerciseKey('Жим штанги лёжа'));
  });
  afterEach(async () => {
    await w.db.delete();
  });

  const isTraining = () => w.training.isTrainingDay(U, w.today());
  const kcal = async () => (await w.nutrition.getDay(U, w.today())).target!.kcal;

  it('один-два подхода не поднимают норму', async () => {
    const before = await kcal();
    const summary = await w.workout(U, [{ id: bench, sets: [[60, 8], [60, 8]] }]);
    expect(summary.trainingDay).toBe(false);
    expect(await isTraining()).toBe(false);
    expect(await kcal()).toBe(before);
  });

  it('три подхода поднимают норму', async () => {
    const before = await kcal();
    const summary = await w.workout(U, [{ id: bench, sets: [[60, 8], [60, 8], [60, 8]] }]);
    expect(summary.trainingDay).toBe(true);
    expect(await isTraining()).toBe(true);
    expect(await kcal()).toBeGreaterThan(before);
  });

  it('подходы двух тренировок за день складываются', async () => {
    await w.workout(U, [{ id: bench, sets: [[60, 8], [60, 8]] }]);
    expect(await isTraining()).toBe(false);
    const second = await w.workout(U, [{ id: bench, sets: [[60, 8]] }]);
    expect(second.trainingDay).toBe(true);
  });

  async function cardio(minutes: number) {
    const run = (await w.db.exercises.toArray()).find((e) => e.trackingType === 'distance_time')!;
    const s = await w.training.start(U);
    const we = await w.training.addExercise(U, s.id, run.id);
    const set = (await w.training.getWorkout(U, s.id)).blocks.find((b) => b.we.id === we.id)!.sets[0]!;
    await w.training.updateSet(U, set.id, { distanceM: 5000, durationSec: minutes * 60, completed: true });
    return w.training.finish(U, s.id);
  }

  it('долгое кардио — тренировочный день, хотя записано одним подходом', async () => {
    expect((await cardio(25)).trainingDay).toBe(true);
  });

  it('короткое кардио — нет', async () => {
    expect((await cardio(10)).trainingDay).toBe(false);
  });

  it('разминочные подходы не считаются', async () => {
    const s = await w.training.start(U);
    const we = await w.training.addExercise(U, s.id, bench);
    for (let i = 0; i < 2; i++) await w.training.addSet(U, we.id);
    const sets = (await w.training.getWorkout(U, s.id)).blocks[0]!.sets;
    expect(sets).toHaveLength(3);
    for (const [i, set] of sets.entries()) {
      await w.training.updateSet(U, set.id, { weightKg: 40, reps: 10, completed: true, setType: i === 0 ? 'warmup' : 'working' });
    }
    expect(await isTraining()).toBe(false);
  });
});
