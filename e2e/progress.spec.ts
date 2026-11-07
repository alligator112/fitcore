import { expect, test, type Page } from '@playwright/test';
import { goTo, onboard } from './helpers';

async function quick(page: Page, name: RegExp) {
  await page.getByRole('button', { name: 'Быстрое добавление' }).click();
  await page.getByRole('dialog', { name: 'Добавить' }).getByRole('button', { name }).click();
}

async function progressTab(page: Page, tab: string) {
  await goTo(page, 'Прогресс');
  await page.getByRole('radio', { name: tab }).click();
}

test.describe('Прогресс', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page);
  });

  test('самочувствие через «+»: сохраняется, видно на главном, повторная отметка правит ту же', async ({ page }) => {
    await quick(page, /Самочувствие/);
    const sheet = page.getByRole('dialog', { name: 'Самочувствие' });
    await sheet.getByLabel('Сон, часов').fill('7,5');
    await sheet.getByRole('button', { name: 'Энергия: 4' }).click();
    await sheet.getByRole('button', { name: 'Боль в мышцах: 2' }).click();
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('checkin-summary')).toContainText('Сон 7,5 ч');
    await expect(page.getByTestId('checkin-summary')).toContainText('Энергия 4/5');

    await page.getByTestId('today-checkin').getByRole('button', { name: 'Изменить' }).click();
    const again = page.getByRole('dialog', { name: 'Самочувствие' });
    await expect(again.getByLabel('Сон, часов')).toHaveValue('7,5');
    await expect(again.getByRole('button', { name: 'Энергия: 4' })).toHaveAttribute('aria-pressed', 'true');
    await again.getByRole('button', { name: 'Энергия: 2' }).click();
    await again.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByTestId('checkin-summary')).toContainText('Энергия 2/5');

    await progressTab(page, 'Самочувствие');
    await expect(page.getByTestId('wellbeing-card').locator('tbody tr')).toHaveCount(1);
  });

  test('пустая отметка и недопустимые значения не сохраняются', async ({ page }) => {
    await quick(page, /Самочувствие/);
    const sheet = page.getByRole('dialog', { name: 'Самочувствие' });
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByRole('alert')).toContainText('хотя бы один');
    await sheet.getByLabel('Сон, часов').fill('30');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByRole('alert')).toContainText('от 0 до 24');
  });

  test('замеры через «+» → таблица замеров и оценка % жира', async ({ page }) => {
    await quick(page, /Замеры/);
    const sheet = page.getByRole('dialog', { name: 'Замеры' });
    await sheet.getByLabel('Талия').fill('85');
    await sheet.getByLabel('Шея').fill('38');
    await sheet.getByLabel('Рука').fill('20000');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByRole('alert')).toContainText('Рука: от 15 до 70');
    await sheet.getByLabel('Рука').fill('36,5');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toBeHidden();

    await progressTab(page, 'Тело');
    const m = page.getByTestId('measurements-card');
    await expect(m).toContainText('Талия');
    await expect(m).toContainText('85 см');
    await expect(m).toContainText('36,5 см');
    await expect(page.getByTestId('bodyfat')).toContainText('16,1%');
  });

  test('вес: второе взвешивание → график и таблица', async ({ page }) => {
    await progressTab(page, 'Тело');
    await expect(page.getByTestId('weight-card')).toContainText('График появится после второго взвешивания');
    await page.getByTestId('weight-card').getByRole('button', { name: 'Внести' }).click();
    const sheet = page.getByRole('dialog', { name: 'Вес' });
    await sheet.getByLabel('Вес').fill('81,8');
    const yesterday = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return d.toLocaleDateString('en-CA');
    });
    await sheet.getByLabel('Дата').fill(yesterday);
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByTestId('weight-card').getByRole('img', { name: 'Вес и сглаженный тренд' })).toBeVisible();
    await page.getByTestId('weight-card').getByText('Показать таблицей').click();
    await expect(page.getByTestId('weight-table').locator('tbody tr')).toHaveCount(2);
  });

  test('регулярность: день с питанием засчитан, серия 1; сравнение периодов строится', async ({ page }) => {
    await goTo(page, 'Питание');
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    await page.getByLabel('Поиск продукта').fill('гречка вар');
    await page.locator('button.food-option', { hasText: 'Гречка варёная' }).first().click();
    await page.getByRole('button', { name: 'Добавить', exact: true }).click();
    await page.getByRole('button', { name: 'Готово' }).click();

    await progressTab(page, 'Регулярность');
    await expect(page.getByTestId('food-days')).toContainText('1 из 1');
    await expect(page.getByTestId('food-streak')).toContainText('1 дн.');
    await expect(page.getByRole('grid', { name: 'Календарь регулярности' })).toBeVisible();

    await page.getByRole('radio', { name: 'Сравнение' }).click();
    const table = page.getByTestId('compare-table');
    await expect(table).toContainText('Калории');
    await expect(table).toContainText('Тренировок');
    await page.getByRole('radio', { name: 'Свои даты' }).click();
    await page.getByLabel('Период А: с').fill('2099-01-01');
    await expect(page.getByTestId('compare-card')).toContainText('Начало периода должно быть не позже конца');
  });

  test('сила: после тренировки появляется карточка упражнения', async ({ page }) => {
    await goTo(page, 'Тренировки');
    await page.getByTestId('start-card').getByRole('button', { name: /Свободная тренировка/ }).click();
    await page.getByRole('button', { name: 'Добавить упражнение' }).click();
    const sh = page.getByRole('dialog', { name: 'Добавить упражнение' });
    await sh.getByLabel('Поиск упражнения').fill('жим штанги лёж');
    await sh.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: /^Жим штанги лёжа$/ }) }).click();
    const b = page.getByTestId('exercise-block');
    await b.getByLabel('Подход 1: кг').fill('60');
    await b.getByLabel('Подход 1: повт.').fill('8');
    await b.getByRole('button', { name: 'Подход 1: выполнен' }).click();
    await expect(b.getByRole('button', { name: 'Подход 1: выполнен' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Завершить тренировку' }).click();
    await page.getByRole('dialog', { name: 'Завершить тренировку' }).getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page.getByTestId('workout-summary')).toBeVisible();

    await progressTab(page, 'Сила');
    await expect(page.getByTestId('strength-card')).toContainText('Жим штанги лёжа');
    await expect(page.getByTestId('strength-card')).toContainText('75,2 кг'); // 60×8: (Эпли 76 + Бжицки 74,5) / 2
  });
});
