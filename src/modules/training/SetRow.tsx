import { useEffect, useRef, useState } from 'react';
import { trainingService } from '@/app/services';
import type { WorkoutSet } from '@/core/db/schemas';
import { parseDecimal } from '../profile/validation';
import type { SetPatch } from './service';

const str = (v: number | null | undefined, k = 1) => (v === null || v === undefined ? '' : String(Math.round(v * k * 100) / 100).replace('.', ','));
const num = (s: string, k = 1): number | null => {
  if (!s.trim()) return null;
  const v = parseDecimal(s);
  return Number.isFinite(v) ? v * k : NaN;
};

/** Заголовки колонок для типа учёта. */
export function setColumns(tracking: string): string[] {
  switch (tracking) {
    case 'weight_reps':
      return ['кг', 'повт.'];
    case 'reps':
      return ['повт.'];
    case 'time':
      return ['кг (необяз.)', 'сек'];
    default:
      return ['км', 'мин'];
  }
}

/**
 * Строка подхода. Значения сохраняются при уходе из поля; галочка отмечает выполнение
 * (с проверкой обязательных полей) и запускает таймер отдыха.
 */
export function SetRow({
  set,
  index,
  tracking,
  userId,
  onCompleted,
  previousText,
}: {
  set: WorkoutSet;
  index: number;
  tracking: string;
  userId: string;
  onCompleted: () => void;
  previousText?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Сохранения строки строго по очереди: уход из поля и нажатие галочки не должны гоняться
  // (иначе позднее успешное сохранение стирало ошибку более раннего нажатия — найдено тестом).
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // синхронизация из базы, когда пользователь не редактирует эту строку
  useEffect(() => {
    if (rowRef.current?.contains(document.activeElement)) return;
    if (tracking === 'weight_reps') {
      setA(str(set.weightKg));
      setB(str(set.reps));
    } else if (tracking === 'reps') {
      setA(str(set.reps));
    } else if (tracking === 'time') {
      setA(str(set.weightKg));
      setB(str(set.durationSec));
    } else {
      setA(str(set.distanceM, 1 / 1000));
      setB(str(set.durationSec, 1 / 60));
    }
  }, [set, tracking]);

  function patchFromInputs(): SetPatch | null {
    let p: SetPatch;
    if (tracking === 'weight_reps') p = { weightKg: num(a), reps: num(b) };
    else if (tracking === 'reps') p = { reps: num(a) };
    else if (tracking === 'time') p = { weightKg: num(a), durationSec: num(b) };
    else p = { distanceM: num(a, 1000), durationSec: num(b, 60) };
    if (Object.values(p).some((v) => typeof v === 'number' && Number.isNaN(v))) {
      setError('Введите число');
      return null;
    }
    if (p.reps != null && !Number.isInteger(p.reps)) {
      setError('Повторы — целое число');
      return null;
    }
    if (p.durationSec != null) p.durationSec = Math.round(p.durationSec);
    return p;
  }

  const changed = (p: SetPatch) => (Object.keys(p) as (keyof SetPatch)[]).some((k) => (p[k] ?? null) !== ((set as Record<string, unknown>)[k] ?? null));

  function save(extra: SetPatch = {}): Promise<boolean> {
    const run = queue.current.then(() => doSave(extra));
    queue.current = run.catch(() => undefined);
    return run;
  }

  async function doSave(extra: SetPatch): Promise<boolean> {
    const p = patchFromInputs();
    if (!p) return false;
    const full = { ...p, ...extra };
    if (!changed(full)) return true;
    try {
      await trainingService.updateSet(userId, set.id, full);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
      return false;
    }
  }

  async function toggle() {
    const completing = !set.completed;
    const ok = await save({ completed: completing });
    if (ok && completing) onCompleted();
  }

  const cols = setColumns(tracking);
  const label = `Подход ${index + 1}`;
  return (
    <div className={`set-row ${set.completed ? 'is-done' : ''}`} ref={rowRef} data-testid="set-row">
      <span className="set-num" title={previousText ? `Прошлый раз: ${previousText}` : undefined}>
        {set.setType === 'warmup' ? 'Р' : index + 1}
      </span>
      <input
        className="input set-input"
        inputMode="decimal"
        aria-label={`${label}: ${cols[0]}`}
        value={a}
        onChange={(e) => setA(e.target.value)}
        onBlur={() => void save()}
        placeholder={previousText ? undefined : '—'}
      />
      {cols[1] ? (
        <input className="input set-input" inputMode="decimal" aria-label={`${label}: ${cols[1]}`} value={b} onChange={(e) => setB(e.target.value)} onBlur={() => void save()} />
      ) : (
        <span />
      )}
      <button type="button" className={`set-check ${set.completed ? 'checked' : ''}`} aria-pressed={set.completed} aria-label={`${label}: выполнен`} onClick={() => void toggle()}>
        ✓
      </button>
      <button type="button" className="icon-btn small" aria-label={`${label}: удалить`} onClick={() => void trainingService.removeSet(userId, set.id)}>
        ×
      </button>
      {error && (
        <p className="field-error set-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
