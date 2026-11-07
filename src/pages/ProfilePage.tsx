import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { APP_VERSION, bus, db } from '@/app/services';
import { exportAll, importAll, tableStats, type ImportReport } from '@/core/db/backup';
import { SCHEMA_VERSION } from '@/core/db/database';
import { recentActivity } from '@/core/db/meta';
import { toLocalDate } from '@/core/time/dates';
import { Button, Card, PageHeader, Segmented, StageBadge } from '@/ui/components';
import { useTheme, type ThemeChoice } from '@/ui/theme';

const TABLE_LABELS: Record<string, string> = {
  users: 'Пользователи',
  userProfiles: 'Версии профиля',
  goals: 'Цели',
  nutritionTargets: 'Нормы КБЖУ',
  foods: 'Продукты',
  foodPortions: 'Порции',
  recipes: 'Рецепты',
  recipeIngredients: 'Ингредиенты',
  meals: 'Приёмы пищи',
  mealItems: 'Продукты в приёмах',
  exercises: 'Упражнения',
  programs: 'Программы',
  programDays: 'Дни программ',
  programExercises: 'Упражнения программ',
  progressionRules: 'Правила прогрессии',
  userPrograms: 'Мои программы',
  workoutSessions: 'Тренировки',
  workoutExercises: 'Упражнения в тренировках',
  workoutSets: 'Подходы',
  personalRecords: 'Рекорды',
  bodyMetrics: 'Замеры',
  progressPhotos: 'Фото',
  dailyCheckins: 'Самочувствие',
  dailySummaries: 'Дневные сводки',
  insights: 'Рекомендации',
  activityLog: 'Журнал изменений',
  appMeta: 'Настройки',
};

const ACTION_LABELS = { create: 'создано', update: 'изменено', delete: 'удалено', restore: 'восстановлено' } as const;

export function ProfilePage() {
  const [theme, setTheme] = useTheme();
  const stats = useLiveQuery(() => tableStats(db), []);
  const activity = useLiveQuery(() => recentActivity(db, 20), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; data: unknown } | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const total = stats ? Object.values(stats).reduce((a, b) => a + b, 0) : 0;

  async function handleExport() {
    const backup = await exportAll(db);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fitcore-backup-${toLocalDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: 'ok', text: 'Резервная копия сохранена.' });
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    try {
      setPending({ name: file.name, data: JSON.parse(await file.text()) });
      setMessage(null);
    } catch {
      setMessage({ kind: 'error', text: 'Файл не читается: это не JSON.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function runImport(mode: 'replace' | 'merge') {
    if (!pending) return;
    try {
      const report: ImportReport = await importAll(db, pending.data, { mode, bus });
      const count = Object.values(report.imported).reduce((a, b) => a + (b ?? 0), 0);
      const rejected = report.rejected.length ? `, отклонено строк: ${report.rejected.length}` : '';
      setMessage({ kind: 'ok', text: `Загружено записей: ${count}${rejected}.` });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Ошибка импорта' });
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <PageHeader title="Профиль" />
      <div className="grid">
        <Card title="Личные данные и цель" action={<StageBadge stage={2} />} className="span-2">
          <p className="muted">
            Онбординг, физические параметры с историей изменений, цель и расчёт нормы КБЖУ с объяснением — на следующем
            этапе.
          </p>
        </Card>

        <Card title="Оформление">
          <Segmented<ThemeChoice>
            label="Тема"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Как в системе' },
              { value: 'light', label: 'Светлая' },
              { value: 'dark', label: 'Тёмная' },
            ]}
          />
        </Card>

        <Card title="О приложении">
          <dl className="kv">
            <dt>Версия</dt>
            <dd>{APP_VERSION}</dd>
            <dt>Схема базы</dt>
            <dd>v{SCHEMA_VERSION}</dd>
            <dt>Хранение</dt>
            <dd>На этом устройстве, работает офлайн</dd>
          </dl>
        </Card>

        <Card title="Данные" className="span-2" testId="data-card">
          <p className="muted">
            Всего записей: <strong data-testid="total-records">{total}</strong>. Все данные хранятся на устройстве — делайте
            резервные копии.
          </p>
          <div className="btn-row">
            <Button icon="download" onClick={handleExport}>
              Экспорт в JSON
            </Button>
            <Button icon="upload" variant="secondary" onClick={() => fileRef.current?.click()}>
              Импорт из файла
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              data-testid="import-input"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </div>

          {pending && (
            <div className="confirm" role="alert">
              <p>
                Файл <strong>{pending.name}</strong>. Как загрузить?
              </p>
              <div className="btn-row">
                <Button variant="danger" onClick={() => runImport('replace')}>
                  Заменить все данные
                </Button>
                <Button variant="secondary" onClick={() => runImport('merge')}>
                  Объединить
                </Button>
                <Button variant="ghost" onClick={() => setPending(null)}>
                  Отмена
                </Button>
              </div>
            </div>
          )}
          {message && (
            <p className={`msg msg-${message.kind}`} role="status">
              {message.text}
            </p>
          )}

          <details className="details">
            <summary>Таблицы базы данных</summary>
            <table className="table">
              <tbody>
                {stats &&
                  Object.entries(stats).map(([name, count]) => (
                    <tr key={name}>
                      <td>{TABLE_LABELS[name] ?? name}</td>
                      <td className="muted mono">{name}</td>
                      <td className="num">{count}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>

          <details className="details">
            <summary>Журнал изменений (последние 20)</summary>
            {activity && activity.length > 0 ? (
              <ul className="log">
                {activity.map((e) => (
                  <li key={e.id}>
                    <span className="mono muted">{new Date(e.occurredAt).toLocaleString('ru-RU')}</span>{' '}
                    {TABLE_LABELS[e.entity] ?? e.entity} — {ACTION_LABELS[e.action]}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Изменений пока нет.</p>
            )}
          </details>
        </Card>
      </div>
    </>
  );
}
