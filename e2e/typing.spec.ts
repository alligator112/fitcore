import { expect, test, type Page } from '@playwright/test';
import { goTo, onboard } from './helpers';

/**
 * Настоящий ввод с клавиатуры, по одной букве и с паузами. Остальные тесты используют fill():
 * он ставит значение напрямую и не заметит, что поле теряет фокус между нажатиями.
 */
const SLOW = { delay: 450 }; // дольше секунды на слово: успевает сработать таймер тренировки

async function startWorkout(page: Page) {
  await goTo(page, 'Тренировки');
  await page.getByTestId('start-card').getByRole('button', { name: /Свободная тренировка|Начать тренировку|Прод/ }).click();
  await expect(page).toHaveURL(/\/training\/workout\//);
}

test.describe('Ввод текста в окнах', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page);
  });

  test('поиск продукта', async ({ page }) => {
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    const input = page.getByLabel('Поиск продукта');
    await input.click();
    await input.pressSequentially('гречка', SLOW);
    await expect(input).toHaveValue('гречка');
    await expect(input).toBeFocused();
  });

  test('поиск упражнения во время идущей тренировки', async ({ page }) => {
    await startWorkout(page);
    await page.getByRole('button', { name: 'Добавить упражнение' }).click();
    const input = page.getByRole('dialog', { name: 'Добавить упражнение' }).getByLabel('Поиск упражнения');
    await input.click();
    await input.pressSequentially('жим штанги', SLOW);
    await expect(input).toHaveValue('жим штанги');
    await expect(input).toBeFocused();
  });

  test('заметка при завершении идущей тренировки', async ({ page }) => {
    await startWorkout(page);
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    const sheet = page.getByRole('dialog', { name: 'Завершить тренировку' });
    const note = sheet.locator('textarea, input[type="text"], input:not([type])').first();
    await note.click();
    await note.pressSequentially('хорошо', SLOW);
    await expect(note).toHaveValue('хорошо');
  });

  test('вес через «+» во время идущей тренировки', async ({ page }) => {
    await startWorkout(page);
    await page.getByRole('button', { name: 'Быстрое добавление' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Вес' }).click();
    const sheet = page.getByRole('dialog', { name: 'Вес' });
    const input = sheet.getByLabel('Вес', { exact: true });
    await input.click();
    await input.press('Control+a');
    await input.pressSequentially('81', SLOW);
    await expect(input).toHaveValue('81');
  });
});

test.describe('Фокус при открытии окна', () => {
  test('на телефоне поле не активируется само, на компьютере — активируется', async ({ page, isMobile }) => {
    await onboard(page);
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    const input = page.getByLabel('Поиск продукта');
    await expect(input).toBeVisible();
    await page.waitForTimeout(300); // эффекты открытия окна
    if (isMobile) await expect(input).not.toBeFocused();
    else await expect(input).toBeFocused();
  });
});
