import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const NAV = [
  { label: 'Питание', path: '/nutrition', heading: 'Питание' },
  { label: 'Тренировки', path: '/training', heading: 'Тренировки' },
  { label: 'Прогресс', path: '/progress', heading: 'Прогресс' },
  { label: 'Профиль', path: '/profile', heading: 'Профиль' },
  { label: 'Сегодня', path: '/', heading: 'Сегодня' },
];

const nav = (page: Page) => page.getByRole('navigation', { name: 'Основные разделы' });

/** Минимальная корректная резервная копия: 1 пользователь + 1 продукт + запись журнала. */
function makeBackup() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const at = '2026-11-07T10:00:00.000Z';
  return {
    format: 'fitcore-backup',
    schemaVersion: 1,
    exportedAt: at,
    tables: {
      users: [
        {
          id: userId,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
          displayName: 'Тестовый',
          email: null,
          locale: 'ru',
          unitSystem: 'metric',
          timezone: 'Europe/Moscow',
        },
      ],
      foods: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
          ownerUserId: null,
          name: 'Овсянка',
          brand: null,
          barcode: null,
          kcal100: 352,
          protein100: 12.3,
          fat100: 6.1,
          carbs100: 59.5,
          fiber100: 8,
          source: 'seed',
          verified: true,
        },
      ],
      activityLog: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          userId,
          entity: 'users',
          entityId: userId,
          action: 'create',
          diff: {},
          occurredAt: at,
        },
      ],
    },
  };
}

test.describe('Каркас приложения', () => {
  test('загружается главный экран без ошибок в консоли', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Сегодня' })).toBeVisible();
    await expect(page.getByTestId('today-nutrition')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('все 5 вкладок переключаются', async ({ page }) => {
    await page.goto('/');
    for (const item of NAV) {
      await nav(page).getByRole('link', { name: item.label }).click();
      await expect(page).toHaveURL(new RegExp(`${item.path === '/' ? '/$' : item.path}`));
      await expect(page.getByRole('heading', { level: 1, name: item.heading })).toBeVisible();
    }
  });

  test('неизвестный адрес ведёт на главный экран', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Сегодня' })).toBeVisible();
  });

  test('кнопка «+» открывает меню и закрывается по Escape', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Быстрое добавление' }).click();
    const dialog = page.getByRole('dialog', { name: 'Добавить' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button')).toHaveCount(6); // 5 действий + «Закрыть»
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('нет горизонтальной прокрутки', async ({ page }) => {
    for (const path of ['/', '/profile', '/training']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test('тема сохраняется после перезагрузки', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('radio', { name: 'Тёмная' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Тёмная' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: 'Как в системе' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  });
});

test.describe('База данных: импорт, экспорт, сохранность', () => {
  test('импорт → данные переживают перезагрузку → экспорт отдаёт их обратно', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByTestId('total-records')).toHaveText('0');

    await page.getByTestId('import-input').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(makeBackup())),
    });
    await page.getByRole('button', { name: 'Заменить все данные' }).click();
    await expect(page.getByRole('status')).toContainText('Загружено записей: 3');
    await expect(page.getByTestId('total-records')).toHaveText('3');

    // данные хранятся в IndexedDB и не теряются после перезагрузки
    await page.reload();
    await expect(page.getByTestId('total-records')).toHaveText('3');

    // журнал изменений виден в интерфейсе
    await page.getByText('Журнал изменений (последние 20)').click();
    await expect(page.getByText('Пользователи — создано')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Экспорт в JSON' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^fitcore-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const exported = JSON.parse(await readFile((await download.path())!, 'utf-8'));
    expect(exported.format).toBe('fitcore-backup');
    expect(exported.tables.users).toHaveLength(1);
    expect(exported.tables.users[0].displayName).toBe('Тестовый');
    expect(exported.tables.foods[0].name).toBe('Овсянка');
  });

  test('битый файл — понятная ошибка, данные не тронуты', async ({ page }) => {
    await page.goto('/profile');
    await page.getByTestId('import-input').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('это не json'),
    });
    await expect(page.getByRole('status')).toContainText('не JSON');

    await page.getByTestId('import-input').setInputFiles({
      name: 'other.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ hello: 'world' })),
    });
    await page.getByRole('button', { name: 'Заменить все данные' }).click();
    await expect(page.getByRole('status')).toContainText('Неизвестный формат');
    await expect(page.getByTestId('total-records')).toHaveText('0');
  });

  test('отмена импорта ничего не меняет', async ({ page }) => {
    await page.goto('/profile');
    await page.getByTestId('import-input').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(makeBackup())),
    });
    await page.getByRole('button', { name: 'Отмена' }).click();
    await expect(page.getByRole('button', { name: 'Заменить все данные' })).toBeHidden();
    await expect(page.getByTestId('total-records')).toHaveText('0');
  });
});

test.describe('PWA', () => {
  test('манифест доступен', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const manifest = await res.json();
    expect(manifest.short_name).toBe('FitCore');
    expect(manifest.display).toBe('standalone');
  });

  test('приложение открывается без интернета', async ({ page, context }) => {
    await page.goto('/');
    // ждём, пока service worker установится и возьмёт страницу под контроль
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      }
    });
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Сегодня' })).toBeVisible();
    await nav(page).getByRole('link', { name: 'Профиль' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Профиль' })).toBeVisible();
    await context.setOffline(false);
  });
});
