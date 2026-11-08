import { useState, type FormEvent } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import type { z } from 'zod';
import { trainingService } from '@/app/services';
import type { Equipment, Exercise, MuscleGroup, TrackingType } from '@/core/db/schemas';
import { Button, Sheet } from '@/ui/components';
import { AUTO_FOCUS, Field, TextInput } from '@/ui/forms';
import { EQUIPMENT_LABELS } from '../profile/labels';
import { MUSCLE_GROUPS, MUSCLE_LABEL, TRACKING_LABEL } from './labels';

/** Список упражнений с поиском и фильтром по группам мышц. Используется в каталоге и при выборе в тренировку. */
export function ExerciseList({
  userId,
  onPick,
  preferred,
}: {
  userId: string;
  onPick: (e: Exercise) => void;
  /** Показать сверху (например, аналоги при замене). */
  preferred?: Exercise[];
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const muscles = MUSCLE_GROUPS.find((g) => g.key === group)?.muscles;
  const list = useDbQuery(() => trainingService.listExercises(userId, { query, muscles }), [userId, query, group]);
  const showPreferred = preferred && preferred.length > 0 && !query && !group;

  const row = (e: Exercise) => (
    <li key={e.id}>
      <button type="button" className="food-option" onClick={() => onPick(e)}>
        <span className="food-name">
          {e.name}
          {e.ownerUserId && <span className="badge">моё</span>}
        </span>
        <span className="food-meta">
          {MUSCLE_LABEL[e.primaryMuscle]} · {EQUIPMENT_LABELS[e.equipment]}
        </span>
      </button>
    </li>
  );

  return (
    <div className="sheet-form">
      <input className="input" type="search" placeholder="Поиск: жим, присед, тяга…" aria-label="Поиск упражнения" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="chips" role="group" aria-label="Группа мышц">
        {MUSCLE_GROUPS.map((g) => (
          <button key={g.key} type="button" className={`chip ${group === g.key ? 'selected' : ''}`} aria-pressed={group === g.key} onClick={() => setGroup(group === g.key ? null : g.key)}>
            {g.label}
          </button>
        ))}
      </div>
      {showPreferred && (
        <>
          <p className="list-caption">Аналоги</p>
          <ul className="food-list compact">{preferred!.map(row)}</ul>
          <p className="list-caption">Все упражнения</p>
        </>
      )}
      <ul className="food-list" aria-label="Упражнения">
        {list?.map(row)}
      </ul>
      {list && list.length === 0 && <p className="muted small">Ничего не найдено.</p>}
    </div>
  );
}

/** Шторка выбора упражнения + создание своего. */
export function ExercisePickerSheet({
  open,
  onClose,
  userId,
  title = 'Добавить упражнение',
  preferred,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  title?: string;
  preferred?: Exercise[];
  onPick: (e: Exercise) => void | Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  if (!open) return null;
  return (
    <Sheet
      open
      onClose={() => {
        setCreating(false);
        onClose();
      }}
      title={creating ? 'Своё упражнение' : title}
    >
      {creating ? (
        <ExerciseForm
          userId={userId}
          onCancel={() => setCreating(false)}
          onSaved={async (e) => {
            setCreating(false);
            await onPick(e);
          }}
        />
      ) : (
        <div className="sheet-scroll">
          <ExerciseList userId={userId} preferred={preferred} onPick={(e) => void onPick(e)} />
          <div className="btn-row">
            <Button variant="secondary" onClick={() => setCreating(true)}>
              Создать своё упражнение
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

const MUSCLE_OPTIONS = Object.entries(MUSCLE_LABEL) as [z.infer<typeof MuscleGroup>, string][];
const EQUIPMENT_OPTIONS = Object.entries(EQUIPMENT_LABELS) as [z.infer<typeof Equipment>, string][];
const TRACKING_OPTIONS = Object.entries(TRACKING_LABEL) as [z.infer<typeof TrackingType>, string][];

export function ExerciseForm({ userId, onSaved, onCancel }: { userId: string; onSaved: (e: Exercise) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [muscle, setMuscle] = useState<z.infer<typeof MuscleGroup>>('chest');
  const [equipment, setEquipment] = useState<z.infer<typeof Equipment>>('machine');
  const [tracking, setTracking] = useState<z.infer<typeof TrackingType>>('weight_reps');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      onSaved(await trainingService.createExercise(userId, { name, primaryMuscle: muscle, equipment, trackingType: tracking }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка');
    }
  }

  return (
    <form className="sheet-form" onSubmit={submit} noValidate>
      <Field label="Название" error={error ?? undefined}>
        {(fp) => <TextInput {...fp} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus={AUTO_FOCUS} />}
      </Field>
      <Field label="Основная мышца">
        {(fp) => (
          <select {...fp} className="input" value={muscle} onChange={(e) => setMuscle(e.target.value as typeof muscle)}>
            {MUSCLE_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="field-row">
        <Field label="Оборудование">
          {(fp) => (
            <select {...fp} className="input" value={equipment} onChange={(e) => setEquipment(e.target.value as typeof equipment)}>
              {EQUIPMENT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Что записывать">
          {(fp) => (
            <select {...fp} className="input" value={tracking} onChange={(e) => setTracking(e.target.value as typeof tracking)}>
              {TRACKING_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="btn-row">
        <Button type="submit">Создать</Button>
        <Button variant="ghost" onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </form>
  );
}
