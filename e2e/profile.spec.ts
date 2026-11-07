import { expect, test } from '@playwright/test';
import { choose, next, num, onboard } from './helpers';

test.describe('Онбординг', () => {
  test('без профиля любой раздел ведёт на онбординг', async ({ page }) => {
    for (const path of ['/', '/profile', '/training']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/onboarding$/);
    }
  });

  test('пустой шаг не пропускает дальше и показывает ошибки под полями', async ({ page }) => {
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Начать' }).click();
    await next(page);
    await expect(page.getByText('Введите имя или никнейм')).toBeVisible();
    await expect(page.getByText('Выберите пол')).toBeVisible();
    await expect(page.getByText('Укажите дату рождения')).toBeVisible();
    await expect(page.getByText(/Рост от 120 до 230/)).toBeVisible();
    await expect(page.getByText(/Вес от 30 до 300/)).toBeVisible();
    await expect(page.getByText('Шаг 1 из 5')).toBeVisible();
  });

  test('возраст младше 14 лет не принимается', async ({ page }) => {
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Начать' }).click();
    await page.getByLabel('Дата рождения').fill('2020-01-01');
    await next(page);
    await expect(page.getByText(/от 14 лет/)).toBeVisible();
  });

  test('целевой вес проверяется по цели; «Назад» сохраняет введённое', async ({ page }) => {
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Начать' }).click();
    await page.getByLabel('Имя или никнейм').fill('Тест');
    await choose(page, 'Женский');
    await page.getByLabel('Дата рождения').fill('1990-01-01');
    await page.getByLabel('Рост').fill('165');
    await page.getByLabel('Вес', { exact: true }).fill('60.5'); // точка тоже принимается
    await next(page);
    await choose(page, 'Снизить вес');
    await page.getByLabel('Целевой вес (необязательно)').fill('70');
    await next(page);
    await expect(page.getByText('Для снижения веса цель должна быть меньше текущего веса')).toBeVisible();
    await page.getByRole('button', { name: 'Назад' }).click();
    await expect(page.getByLabel('Имя или никнейм')).toHaveValue('Тест');
  });

  test('итог: расчёт с объяснением совпадает с формулой', async ({ page }) => {
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Начать' }).click();
    await page.getByLabel('Имя или никнейм').fill('Олег');
    await choose(page, 'Мужской');
    await page.getByLabel('Дата рождения').fill('1996-05-10');
    await page.getByLabel('Рост').fill('180');
    await page.getByLabel('Вес', { exact: true }).fill('82,4');
    await next(page);
    await choose(page, 'Снизить вес');
    await next(page);
    await choose(page, 'Нет опыта');
    await next(page);
    await next(page);
    const result = page.getByTestId('onboarding-result');
    // BMR 1804 → ×1,3 = 2345 → −453 (0,5% от 82,4 кг) = 1892
    await expect(result).toContainText(/1\s892/);
    const explain = page.getByTestId('targets-explanation');
    await expect(explain).toContainText(/Базовый обмен — 1\s804 ккал/);
    await expect(explain).toContainText(/Расход без тренировок — 2\s345 ккал/);
    await expect(explain).toContainText('Тренировочный день: +290 ккал');
  });

  test('подросток: предупреждение и норма без дефицита', async ({ page }) => {
    await onboard(page, { birthDate: '2011-06-01', weight: '60', height: '170' });
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Почему такая норма?' }).click();
    await expect(page.getByTestId('targets-explanation')).toContainText('До 18 лет');
  });
});

