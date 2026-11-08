import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import { formatNumber } from '@/core/calc/units';
import { Button, Card, PageHeader, Segmented, Sheet } from '@/ui/components';
import { ExerciseForm, ExerciseList } from '@/modules/training/ExercisePicker';
import { RECORD_LABEL, formatDuration } from '@/modules/training/labels';
import { ProgramTodayCard, ProgramsTab } from '@/modules/training/programs/ui';
import { programService } from '@/app/services';

type Tab = 'workouts' | 'programs' | 'exercises' | 'records';
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long' });

export function TrainingPage() {
  const location = useLocation();
  const [tab, setTab] = useState<Tab>((location.state as { tab?: Tab } | null)?.tab ?? 'workouts');
  return (
    <>
      <PageHeader title="Тренировки" />
      <div className="tabs-row">
        <Segmented<Tab>
          label="Раздел тренировок"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'workouts', label: 'Журнал' },
            { value: 'programs', label: 'Программы' },
            { value: 'exercises', label: 'Упражнения' },
            { value: 'records', label: 'Рекорды' },
          ]}
        />
      </div>
      {tab === 'workouts' && <Workouts onPrograms={() => setTab('programs')} />}
      {tab === 'programs' && <ProgramsTab />}
      {tab === 'exercises' && <Catalog />}
      {tab === 'records' && <Records />}
    </>
  );
}

/** Кнопка «Начать / Продолжить тренировку» — используется и на главном экране. */
export function StartWorkoutButton({ label = 'Начать тренировку' }: { label?: string }) {
  const userId = useUserId();
  const navigate = useNavigate();
  const active = useDbQuery(() => trainingService.active(userId), [userId]);
  return (
    <Button
      icon={active ? undefined : 'plus'}
      onClick={async () => {
        const s = await trainingService.start(userId);
        navigate(`/training/workout/${s.id}`);
      }}
    >
      {active ? 'Продолжить тренировку' : label}
    </Button>
  );
}

function Workouts({ onPrograms }: { onPrograms: () => void }) {
  const userId = useUserId();
  const active = useDbQuery(() => trainingService.active(userId), [userId]);
  const program = useDbQuery(() => programService.active(userId), [userId]);
  const [historyLimit, setHistoryLimit] = useState(10);
  const history = useDbQuery(() => trainingService.history(userId, historyLimit), [userId, historyLimit]);
  return (
    <div className="grid">
      <ProgramTodayCard />
      {program === null && !active && (
        <Card className="span-2" testId="pick-program">
          <div className="row-between">
            <span>
              <strong>Тренируйтесь по программе</strong>
              <span className="muted"> — веса и подходы будут подсказаны на каждую тренировку.</span>
            </span>
            <Button variant="secondary" onClick={onPrograms}>
              Подобрать программу
            </Button>
          </div>
        </Card>
      )}
      <Card className="span-2" testId="start-card">
        {active ? (
          <div className="row-between">
            <span>
              <strong>Тренировка идёт</strong> <span className="muted">— начата в {new Date(active.startedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span>
            </span>
            <StartWorkoutButton />
          </div>
        ) : (
          <div className="row-between">
            <span className="muted">Свободная тренировка: добавляйте упражнения по ходу, без программы.</span>
            <StartWorkoutButton label="Свободная тренировка" />
          </div>
        )}
      </Card>

      <Card className="span-2" title="История" testId="history">
        {!history ? null : history.length ? (
          <ul className="entries">
            {history.map((h) => (
              <li key={h.session.id}>
                <Link to={`/training/workout/${h.session.id}`} className="entry history-entry">
                  <span className="entry-name">
                    <strong>{fmtDate(h.session.localDate)}</strong>
                    <span className="muted small history-ex">{h.exercises.join(', ')}</span>
                  </span>
                  <span className="entry-grams muted">{formatDuration(h.durationSec)}</span>
                  <span className="entry-kcal">
                    {h.workingSets} подх. · {formatNumber(h.volumeKg)} кг
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Завершённые тренировки появятся здесь.</p>
        )}
        {history && history.length >= historyLimit && (
          <Button variant="ghost" onClick={() => setHistoryLimit((n) => n + 20)}>
            Показать ещё
          </Button>
        )}
      </Card>
    </div>
  );
}

function Catalog() {
  const userId = useUserId();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  return (
    <div className="grid">
      <Card className="span-2" title="Каталог упражнений" action={<Button variant="secondary" onClick={() => setCreating(true)}>Своё упражнение</Button>} testId="catalog">
        <ExerciseList userId={userId} onPick={(e) => navigate(`/training/exercise/${e.id}`)} />
      </Card>
      {creating && (
        <Sheet open onClose={() => setCreating(false)} title="Своё упражнение">
          <ExerciseForm userId={userId} onCancel={() => setCreating(false)} onSaved={(e) => navigate(`/training/exercise/${e.id}`)} />
        </Sheet>
      )}
    </div>
  );
}

function Records() {
  const userId = useUserId();
  const rows = useDbQuery(() => trainingService.records(userId), [userId]);
  return (
    <Card title="Личные рекорды" testId="records">
      {rows && rows.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Упражнение</th>
              <th className="num">Макс. вес</th>
              <th className="num">Расч. 1ПМ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.exercise.id}>
                <td>
                  <Link to={`/training/exercise/${r.exercise.id}`} className="link">
                    {r.exercise.name}
                  </Link>
                </td>
                <td className="num">
                  {r.records.max_weight ? `${formatNumber(r.records.max_weight.value, 1)} кг` : r.records.max_reps ? `${r.records.max_reps.value} повт.` : '—'}
                </td>
                <td className="num">{r.records.e1rm ? `${formatNumber(r.records.e1rm.value, 1)} кг` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Рекорды появятся после первых тренировок. {RECORD_LABEL.e1rm} — оценка максимума на 1 повтор по формулам Эпли и Бжицки.</p>
      )}
    </Card>
  );
}
