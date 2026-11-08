import { expect, test } from '@playwright/test';
import { goTo, onboard } from './helpers';

/** Ошибки из внешней проверки приложения: каждая закреплена тестом. */
test.describe('Найденные при внешней проверке', () => {
  test('пустые графики самочувствия не говорят про упражнения', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Прогресс');
    await page.getByRole('radio', { name: 'Самочувствие' }).click();
    await expect(page.getByText('График появится после второй отметки сна.')).toBeVisible();
    await expect(page.getByText('График появится после второй отметки энергии.')).toBeVisible();
    await expect(page.getByText(/с этим упражнением/)).toHaveCount(0);
  });

  test('отчёт открывается на текущей неделе', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-08T12:00:00') }); // воскресенье
    await onboard(page);
    await goTo(page, 'Прогресс');
    await expect(page.getByTestId('report-week')).toContainText('2 ноября — 8 ноября');
    await expect(page.getByTestId('weekly-report')).toContainText('неделя ещё идёт');
  });

  test('новый пользователь в понедельник тоже видит текущую неделю', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-09T12:00:00') }); // понедельник
    await onboard(page);
    await goTo(page, 'Прогресс');
    await expect(page.getByTestId('report-week')).toContainText('9 ноября — 15 ноября');
  });

  test('дробные повторы отклоняются и подход не отмечается', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Тренировки');
    await page.getByTestId('start-card').getByRole('button', { name: /Свободная тренировка|Начать тренировку|Прод/ }).click();
    await page.getByRole('button', { name: 'Добавить упражнение' }).click();
    const picker = page.getByRole('dialog', { name: 'Добавить упражнение' });
    await picker.getByLabel('Поиск упражнения').fill('жим штанги лёжа');
    await picker.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: /^Жим штанги лёжа$/ }) }).first().click();
    const block = page.getByTestId('exercise-block').filter({ hasText: 'Жим штанги лёжа' });
    await block.getByLabel('Подход 1: кг').fill('80');
    await block.getByLabel('Подход 1: повт.').fill('8,5');
    await block.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(block.getByText('Повторы — целое число')).toBeVisible();
    await expect(block.getByRole('button', { name: 'Подход 1: выполнен' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('99 999 г: предел виден сразу, запись не создаётся', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    await page.getByLabel('Поиск продукта').fill('гречка варёная');
    await page.locator('button.food-option').first().click();
    await page.getByLabel('Количество').fill('99999');
    await expect(page.getByText('Не больше 5000 г за раз')).toBeVisible();
    await expect(page.getByTestId('amount-preview')).toContainText('— ккал');
    await expect(page.getByRole('button', { name: 'Добавить', exact: true })).toBeDisabled();
  });

  test('ссылка-кнопка выглядит как кнопка', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Сегодня');
    const link = page.getByRole('link', { name: 'Дневник питания' });
    const css = await link.evaluate((el) => {
      const s = getComputedStyle(el);
      const body = getComputedStyle(document.body);
      return { decoration: s.textDecorationLine, color: s.color, text: body.color };
    });
    expect(css.decoration).toBe('none');
    expect(css.color).toBe(css.text);
  });

  test('форма веса: после «Введите число» показывается точная причина', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Профиль');
    await page.getByTestId('weights-card').getByRole('button').first().click();
    const sheet = page.getByRole('dialog', { name: 'Вес' });
    const input = sheet.getByLabel('Вес', { exact: true });
    await input.fill('');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByRole('alert')).toHaveText('Введите число');
    await input.fill('500');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByRole('alert')).toContainText(/от 30 до 300/);
  });

  test('форма продукта: ошибка исчезает, когда поле исправлено', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    await page.getByRole('button', { name: 'Создать свой продукт' }).click();
    const form = page.getByRole('dialog', { name: 'Новый продукт' });
    await form.getByRole('button', { name: 'Создать продукт' }).click();
    await expect(form.getByRole('alert')).toHaveText('Введите название');
    await form.getByLabel('Название').fill('Батончик');
    await expect(form.getByRole('alert')).toHaveCount(0);
  });

  test('файл нужного формата без данных: понятная ошибка, данные на месте', async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Профиль');
    const bad = JSON.stringify({ format: 'fitcore-backup', schemaVersion: 1, tables: { users: [{ сломано: true }] } });
    await page.getByTestId('import-input').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
    await page.getByRole('button', { name: 'Заменить все данные' }).click();
    await expect(page.getByRole('status')).toContainText('Текущие данные не изменены');
    await page.reload();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByTestId('profile-weight')).toBeVisible();
  });
});
