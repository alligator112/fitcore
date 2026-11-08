import { AUTO_FOCUS } from '@/ui/forms';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { programService, trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import { formatNumber } from '@/core/calc/units';
import type { Exercise } from '@/core/db/schemas';
import { Button, Card, PageHeader, Sheet } from '@/ui/components';
import { ExercisePickerSheet } from '@/modules/training/ExercisePicker';
import { SetRow, setColumns } from '@/modules/training/SetRow';
import { useRestTimer } from '@/modules/training/RestTimer';
import { PlateCalculator } from '@/modules/training/PlateCalculator';
import { RECORD_LABEL, formatDuration } from '@/modules/training/labels';
import { formatSets } from '@/modules/training/format';
import type { ExerciseBlock, WorkoutSummary } from '@/modules/training/service';

const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function WorkoutPage() {
  const { id = '' } = useParams();
  const userId = useUserId();
  const navigate = useNavigate();
  const location = useLocation();
  const summary = (location.state as { summary?: WorkoutSummary } | null)?.summary;
  const view = useDbQuery(() => trainingService.getWorkout(userId, id).catch(() => null), [userId, id]);
  const [picker, setPicker] = useState<{ mode: 'add' } | { mode: 'replace'; weId: string; alternatives: Exercise[] } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const timer = useRestTimer();
  const inProgress = view?.session.status === 'in_progress';
  const now = useNow(Boolean(inProgress));

  if (view === null) {
    return (
      <>
        <PageHeader title="Тренировка" />
        <Card>
          <p className="muted">Тренировка не найдена или удалена.</p>
          <Link to="/training" className="link">
            К тренировкам
          </Link>
        </Card>
      </>
    );
  }
  if (!view) return <PageHeader title="Тренировка" />;

  const { session } = view;
  const elapsed = inProgress ? (now - Date.parse(session.startedAt)) / 1000 : session.endedAt ? (Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 1000 : 0;

  return (
    <>
      <PageHeader
        title={inProgress ? 'Тренировка' : `Тренировка ${fmtDate(session.localDate)}`}
        subtitle={inProgress ? 'Идёт сейчас' : 'Завершена'}
        right={
          <span className="workout-clock" data-testid="workout-clock">
            {formatDuration(elapsed)}
          </span>
        }
      />

      {summary && (
        <SummaryCard summary={summary}>
          {view && !view.session.userProgramId && <SaveAsTemplate userId={userId} sessionId={id} date={view.session.localDate} />}
        </SummaryCard>
      )}

      <div className="workout-stats muted small" data-testid="workout-stats">
        Подходов: {view.workingSets} · Объём: {formatNumber(view.volumeKg)} кг
      </div>

      <div className="workout-blocks">
        {view.blocks.map((b) => (
          <BlockCard
            key={b.we.id}
            block={b}
            userId={userId}
            onCompleted={() => inProgress && timer.start(b.restSec ?? undefined)}
            onReplace={async () => setPicker({ mode: 'replace', weId: b.we.id, alternatives: await trainingService.alternatives(userId, b.exercise.id) })}
          />
        ))}
        {view.blocks.length === 0 && (
          <Card>
            <p className="muted">Добавьте первое упражнение — подходы заполнятся прошлым результатом, если вы его уже делали.</p>
          </Card>
        )}
      </div>

      <div className="btn-row workout-actions">
        <Button variant="secondary" icon="plus" onClick={() => setPicker({ mode: 'add' })}>
          Добавить упражнение
        </Button>
        {inProgress ? (
          <>
            <Button onClick={() => setFinishing(true)}>Завершить тренировку</Button>
            <Button variant="ghost" className="text-danger" onClick={() => setConfirm('discard')}>
              Отменить
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => navigate('/training')}>
              К тренировкам
            </Button>
            <Button variant="ghost" className="text-danger" onClick={() => setConfirm('delete')}>
              Удалить тренировку
            </Button>
          </>
        )}
      </div>

      <ExercisePickerSheet
        open={picker !== null}
        onClose={() => setPicker(null)}
        userId={userId}
        title={picker?.mode === 'replace' ? 'Заменить упражнение' : 'Добавить упражнение'}
        preferred={picker?.mode === 'replace' ? picker.alternatives : undefined}
        onPick={async (e) => {
          if (picker?.mode === 'replace') await trainingService.replaceExercise(userId, picker.weId, e.id);
          else await trainingService.addExercise(userId, id, e.id);
          setPicker(null);
        }}
      />

      {finishing && (
        <FinishSheet
          onClose={() => setFinishing(false)}
          onFinish={async (rpe, note) => {
            const s = await trainingService.finish(userId, id, { sessionRpe: rpe, note });
            timer.stop();
            setFinishing(false);
            navigate(`/training/workout/${id}`, { replace: true, state: { summary: s } });
          }}
        />
      )}

      {confirm && (
        <Sheet open onClose={() => setConfirm(null)} title={confirm === 'discard' ? 'Отменить тренировку?' : 'Удалить тренировку?'}>
          <div className="sheet-form">
            <p className="muted">{confirm === 'discard' ? 'Все записанные подходы этой тренировки будут удалены.' : 'Тренировка исчезнет из истории, рекорды пересчитаются.'}</p>
            <div className="btn-row">
              <Button
                variant="danger"
                onClick={async () => {
                  if (confirm === 'discard') await trainingService.discard(userId, id);
                  else await trainingService.deleteWorkout(userId, id);
                  timer.stop();
                  navigate('/training', { replace: true });
                }}
              >
                {confirm === 'discard' ? 'Да, отменить' : 'Да, удалить'}
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                Назад
              </Button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

function BlockCard({ block, userId, onCompleted, onReplace }: { block: ExerciseBlock; userId: string; onCompleted: () => void; onReplace: () => void }) {
  const [menu, setMenu] = useState(false);
  const [plates, setPlates] = useState(false);
  const tracking = block.exercise.trackingType;
  const usesBar = tracking === 'weight_reps' && ['barbell', 'smith', 'trap_bar', 'ez_bar'].includes(block.exercise.equipment);
  const barWeight = block.sets.find((s) => s.weightKg)?.weightKg ?? block.previous?.sets[0]?.weightKg ?? null;
  const cols = setColumns(tracking);
  const prev = block.previous ? formatSets(block.previous.sets, tracking) : null;
  return (
    <Card
      className="block-card"
      testId="exercise-block"
      title={
        <Link to={`/training/exercise/${block.exercise.id}`} className="block-title">
          {block.exercise.name}
        </Link>
      }
      action={
        <button type="button" className="icon-btn" aria-label={`Действия: ${block.exercise.name}`} onClick={() => setMenu((v) => !v)} aria-expanded={menu}>
          ⋯
        </button>
      }
    >
      {menu && (
        <div className="btn-row block-menu">
          <Button variant="secondary" onClick={() => { setMenu(false); onReplace(); }}>
            Заменить
          </Button>
          <Button variant="ghost" className="text-danger" onClick={() => trainingService.removeExercise(userId, block.we.id)}>
            Убрать из тренировки
          </Button>
        </div>
      )}
      {block.we.note && (
        <p className="plan-note small" data-testid="plan-note">
          {block.we.note}
        </p>
      )}
      <p className="prev-line muted small" data-testid="previous">
        {prev ? `Прошлый раз (${fmtDate(block.previous!.date)}): ${prev}` : 'Первый раз — запишите, с чего начинаете'}
      </p>
      <div className="set-head" aria-hidden="true">
        <span>№</span>
        <span>{cols[0]}</span>
        <span>{cols[1] ?? ''}</span>
        <span>✓</span>
        <span />
      </div>
      {block.sets.map((s, i) => (
        <SetRow key={s.id} set={s} index={i} tracking={tracking} userId={userId} onCompleted={onCompleted} previousText={block.previous?.sets[i] ? formatSets([block.previous.sets[i]!], tracking) : undefined} />
      ))}
      <Button variant="ghost" icon="plus" onClick={() => trainingService.addSet(userId, block.we.id)} aria-label={`Добавить подход: ${block.exercise.name}`}>
        Подход
      </Button>
      {usesBar && (
        <Button variant="ghost" onClick={() => setPlates(true)} aria-label={`Блины и разминка: ${block.exercise.name}`}>
          Блины и разминка
        </Button>
      )}
      {plates && <PlateCalculator name={block.exercise.name} initialKg={barWeight} onClose={() => setPlates(false)} />}
    </Card>
  );
}

function FinishSheet({ onClose, onFinish }: { onClose: () => void; onFinish: (rpe: number | null, note: string) => Promise<void> }) {
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open onClose={onClose} title="Завершить тренировку">
      <div className="sheet-form">
        <div className="field">
          <span className="field-label">Насколько тяжело было в целом? (необязательно)</span>
          <div className="chips rpe-chips" role="group" aria-label="Тяжесть тренировки">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
              <button key={v} type="button" className={`chip ${rpe === v ? 'selected' : ''}`} aria-pressed={rpe === v} onClick={() => setRpe(rpe === v ? null : v)}>
                {v}
              </button>
            ))}
          </div>
          <p className="field-hint">1 — совсем легко, 10 — предел возможностей.</p>
        </div>
        <label className="field">
          <span className="field-label">Заметка (необязательно)</span>
          <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Самочувствие, что получилось, что нет" />
        </label>
        <p className="field-hint">Невыполненные подходы будут убраны.</p>
        {error && (
          <p className="msg msg-error" role="alert">
            {error}
          </p>
        )}
        <div className="btn-row">
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onFinish(rpe, note);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Ошибка');
                setBusy(false);
              }
            }}
          >
            Завершить
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Продолжить тренировку
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** Свободную тренировку можно повторять: сохраняем её как свою программу из одного дня. */
function SaveAsTemplate({ userId, sessionId, date }: { userId: string; sessionId: string; date: string }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(`Тренировка ${date}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      setSavedId((await programService.saveFromWorkout(userId, sessionId, name)).id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    }
    setBusy(false);
  }

  if (savedId) {
    return (
      <p className="msg msg-ok" role="status">
        Шаблон сохранён. <Link to={`/training/program/${savedId}`}>Открыть программу</Link>
      </p>
    );
  }
  if (!editing) {
    return (
      <Button variant="secondary" onClick={() => setEditing(true)}>
        Сохранить как шаблон
      </Button>
    );
  }
  return (
    <div className="sheet-form">
      <input className="input" aria-label="Название шаблона" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoFocus={AUTO_FOCUS} />
      {error && (
        <p className="msg msg-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row">
        <Button disabled={busy || !name.trim()} onClick={() => void save()}>
          Сохранить
        </Button>
        <Button variant="ghost" onClick={() => setEditing(false)}>
          Отмена
        </Button>
      </div>
    </div>
  );
}

function SummaryCard({ summary, children }: { summary: WorkoutSummary; children?: ReactNode }) {
  return (
    <Card title="Тренировка завершена 💪" className="summary-card" testId="workout-summary">
      <dl className="stats">
        <div>
          <dt>Время</dt>
          <dd>{formatDuration(summary.durationSec)}</dd>
        </div>
        <div>
          <dt>Подходов</dt>
          <dd>{summary.workingSets}</dd>
        </div>
        <div>
          <dt>Объём</dt>
          <dd>{formatNumber(summary.volumeKg)} кг</dd>
        </div>
        <div>
          <dt>Упражнений</dt>
          <dd>{summary.exercises}</dd>
        </div>
      </dl>
      {summary.newRecords.length > 0 ? (
        <div className="records-list" data-testid="new-records">
          <p className="field-label">Новые рекорды 🏆</p>
          <ul className="log">
            {summary.newRecords.map((r) => (
              <li key={`${r.exerciseId}-${r.recordType}`}>
                <strong>{r.exerciseName}</strong> — {RECORD_LABEL[r.recordType]?.toLowerCase()}: {formatNumber(r.value, 1)}
                {r.recordType === 'max_reps' ? '' : ' кг'}
                {r.previous !== null && <span className="muted"> (было {formatNumber(r.previous, 1)})</span>}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="muted small">Рекордов сегодня нет — это нормально: прогресс идёт волнами. Регулярность важнее.</p>
      )}
      {summary.comparisons.some((c) => c.prevBestE1rm !== null && c.bestE1rm !== null) && (
        <ul className="log small">
          {summary.comparisons
            .filter((c) => c.prevBestE1rm !== null && c.bestE1rm !== null)
            .map((c) => {
              const d = c.bestE1rm! - c.prevBestE1rm!;
              return (
                <li key={c.exerciseName}>
                  {c.exerciseName}: расчётный максимум {formatNumber(c.bestE1rm!, 1)} кг{' '}
                  <span className={d > 0 ? 'text-good' : 'muted'}>
                    ({d > 0 ? '+' : ''}
                    {formatNumber(d, 1)} к прошлому разу)
                  </span>
                </li>
              );
            })}
        </ul>
      )}
      <p className="muted small" data-testid="training-day-note">
        {summary.trainingDay ? 'Сегодня тренировочный день — норма калорий на сегодня повышена.' : 'Норма калорий не менялась: её повышают от 3 рабочих подходов за день.'}
      </p>
      {children}
    </Card>
  );
}
