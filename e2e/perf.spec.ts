import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { goTo } from './helpers';

/**
 * Скорость на годе данных: 365 дней дневника, ~210 тренировок.
 * Файл создаётся командой npm run test:qa; без него тест пропускается.
 */
const FILE = 'node_modules/.cache/fitcore/year-backup.json';
const BUDGET_MS = 1500;

async function timed(page: Page, name: string, results: [string, number][], action: () => Promise<void>, ready: () => Promise<void>) {
  const t0 = Date.now();
  await action();
  await ready();
  results.push([name, Date.now() - t0]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `горизонтальная прокрутка на экране «${name}»`).toBeLessThanOrEqual(1);
}

test.describe.configure({ mode: 'serial' });

test('год данных: импорт и все экраны открываются быстро', async ({ page }) => {
  // Замер имеет смысл только в одиночку: при параллельном прогоне браузеры отнимают процессор друг у друга.
  test.skip(process.env.npm_lifecycle_event !== 'test:perf', 'запускается отдельно: npm run test:perf');
  test.skip(!existsSync(FILE), 'нет файла: запустите npm run test:qa');
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.clock.install({ time: new Date('2026-11-01T12:00:00') });
  await page.goto('/onboarding');
  const results: [string, number][] = [];

  await timed(
    page,
    'импорт копии за год',
    results,
    async () => {
      await page.getByTestId('import-input').setInputFiles({ name: 'year.json', mimeType: 'application/json', buffer: readFileSync(FILE) });
      await page.getByRole('button', { name: 'Заменить все данные' }).click();
    },
    async () => {
      await expect(page).toHaveURL(/\/$/, { timeout: 60_000 });
      await expect(page.getByRole('heading', { level: 1, name: /Привет/ })).toBeVisible({ timeout: 60_000 });
    },
  );
  await expect(page.getByTestId('today-insights').getByTestId('insights')).toBeVisible({ timeout: 60_000 });

  const screens: [string, () => Promise<void>, () => Promise<void>][] = [
    ['Питание', () => goTo(page, 'Питание'), () => expect(page.getByTestId('diary-date')).toBeVisible()],
    ['Тренировки', () => goTo(page, 'Тренировки'), () => expect(page.getByTestId('history')).toContainText(/\d/)],
    ['Рекорды', () => page.getByText('Рекорды', { exact: true }).click(), () => expect(page.getByTestId('records').first()).toContainText('Жим штанги лёжа')],
    ['Прогресс: отчёт', () => goTo(page, 'Прогресс'), () => expect(page.getByTestId('insights').first()).toBeVisible()],
    ['Прогресс: тело', () => page.getByText('Тело', { exact: true }).click(), () => expect(page.getByTestId('weight-last')).toBeVisible()],
    ['Прогресс: сила', () => page.getByText('Сила', { exact: true }).click(), () => expect(page.getByRole('link', { name: /Жим штанги лёжа/ }).first()).toBeVisible()],
    ['Прогресс: регулярность', () => page.getByText('Регулярность', { exact: true }).click(), () => expect(page.getByTestId('regularity-card')).toBeVisible()],
    ['Прогресс: сравнение', () => page.getByText('Сравнение', { exact: true }).click(), () => expect(page.getByTestId('compare-table')).toBeVisible()],
    ['Профиль', () => goTo(page, 'Профиль'), () => expect(page.getByTestId('profile-weight')).toBeVisible()],
    ['Сегодня', () => goTo(page, 'Сегодня'), () => expect(page.getByTestId('today-insights').getByTestId('insights')).toBeVisible()],
  ];
  for (const [name, action, ready] of screens) await timed(page, name, results, action, ready);

  console.log(results.map(([n, ms]) => `${String(ms).padStart(6)} мс  ${n}`).join('\n'));
  expect(errors).toEqual([]);
  for (const [name, ms] of results.slice(1)) expect(ms, `экран «${name}»`).toBeLessThan(BUDGET_MS);
});
