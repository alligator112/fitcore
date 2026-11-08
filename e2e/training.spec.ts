import { expect, test, type Page } from '@playwright/test';
import { goTo, onboard } from './helpers';

async function startWorkout(page: Page) {
  await goTo(page, 'Тренировки');
  await page.getByTestId('start-card').getByRole('button', { name: /Свободная тренировка|Начать тренировку|Продолжить тренировку/ }).click();
  await expect(page).toHaveURL(/\/training\/workout\//);
}

async function addExercise(page: Page, query: string, name: string) {
  await page.getByRole('button', { name: 'Добавить упражнение' }).click();
  const sheet = page.getByRole('dialog', { name: 'Добавить упражнение' });
  await sheet.getByLabel('Поиск упражнения').fill(query);
  await sheet.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: new RegExp(`^${name}$`) }) }).first().click();
  await expect(page.getByTestId('exercise-block').filter({ hasText: name })).toBeVisible();
}

function block(page: Page, name: string) {
  return page.getByTestId('exercise-block').filter({ hasText: name });
}

/** Заполнить подход i (с 1) и отметить выполненным. */
async function doSet(page: Page, name: string, i: number, weight: string, reps: string) {
  const b = block(page, name);
  await b.getByLabel(`Подход ${i}: кг`).fill(weight);
  await b.getByLabel(`Подход ${i}: повт.`).fill(reps);
  await b.getByRole('button', { name: `Подход ${i}: выполнен` }).click();
  await expect(b.getByRole('button', { name: `Подход ${i}: выполнен` })).toHaveAttribute('aria-pressed', 'true');
}

async function finish(page: Page, rpe?: string) {
  await page.getByRole('button', { name: 'Завершить тренировку' }).click();
  const sheet = page.getByRole('dialog', { name: 'Завершить тренировку' });
  if (rpe) await sheet.getByRole('button', { name: rpe, exact: true }).click();
  await sheet.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page.getByTestId('workout-summary')).toBeVisible();
}

