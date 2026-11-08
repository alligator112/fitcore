import { afterEach, describe, expect, it } from 'vitest';
import { stableId } from '@/core/ids';
import { exerciseKey } from '@/modules/training/seed/seed';
import { createWorld, type World } from '@/test/world';
import { csvRows, toDelimited } from './exportCsv';

describe('формат таблицы', () => {
  it('запятая в числах, пустые значения, да/нет', () => {
    expect(toDelimited([[1.5, null, true, false]], ';')).toBe('1,5;;да;нет');
  });

  it('кавычки и разделители внутри текста экранируются', () => {
    expect(toDelimited([['а;б', 'в"г', 'д\nе']], ';')).toBe('"а;б";"в""г";"д\nе"');
    expect(toDelimited([['а;б']], '\t')).toBe('а;б'); // для табуляции «;» не особый знак
  });

  it('текст, похожий на формулу, не выполнится в Excel', () => {
    expect(toDelimited([['=СУММ(A1)', '+7', '-x', '@a', 'обычный']], ';')).toBe("'=СУММ(A1);'+7;'-x;'@a;обычный");
  });

  it('отрицательное число — это число, а не формула', () => {
    expect(toDelimited([[-1.5]], ';')).toBe('-1,5');
  });
});

describe('содержимое выгрузки', () => {
  let w: World;
  afterEach(async () => {
    await w?.db.delete();
  });

  it('питание, тренировки, тело, самочувствие; удалённое не попадает', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const d = w.today();
    const [kept, removed] = await w.nutrition.addFromPhoto(U, {
      date: d,
      mealType: 'lunch',
      items: [
        { name: 'Плов', grams: 300, per100: { kcal100: 150, protein100: 6, fat100: 7, carbs100: 16 } },
        { name: 'Удалённое', grams: 100, per100: { kcal100: 100, protein100: 1, fat100: 1, carbs100: 1 } },
      ],
    });
    await w.nutrition.removeEntry(U, removed!.id);
    await w.workout(U, [{ id: await stableId(exerciseKey('Жим штанги лёжа')), sets: [[60, 8], [62.5, 6]] }]);
    await w.progress.measurements.log(U, d, d, { waist: 85.5 });
    await w.checkins.save(U, d, d, { sleepHours: 7.5, sleepQuality: 4, energy: 4, stress: 2, soreness: 1, steps: 9000, note: 'ок' });

    const food = await csvRows(w.db, 'nutrition');
    expect(food).toHaveLength(2);
    expect(food[1]).toEqual([d, 'Обед', 'Плов', 300, 450, 18, 21, 48]);
    expect(kept!.nameSnapshot).toBe('Плов');

    const lifts = await csvRows(w.db, 'training');
    expect(lifts.slice(1).map((r) => [r[1], r[2], r[3], r[4]])).toEqual([
      ['Жим штанги лёжа', 1, 60, 8],
      ['Жим штанги лёжа', 2, 62.5, 6],
    ]);

    const body = await csvRows(w.db, 'body');
    expect(body.slice(1)).toContainEqual([d, 'Вес', 82, 'кг']);
    expect(body.slice(1)).toContainEqual([d, 'Талия', 85.5, 'см']);

    expect((await csvRows(w.db, 'wellbeing'))[1]).toEqual([d, 7.5, 4, 4, 2, 1, 9000, 'ок']);
  });

  it('данных нет — только заголовок', async () => {
    w = await createWorld('2026-11-01');
    expect(await csvRows(w.db, 'training')).toHaveLength(1);
  });
});

describe('свободная тренировка как шаблон', () => {
  let w: World;
  afterEach(async () => {
    await w?.db.delete();
  });

  it('упражнения, подходы и диапазон повторов переносятся в программу, по ней можно заниматься', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const bench = await stableId(exerciseKey('Жим штанги лёжа'));
    const row = await stableId(exerciseKey('Тяга штанги в наклоне'));
    const { sessionId } = await w.workout(U, [
      { id: bench, sets: [[60, 8], [60, 8], [60, 6]] },
      { id: row, sets: [[50, 10], [50, 10]] },
    ]);

    const program = await w.programs.saveFromWorkout(U, sessionId, 'Моя жимовая');
    expect(program).toMatchObject({ name: 'Моя жимовая', ownerUserId: U, daysPerWeek: 1 });

    const view = await w.programs.get(U, program.id);
    expect(view.days).toHaveLength(1);
    expect(view.days[0]!.exercises.map((e) => [e.exercise.id, e.pe.sets, e.pe.repsMin, e.pe.repsMax])).toEqual([
      [bench, 3, 6, 8],
      [row, 2, 10, 12], // одинаковые повторы — запас для двойной прогрессии
    ]);

    await w.programs.enroll(U, program.id);
    const started = await w.programs.startWorkout(U);
    expect((await w.training.getWorkout(U, started.id)).blocks).toHaveLength(2);
  });

  it('незавершённую тренировку сохранить нельзя; пустое название отклоняется', async () => {
    w = await createWorld('2026-11-01');
    const U = await w.onboard();
    const active = await w.training.start(U);
    await expect(w.programs.saveFromWorkout(U, active.id, 'Шаблон')).rejects.toThrow(/завершите/);

    await w.training.discard(U, active.id);
    const { sessionId } = await w.workout(U, [{ id: await stableId(exerciseKey('Жим штанги лёжа')), sets: [[60, 8]] }]);
    await expect(w.programs.saveFromWorkout(U, sessionId, '   ')).rejects.toThrow(/название/i);
  });
});
