import { expect, test, type Page } from '@playwright/test';
import { goTo, num, onboard } from './helpers';

/** Выбрать продукт в списке по точному началу названия. */
async function pick(page: Page, name: string) {
  await page.locator('button.food-option').filter({ has: page.locator('.food-name', { hasText: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) }) }).first().click();
}

async function addFood(page: Page, meal: 'Завтрак' | 'Обед' | 'Ужин' | 'Перекус', query: string, name: string, grams?: string) {
  await page.getByRole('button', { name: `Добавить: ${meal}` }).click();
  const sheet = page.getByRole('dialog', { name: 'Добавить еду' });
  await sheet.getByLabel('Поиск продукта').fill(query);
  await pick(page, name);
  const amount = page.getByRole('dialog', { name });
  if (grams) await amount.getByLabel('Количество').fill(grams);
  await amount.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Добавить еду' }).getByRole('status')).toContainText(`Добавлено: ${name}`);
  await page.getByRole('button', { name: 'Готово' }).click();
}

test.describe('Питание', () => {
  test.beforeEach(async ({ page }) => {
    await onboard(page);
    await goTo(page, 'Питание');
    await expect(page.getByTestId('diary-date')).toHaveText('Сегодня');
  });

  test('поиск → порция по умолчанию → запись в дневник → кольцо и остаток', async ({ page }) => {
    await page.getByRole('button', { name: 'Добавить: Завтрак' }).click();
    await page.getByLabel('Поиск продукта').fill('овсяная каша мол');
    await pick(page, 'Овсяная каша на молоке 2,5%');
    const amount = page.getByRole('dialog', { name: 'Овсяная каша на молоке 2,5%' });
    await expect(amount.getByLabel('Количество')).toHaveValue('250'); // порция из базы
    await expect(amount.getByTestId('amount-preview')).toContainText('255 ккал');
    await amount.getByRole('button', { name: 'Добавить', exact: true }).click();
    await page.getByRole('button', { name: 'Готово' }).click();

    await expect(page.getByTestId('meal-breakfast')).toContainText('Овсяная каша на молоке 2,5%');
    await expect(page.getByTestId('meal-breakfast')).toContainText('255 ккал');
    await expect(page.getByTestId('kcal-left')).toHaveText(/Осталось 1\s637 ккал/); // 1892 − 255

    // главный экран показывает то же
    await goTo(page, 'Сегодня');
    await expect(page.getByTestId('kcal-left')).toHaveText(/Осталось 1\s637 ккал/);
  });

  test('«+» → Еда: порция «1 шт», приём пищи можно сменить', async ({ page }) => {
    await page.getByRole('button', { name: 'Быстрое добавление' }).click();
    await page.getByRole('dialog', { name: 'Добавить' }).getByRole('button', { name: /Еда/ }).click();
    await page.getByLabel('Поиск продукта').fill('банан');
    await pick(page, 'Банан');
    const amount = page.getByRole('dialog', { name: 'Банан' });
    await amount.getByRole('button', { name: /1 шт \(без кожуры\) · 120 г/ }).click();
    await amount.getByRole('radio', { name: 'Перекус' }).click();
    await expect(amount.getByTestId('amount-preview')).toContainText('115 ккал');
    await amount.getByRole('button', { name: 'Добавить', exact: true }).click();
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByTestId('meal-snack')).toContainText('Банан');
    await expect(page.getByTestId('meal-snack')).toContainText('120 г');
  });

  test('правка записи: вес, перенос в другой приём, удаление', async ({ page }) => {
    await addFood(page, 'Завтрак', 'гречка вар', 'Гречка варёная', '200');
    await page.getByTestId('meal-breakfast').getByRole('button', { name: /Гречка варёная/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Гречка варёная' });
    await sheet.getByLabel('Количество').fill('100');
    await sheet.getByRole('radio', { name: 'Обед' }).click();
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByTestId('meal-lunch')).toContainText('110 ккал');
    await expect(page.getByTestId('meal-breakfast')).not.toContainText('Гречка');

    await page.getByTestId('meal-lunch').getByRole('button', { name: /Гречка варёная/ }).click();
    await page.getByRole('dialog', { name: 'Гречка варёная' }).getByRole('button', { name: 'Удалить' }).click();
    await expect(page.getByTestId('meal-lunch')).not.toContainText('Гречка');
    await expect(page.getByTestId('kcal-left')).toHaveText(/Осталось 1\s892 ккал/);
  });

  test('нулевой и пустой вес не добавляются', async ({ page }) => {
    await page.getByRole('button', { name: 'Добавить: Обед' }).click();
    await page.getByLabel('Поиск продукта').fill('рис бел вар');
    await pick(page, 'Рис белый варёный');
    const amount = page.getByRole('dialog', { name: 'Рис белый варёный' });
    await amount.getByLabel('Количество').fill('0');
    await expect(amount.getByRole('button', { name: 'Добавить', exact: true })).toBeDisabled();
    await amount.getByLabel('Количество').fill('');
    await expect(amount.getByRole('button', { name: 'Добавить', exact: true })).toBeDisabled();
  });

  test('«Скопировать вчерашний день» и «Повторить со вчера»', async ({ page }) => {
    await page.getByRole('button', { name: 'Предыдущий день' }).click();
    await expect(page.getByTestId('diary-date')).toHaveText('Вчера');
    await addFood(page, 'Завтрак', 'творог 5', 'Творог 5%', '200');
    await page.getByRole('button', { name: 'Следующий день' }).click();
    await page.getByRole('button', { name: 'Скопировать вчерашний день' }).click();
    await expect(page.getByTestId('meal-breakfast')).toContainText('Творог 5%');

    // повтор отдельного приёма в другой приём не мешает: копируем вчерашний завтрак ещё раз
    await page.getByRole('button', { name: 'Действия: Завтрак' }).click();
    await page.getByRole('button', { name: 'Повторить завтрак со вчера' }).click();
    await expect(page.getByTestId('meal-breakfast').locator('.entry')).toHaveCount(2);
  });

  test('шаблон приёма пищи: сохранить и применить к другому приёму', async ({ page }) => {
    await addFood(page, 'Завтрак', 'яйцо кур', 'Яйцо куриное', '100');
    await page.getByRole('button', { name: 'Действия: Завтрак' }).click();
    await page.getByRole('button', { name: 'Сохранить как шаблон' }).click();
    await page.getByLabel('Название шаблона').fill('Яичный завтрак');
    await page.getByRole('button', { name: 'Сохранить шаблон' }).click();

    await page.getByRole('button', { name: 'Действия: Ужин' }).click();
    await page.locator('button.food-option', { hasText: 'Яичный завтрак' }).click();
    await expect(page.getByTestId('meal-dinner')).toContainText('Яйцо куриное');
    await expect(page.getByTestId('meal-dinner')).toContainText('157 ккал');
  });

  test('свой продукт: создать из поиска, предупреждение о калориях, сразу добавить', async ({ page }) => {
    await page.getByRole('button', { name: 'Добавить: Перекус' }).click();
    await page.getByLabel('Поиск продукта').fill('Батончик Фитнес');
    await page.getByRole('button', { name: 'Создать «Батончик Фитнес»' }).click();
    const form = page.getByRole('dialog', { name: 'Новый продукт' });
    await expect(form.getByLabel('Название')).toHaveValue('Батончик Фитнес');
    await form.getByLabel('Ккал').fill('900');
    await form.getByLabel('Белки').fill('20');
    await form.getByLabel('Жиры').fill('10');
    await form.getByLabel('Углеводы').fill('40');
    await expect(form.getByText(/не сходится|По БЖУ выходит/)).toBeVisible();
    await form.getByLabel('Ккал').fill('330');
    await expect(form.getByText(/По БЖУ выходит/)).toBeHidden();
    await form.getByRole('button', { name: '+ Добавить порцию' }).click();
    await form.getByLabel('Порция 1: название').fill('1 шт');
    await form.getByLabel('Порция 1: вес').fill('40');
    await form.getByRole('button', { name: 'Создать продукт' }).click();

    const amount = page.getByRole('dialog', { name: 'Батончик Фитнес' });
    await expect(amount.getByLabel('Количество')).toHaveValue('40');
    await amount.getByRole('button', { name: 'Добавить', exact: true }).click();
    await page.getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByTestId('meal-snack')).toContainText('132'); // 330 × 0,4

    await page.getByRole('radio', { name: 'Мои продукты' }).click();
    await expect(page.getByTestId('own-foods')).toContainText('Батончик Фитнес');
  });

  test('рецепт: ингредиенты, уварка, порции → в дневник по поиску', async ({ page }) => {
    await page.getByRole('radio', { name: 'Рецепты' }).click();
    await page.getByTestId('recipes').getByRole('button', { name: 'Создать' }).click();
    const sheet = page.getByRole('dialog', { name: 'Новый рецепт' });
    await sheet.getByLabel('Название').fill('Гречка с маслом');
    await sheet.getByLabel('Поиск ингредиента').fill('гречка сух');
    await pick(page, 'Гречка сухая');
    await sheet.getByLabel('Гречка сухая: вес').fill('200');
    await sheet.getByLabel('Поиск ингредиента').fill('масло слив 82');
    await pick(page, 'Масло сливочное 82,5%');
    await sheet.getByLabel('Масло сливочное 82,5%: вес').fill('20');
    await sheet.getByLabel('Вес готового блюда (необяз.)').fill('600');
    await sheet.getByRole('button', { name: 'Больше' }).click(); // 3 порции
    await expect(sheet).toContainText(/порция 200 г = 259 ккал/);
    await sheet.getByRole('button', { name: 'Сохранить рецепт' }).click();
    await expect(page.getByTestId('recipes')).toContainText('Гречка с маслом');
    await expect(page.getByTestId('recipes')).toContainText('259 ккал');

    await page.getByRole('radio', { name: 'Дневник' }).click();
    await addFood(page, 'Ужин', 'гречка с мас', 'Гречка с маслом', '200');
    await expect(page.getByTestId('meal-dinner')).toContainText('259 ккал');
  });

  test('неделя: график и статистика, переход по дням; данные переживают перезагрузку', async ({ page }) => {
    await addFood(page, 'Обед', 'куриная грудка вар', 'Куриная грудка варёная', '200');
    await expect(page.getByTestId('logged-days')).toHaveText('1 из 7');
    await page.getByText('Показать таблицей').click();
    await expect(page.getByTestId('week-card').locator('tbody tr')).toHaveCount(7);

    await page.reload();
    await expect(page.getByTestId('meal-lunch')).toContainText('Куриная грудка варёная');
    expect(num(await page.getByTestId('meal-lunch').locator('.entry-kcal').textContent())).toBe(274);
  });
});