test.describe('Тренировки', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page);
  });

  test('полный цикл: упражнение → подходы → таймер отдыха → завершение → итоги, история, норма питания выше', async ({ page }) => {
    await startWorkout(page);
    await addExercise(page, 'жим штанги лёж', 'Жим штанги лёжа');
    await expect(block(page, 'Жим штанги лёжа').getByTestId('previous')).toContainText('Первый раз');
    await doSet(page, 'Жим штанги лёжа', 1, '60', '10');
    await expect(page.getByTestId('rest-time')).toBeVisible(); // таймер отдыха запустился
    await block(page, 'Жим штанги лёжа').getByRole('button', { name: 'Добавить подход: Жим штанги лёжа' }).click();
    // второй подход предзаполнен значениями первого
    await expect(block(page, 'Жим штанги лёжа').getByLabel('Подход 2: кг')).toHaveValue('60');
    await block(page, 'Жим штанги лёжа').getByRole('button', { name: 'Подход 2: выполнен' }).click();
    await expect(page.getByTestId('workout-stats')).toContainText(/Подходов: 2 · Объём: 1\s200 кг/);
    await block(page, 'Жим штанги лёжа').getByRole('button', { name: 'Добавить подход: Жим штанги лёжа' }).click();
    await expect(block(page, 'Жим штанги лёжа').getByLabel('Подход 3: кг')).toHaveValue('60');
    await block(page, 'Жим штанги лёжа').getByRole('button', { name: 'Подход 3: выполнен' }).click();
    await expect(page.getByTestId('workout-stats')).toContainText(/Подходов: 3 · Объём: 1\s800 кг/);

    await finish(page, '8');
    await expect(page.getByTestId('workout-summary')).toContainText('Подходов');
    await expect(page.getByTestId('workout-summary')).toContainText(/1\s800 кг/);
    await expect(page.getByTestId('training-day-note')).toContainText('норма калорий на сегодня повышена');

    await goTo(page, 'Тренировки');
    await expect(page.getByTestId('history')).toContainText('Жим штанги лёжа');

    await goTo(page, 'Сегодня');
    await expect(page.getByTestId('today-workout-done')).toContainText(/3 подх\. · 1\s800 кг/);
    // тренировочный день: 1892 + 290 (3,5 ккал × 82,4 кг)
    await expect(page.getByTestId('day-summary')).toContainText(/из 2\s182 ккал/);
    await expect(page.getByTestId('kcal-left')).toContainText('тренировочный день');
  });

  test('вторая тренировка: прошлый результат подставлен, новый рекорд в итогах', async ({ page }) => {
    await startWorkout(page);
    await addExercise(page, 'приседания со штанг', 'Приседания со штангой');
    await doSet(page, 'Приседания со штангой', 1, '80', '5');
    await finish(page);
    await expect(page.getByTestId('workout-summary')).toContainText('Рекордов сегодня нет');

    await startWorkout(page);
    await addExercise(page, 'приседания со штанг', 'Приседания со штангой');
    const b = block(page, 'Приседания со штангой');
    await expect(b.getByTestId('previous')).toContainText('80×5');
    await expect(b.getByLabel('Подход 1: кг')).toHaveValue('80');
    await doSet(page, 'Приседания со штангой', 1, '85', '5');
    await finish(page);
    await expect(page.getByTestId('new-records')).toContainText('Приседания со штангой');
    await expect(page.getByTestId('new-records')).toContainText('было 80');

    await goTo(page, 'Тренировки');
    await page.getByRole('radio', { name: 'Рекорды' }).click();
    await expect(page.getByTestId('records')).toContainText(/85 кг/);
  });

  test('проверки подхода: без веса и повторов отметить нельзя', async ({ page }) => {
    await startWorkout(page);
    await addExercise(page, 'жим штанги лёж', 'Жим штанги лёжа');
    const b = block(page, 'Жим штанги лёжа');
    await b.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(b.getByText(/Укажите вес/)).toBeVisible();
    await b.getByLabel('Подход 1: кг').fill('50');
    await b.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(b.getByText(/количество повторов/)).toBeVisible();
    await b.getByLabel('Подход 1: повт.').fill('абв');
    await b.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(b.getByText('Введите число')).toBeVisible();
    // завершить без выполненных подходов нельзя
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('alert')).toContainText('хотя бы один');
  });

  test('незавершённая тренировка переживает перезагрузку; отмена удаляет её', async ({ page }) => {
    await startWorkout(page);
    await addExercise(page, 'планк', 'Планка');
    const b = block(page, 'Планка');
    await b.getByLabel('Подход 1: сек').fill('60');
    await b.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(b.getByRole('button', { name: 'Подход 1: выполнен' })).toHaveAttribute('aria-pressed', 'true'); // сохранено
    await page.reload();
    await expect(block(page, 'Планка').getByLabel('Подход 1: сек')).toHaveValue('60');

    await goTo(page, 'Сегодня');
    await expect(page.getByTestId('today-workout').getByRole('button', { name: 'Продолжить тренировку' })).toBeVisible();
    await page.getByTestId('today-workout').getByRole('button', { name: 'Продолжить тренировку' }).click();
    await page.getByRole('button', { name: 'Отменить', exact: true }).click();
    await page.getByRole('button', { name: 'Да, отменить' }).click();
    await expect(page).toHaveURL(/\/training$/);
    await expect(page.getByTestId('start-card').getByRole('button', { name: 'Свободная тренировка' })).toBeVisible();
  });

  test('замена упражнения аналогом, кнопка «+» → Тренировка', async ({ page }) => {
    await page.getByRole('button', { name: 'Быстрое добавление' }).click();
    await page.getByRole('dialog', { name: 'Добавить' }).getByRole('button', { name: /Тренировка/ }).click();
    await expect(page).toHaveURL(/\/training\/workout\//);
    await addExercise(page, 'жим штанги лёж', 'Жим штанги лёжа');
    await page.getByRole('button', { name: 'Действия: Жим штанги лёжа' }).click();
    await page.getByRole('button', { name: 'Заменить' }).click();
    const sheet = page.getByRole('dialog', { name: 'Заменить упражнение' });
    await expect(sheet.getByText('Аналоги')).toBeVisible();
    await sheet.locator('button.food-option', { hasText: 'Жим гантелей лёжа' }).first().click();
    await expect(page.getByTestId('exercise-block')).toContainText('Жим гантелей лёжа');
    await expect(page.getByTestId('exercise-block')).not.toContainText('Жим штанги лёжа');
  });

  test('каталог: поиск, фильтр, страница упражнения с техникой; своё упражнение', async ({ page }) => {
    await goTo(page, 'Тренировки');
    await page.getByRole('radio', { name: 'Упражнения' }).click();
    const catalog = page.getByTestId('catalog');
    await catalog.getByRole('button', { name: 'Ноги', exact: true }).click();
    await expect(catalog.locator('button.food-option').first()).toBeVisible();
    await catalog.getByLabel('Поиск упражнения').fill('румынская тяга со');
    await catalog.locator('button.food-option', { hasText: 'Румынская тяга со штангой' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Румынская тяга со штангой' })).toBeVisible();
    await expect(page.getByTestId('exercise-info')).toContainText('Бицепс бедра');
    await expect(page.getByTestId('exercise-info')).toContainText('таз уходит назад');

    await goTo(page, 'Тренировки');
    await page.getByRole('radio', { name: 'Упражнения' }).click();
    await page.getByRole('button', { name: 'Своё упражнение' }).click();
    const form = page.getByRole('dialog', { name: 'Своё упражнение' });
    await form.getByLabel('Название').fill('Жим в тренажёре Хаммер');
    await form.getByRole('button', { name: 'Создать' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Жим в тренажёре Хаммер' })).toBeVisible();
  });

  test('удаление тренировки из истории пересчитывает рекорды', async ({ page }) => {
    await startWorkout(page);
    await addExercise(page, 'становая тяга', 'Становая тяга');
    await doSet(page, 'Становая тяга', 1, '100', '5');
    await finish(page);
    await page.getByRole('button', { name: 'Удалить тренировку' }).click();
    await page.getByRole('button', { name: 'Да, удалить' }).click();
    await expect(page).toHaveURL(/\/training$/);
    await expect(page.getByTestId('history')).toContainText('Завершённые тренировки появятся здесь');
    await page.getByRole('radio', { name: 'Рекорды' }).click();
    await expect(page.getByTestId('records')).toContainText('Рекорды появятся');
  });
});