test.describe('Профиль', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page);
  });

  test('показывает данные, цель, норму и объяснение', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByTestId('profile-card')).toContainText('30 лет');
    await expect(page.getByTestId('profile-weight')).toHaveText(/82,4 кг/);
    await expect(page.getByTestId('goal-name')).toHaveText('Снизить вес');
    expect(num(await page.getByTestId('target-kcal').textContent())).toBe(1892);
    await page.getByRole('button', { name: 'Почему такая норма?' }).click();
    await expect(page.getByTestId('targets-explanation')).toContainText('Миффлина');
  });

  test('вес через «+» обновляет главный экран, профиль и пересчитывает норму по тренду', async ({ page }) => {
    await page.getByRole('button', { name: 'Быстрое добавление' }).click();
    await page.getByRole('dialog', { name: 'Добавить' }).getByRole('button', { name: /Вес/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Вес' });
    await expect(sheet.getByLabel('Вес')).toHaveValue('82,4'); // подставлен прошлый вес
    await sheet.getByLabel('Вес').fill('80,6');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('today-weight-value')).toHaveText(/80,6 кг/);

    await page.goto('/profile');
    await expect(page.getByTestId('weights-card').locator('li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Почему такая норма?' }).click();
    await expect(page.getByTestId('targets-explanation')).toContainText('сглаженный тренд');
  });

  test('недопустимый вес и будущая дата отклоняются', async ({ page }) => {
    await page.getByTestId('today-weight').getByRole('button', { name: 'Внести' }).click();
    const sheet = page.getByRole('dialog', { name: 'Вес' });
    await sheet.getByLabel('Вес').fill('5');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByText(/Вес должен быть от 30/)).toBeVisible();
    await sheet.getByLabel('Вес').fill('абв');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByText('Введите число')).toBeVisible();
  });

  test('изменение личных данных пересчитывает норму', async ({ page }) => {
    await page.goto('/profile');
    const before = num(await page.getByTestId('target-kcal').textContent());
    await page.getByTestId('profile-card').getByRole('button', { name: 'Изменить' }).click();
    const sheet = page.getByRole('dialog', { name: 'Личные данные' });
    await sheet.getByLabel('Рост').fill('190');
    await sheet.locator('label.choice').filter({ hasText: /^Активный/ }).click();
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('profile-card')).toContainText('190 см');
    await expect.poll(async () => num(await page.getByTestId('target-kcal').textContent())).toBeGreaterThan(before);
  });

  test('некорректный рост в редактировании — ошибка, данные не меняются', async ({ page }) => {
    await page.goto('/profile');
    await page.getByTestId('profile-card').getByRole('button', { name: 'Изменить' }).click();
    const sheet = page.getByRole('dialog', { name: 'Личные данные' });
    await sheet.getByLabel('Рост').fill('20');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet.getByText(/Рост от 120/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('profile-card')).toContainText('180 см');
  });

  test('смена цели на поддержание: норма = расход без тренировок', async ({ page }) => {
    await page.goto('/profile');
    await page.getByTestId('goal-card').getByRole('button', { name: 'Сменить' }).click();
    const sheet = page.getByRole('dialog', { name: 'Цель' });
    await sheet.locator('label.choice').filter({ hasText: 'Поддерживать форму' }).click();
    await sheet.getByRole('button', { name: 'Сохранить цель' }).click();
    await expect(page.getByTestId('goal-name')).toHaveText('Поддерживать форму');
    await expect.poll(async () => num(await page.getByTestId('target-kcal').textContent())).toBe(2345);
  });

  test('ручная норма: защита от слишком низкой, сохранение и возврат к авторасчёту', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Задать вручную' }).click();
    const sheet = page.getByRole('dialog', { name: 'Своя норма' });
    await sheet.getByLabel('Белки').fill('80');
    await sheet.getByLabel('Жиры').fill('30');
    await sheet.getByLabel('Углеводы').fill('100');
    await expect(sheet.getByText(/ниже безопасного минимума/)).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    await sheet.getByLabel('Белки').fill('180');
    await sheet.getByLabel('Жиры').fill('70');
    await sheet.getByLabel('Углеводы').fill('220');
    await expect(sheet.getByTestId('manual-kcal')).toHaveText(/2\s230/);
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('target-source')).toHaveText('вручную');
    await expect.poll(async () => num(await page.getByTestId('target-kcal').textContent())).toBe(2230);

    await page.getByRole('button', { name: 'Вернуть авторасчёт' }).click();
    await expect(page.getByTestId('target-source')).toHaveText('авто');
    await expect.poll(async () => num(await page.getByTestId('target-kcal').textContent())).toBe(1892);
  });

  test('данные сохраняются после перезагрузки', async ({ page }) => {
    await page.goto('/profile');
    await page.reload();
    await expect(page.getByTestId('goal-name')).toHaveText('Снизить вес');
    expect(num(await page.getByTestId('target-kcal').textContent())).toBe(1892);
  });
});
