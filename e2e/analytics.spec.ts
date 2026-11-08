import { expect, test, type Page } from '@playwright/test';
import { goTo, onboard } from './helpers';

async function checkin(page: Page, sleep: string, energy: number, soreness: number) {
  await page.getByRole('button', { name: 'Быстрое добавление' }).click();
  await page.getByRole('dialog', { name: 'Добавить' }).getByRole('button', { name: /Самочувствие/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Самочувствие' });
  await sheet.getByLabel('Сон, часов').fill(sleep);
  await sheet.getByRole('button', { name: `Энергия: ${energy}` }).click();
  await sheet.getByRole('button', { name: `Боль в мышцах: ${soreness}` }).click();
  await sheet.getByRole('button', { name: 'Сохранить' }).click();
  await expect(sheet).toBeHidden();
}

test.describe('Аналитика', () => {
  test('плохое восстановление два дня подряд → рекомендация с обоснованием; «Скрыть» убирает её', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-02T08:00:00') });
    await onboard(page);
    await checkin(page, '5', 2, 4);

    // следующий день
    await page.clock.setSystemTime(new Date('2026-11-03T08:00:00'));
    await page.reload();
    await checkin(page, '5,5', 2, 4);

    const insight = page.getByTestId('insight').filter({ hasText: 'Организм не успевает восстановиться' });
    await expect(insight).toBeVisible({ timeout: 10_000 });
    await expect(insight).toContainText('Важно');
    await expect(insight).toContainText('врачу');
    await insight.getByRole('button', { name: 'Почему?' }).click();
    await expect(insight.getByTestId('insight-why')).toContainText('сон в среднем 5,3 ч');
    await expect(insight.getByTestId('insight-why')).toContainText('Уверенность вывода');

    await insight.getByRole('button', { name: 'Скрыть', exact: true }).click();
    await insight.getByRole('button', { name: 'Не согласен' }).click();
    await expect(page.getByTestId('insight').filter({ hasText: 'Организм не успевает восстановиться' })).toHaveCount(0);
    // после перезагрузки не возвращается
    await page.reload();
    await expect(page.getByTestId('today-insights')).toBeVisible();
    await expect(page.getByTestId('insight').filter({ hasText: 'Организм не успевает восстановиться' })).toHaveCount(0);
  });

  test('без данных — «Всё в порядке», без ложных тревог', async ({ page }) => {
    await onboard(page);
    await expect(page.getByTestId('today-insights')).toContainText('Всё в порядке');
  });

  test('недельный отчёт: прошлая неделя до начала учёта, текущая — с питанием', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-04T10:00:00') }); // среда
    await onboard(page);
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    await page.getByLabel('Поиск продукта').fill('гречка вар');
    await page.locator('button.food-option', { hasText: 'Гречка варёная' }).first().click();
    await page.getByRole('button', { name: 'Добавить', exact: true }).click();
    await page.getByRole('button', { name: 'Готово' }).click();

    await goTo(page, 'Прогресс');
    await expect(page.getByRole('radio', { name: 'Отчёт' })).toHaveAttribute('aria-checked', 'true');
    const report = page.getByTestId('weekly-report');
    await expect(page.getByTestId('report-week')).toContainText('2 ноября — 8 ноября');
    await expect(page.getByTestId('report-kcal')).toContainText('220 ккал'); // 200 г гречки
    await expect(page.getByTestId('report-workouts')).toContainText('0');
    await report.getByRole('button', { name: 'Предыдущая неделя' }).click();
    await expect(page.getByTestId('report-week')).toContainText('26 октября — 1 ноября');
    await expect(report).toContainText('За эту неделю записей нет');
  });
});
