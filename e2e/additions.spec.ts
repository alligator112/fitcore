import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { goTo, onboard } from './helpers';

test.describe('Сценарии С4, С6, С13', () => {
  test('С4: свободная тренировка сохраняется как шаблон и открывается как программа', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Тренировки');
    await page.getByTestId('start-card').getByRole('button', { name: /Свободная тренировка|Начать тренировку|Прод/ }).click();
    await page.getByRole('button', { name: 'Добавить упражнение' }).click();
    const picker = page.getByRole('dialog', { name: 'Добавить упражнение' });
    await picker.getByLabel('Поиск упражнения').fill('жим штанги лёжа');
    await picker.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: /^Жим штанги лёжа$/ }) }).first().click();
    const block = page.getByTestId('exercise-block').filter({ hasText: 'Жим штанги лёжа' });
    await block.getByLabel('Подход 1: кг').fill('60');
    await block.getByLabel('Подход 1: повт.').fill('8');
    await block.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(block.getByRole('button', { name: 'Подход 1: выполнен' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();

    const summary = page.getByTestId('workout-summary');
    await summary.getByRole('button', { name: 'Сохранить как шаблон' }).click();
    await summary.getByLabel('Название шаблона').fill('Мой жим');
    await summary.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await summary.getByRole('link', { name: 'Открыть программу' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Мой жим' })).toBeVisible();
    await expect(page.locator('body')).toContainText('Жим штанги лёжа');
  });

  test('С6: через 3 недели без замеров появляется напоминание и ведёт на раздел «Тело»', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-01T10:00:00') });
    await onboard(page);
    await page.clock.setSystemTime(new Date('2026-10-23T10:00:00'));
    await page.reload();
    await goTo(page, 'Прогресс');

    const reminder = page.getByTestId('insight').filter({ hasText: 'Пора сделать замеры' });
    await expect(reminder).toBeVisible();
    await reminder.getByRole('link', { name: 'Подробнее' }).click();
    await expect(page.getByRole('radio', { name: 'Тело' })).toHaveAttribute('aria-checked', 'true');
  });

  test('С13: таблица CSV скачивается с кириллицей и разделителем для Excel', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Профиль');
    await page.getByLabel('Что выгрузить таблицей').selectOption({ label: 'Вес и замеры' });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Экспорт в CSV' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^fitcore-body-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = readFileSync(await download.path(), 'utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('Дата;Показатель;Значение;Единица');
    expect(text).toMatch(/;Вес;82,4;кг/);
    await expect(page.getByRole('status')).toContainText('Таблица CSV сохранена');
  });
});
