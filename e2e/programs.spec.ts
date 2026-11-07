import { expect, test, type Page } from '@playwright/test';
import { goTo, onboard } from './helpers';

async function openLibraryProgram(page: Page, name: string) {
  await goTo(page, 'Тренировки');
  await page.getByRole('radio', { name: 'Программы' }).click();
  await page.getByTestId('library').locator('a.program-row', { hasText: name }).first().click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test.describe('Программы', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page); // средний опыт, похудение, 3 дня, зал
  });

  test('подбор по профилю, запись, тренировка по плану, переход к следующему дню', async ({ page }) => {
    await goTo(page, 'Тренировки');
    await page.getByRole('button', { name: 'Подобрать программу' }).click();
    const rec = page.getByTestId('recommended');
    await expect(rec.locator('a.program-row')).toHaveCount(3);

    await openLibraryProgram(page, 'Старт: фулбоди А/Б');
    await expect(page.getByTestId('program-day')).toHaveCount(2);
    await expect(page.getByTestId('program-volume')).toContainText('Грудь');
    await page.getByRole('button', { name: 'Начать программу' }).click();

    await expect(page).toHaveURL(/\/training$/);
    const card = page.getByTestId('program-today');
    await expect(card).toContainText('Старт: фулбоди А/Б');
    await expect(page.getByTestId('program-week')).toContainText('Неделя 1 из 12');
    await expect(page.getByTestId('program-next-day')).toHaveText('А — присед и жим');

    await card.getByRole('button', { name: 'Начать: А — присед и жим' }).click();
    await expect(page).toHaveURL(/\/training\/workout\//);
    const blocks = page.getByTestId('exercise-block');
    await expect(blocks).toHaveCount(5);
    await expect(blocks.first().getByTestId('plan-note')).toContainText('План: 3×5');
    // предложено 5 повторов, вес подбирается
    await expect(blocks.first().getByLabel('Подход 1: повт.')).toHaveValue('5');
    await blocks.first().getByLabel('Подход 1: кг').fill('40');
    await blocks.first().getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page.getByTestId('workout-summary')).toBeVisible();

    await goTo(page, 'Тренировки');
    await expect(page.getByTestId('program-next-day')).toHaveText('Б — тяга и плечи');

    // на главном экране — тоже программа
    await goTo(page, 'Сегодня');
    await expect(page.getByTestId('program-today')).toContainText('Б — тяга и плечи');
  });

  test('вторая тренировка дня А: вес подсказан по прошлому результату', async ({ page }) => {
    await openLibraryProgram(page, 'Сила 5×5');
    await page.getByRole('button', { name: 'Начать программу' }).click();
    // День А: жим лёжа 5×5 по 60 кг — все подходы
    await page.getByTestId('program-today').getByRole('button', { name: /^Начать:/ }).click();
    const bench = page.getByTestId('exercise-block').filter({ hasText: 'Жим штанги лёжа' });
    for (let i = 1; i <= 5; i++) {
      await bench.getByLabel(`Подход ${i}: кг`).fill('60');
      await bench.getByRole('button', { name: `Подход ${i}: выполнен` }).click();
      await expect(bench.getByRole('button', { name: `Подход ${i}: выполнен` })).toHaveAttribute('aria-pressed', 'true');
    }
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page.getByTestId('workout-summary')).toBeVisible();

    // день Б — пропускаем быстро (одна отметка), затем снова день А
    await goTo(page, 'Тренировки');
    await page.getByTestId('program-today').getByRole('button', { name: /^Начать:/ }).click();
    const first = page.getByTestId('exercise-block').first();
    await first.getByLabel('Подход 1: кг').fill('40');
    await first.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();

    await goTo(page, 'Тренировки');
    await page.getByTestId('program-today').getByRole('button', { name: /^Начать:/ }).click();
    const bench2 = page.getByTestId('exercise-block').filter({ hasText: 'Жим штанги лёжа' });
    await expect(bench2.getByLabel('Подход 1: кг')).toHaveValue('62,5');
    await expect(bench2.getByTestId('plan-note')).toContainText('+2,5 кг');
  });

  test('процентная программа: тренировочные максимумы → веса в процентах', async ({ page }) => {
    await openLibraryProgram(page, 'Пауэрлифтинг: подводка 12 недель');
    await page.getByRole('button', { name: 'Начать программу' }).click();
    const sheet = page.getByRole('dialog', { name: 'Тренировочные максимумы' });
    await sheet.getByRole('button', { name: 'Начать программу' }).click();
    await expect(sheet.getByRole('alert')).toContainText('Укажите максимум');
    await sheet.getByLabel('Приседания со штангой').fill('140');
    await sheet.getByLabel('Жим штанги лёжа').fill('100');
    await sheet.getByLabel('Становая тяга').fill('170');
    await sheet.getByRole('button', { name: 'Начать программу' }).click();
    await expect(page).toHaveURL(/\/training$/);
    await page.getByTestId('program-today').getByRole('button', { name: /^Начать:/ }).click();
    const squat = page.getByTestId('exercise-block').filter({ hasText: 'Приседания со штангой' });
    await expect(squat.getByLabel('Подход 1: кг')).toHaveValue('97,5'); // 70% от 140
    await expect(squat.getByTestId('plan-note')).toContainText('70%');
  });

  test('конструктор: проверка на лету, сохранение своей программы', async ({ page }) => {
    await goTo(page, 'Тренировки');
    await page.getByRole('radio', { name: 'Программы' }).click();
    await page.getByTestId('own-programs').getByRole('button', { name: 'Создать' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Новая программа' })).toBeVisible();
    await page.getByLabel('Название', { exact: true }).fill('Моя фулбоди');
    // пустой день — ошибка, сохранить нельзя
    await expect(page.getByTestId('builder-validation')).toContainText('нет упражнений');
    await expect(page.getByRole('button', { name: 'Сохранить программу' })).toBeDisabled();

    const add = async (q: string, name: string) => {
      await page.getByRole('button', { name: 'Добавить упражнение в день 1' }).click();
      const sh = page.getByRole('dialog', { name: 'Добавить упражнение' });
      await sh.getByLabel('Поиск упражнения').fill(q);
      await sh.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: new RegExp(`^${name}$`) }) }).first().click();
      await expect(page.getByTestId('builder-exercise').filter({ hasText: name })).toBeVisible();
    };
    await add('жим штанги лёж', 'Жим штанги лёжа');
    await expect(page.getByTestId('builder-validation')).toContainText('нет тяг');
    await add('тяга штанги в накл', 'Тяга штанги в наклоне');
    await add('приседания со штанг', 'Приседания со штангой');
    await add('румынская тяга со', 'Румынская тяга со штангой');
    await add('жим гантелей сид', 'Жим гантелей сидя');
    await add('тяга верхнего блока к', 'Тяга верхнего блока к груди');
    await expect(page.getByTestId('builder-validation')).toContainText('Программа сбалансирована');

    // правка: 4 подхода в жиме
    await page.getByLabel('Жим штанги лёжа: подходы').fill('4');
    await page.getByRole('button', { name: 'Сохранить программу' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Моя фулбоди' })).toBeVisible();
    await expect(page.getByTestId('program-day')).toContainText('4×6–10');

    await goTo(page, 'Тренировки');
    await page.getByRole('radio', { name: 'Программы' }).click();
    await expect(page.getByTestId('own-programs')).toContainText('Моя фулбоди');
  });

  test('копия из библиотеки — правка и удаление; остановка программы', async ({ page }) => {
    await openLibraryProgram(page, 'Верх / Низ');
    await page.getByRole('button', { name: 'Скопировать и изменить' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Изменить программу' })).toBeVisible();
    await expect(page.getByLabel('Название', { exact: true })).toHaveValue('Верх / Низ (моя)');
    await expect(page.getByTestId('builder-exercise').first()).toContainText('Жим штанги лёжа');
    await page.getByRole('button', { name: 'Сохранить программу' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Верх / Низ (моя)' })).toBeVisible();

    await page.getByRole('button', { name: 'Начать программу' }).click();
    await goTo(page, 'Тренировки');
    await expect(page.getByTestId('program-today')).toContainText('Верх / Низ (моя)');
    await page.getByTestId('program-today').getByRole('link', { name: 'Верх / Низ (моя)' }).click();
    await page.getByRole('button', { name: 'Остановить' }).click();
    await page.getByRole('button', { name: 'Да, остановить' }).click();
    await expect(page.getByRole('button', { name: 'Начать программу' })).toBeVisible();

    await page.getByRole('button', { name: 'Удалить' }).click();
    await page.getByRole('button', { name: 'Да, удалить' }).click();
    await expect(page).toHaveURL(/\/training$/);
  });
});
