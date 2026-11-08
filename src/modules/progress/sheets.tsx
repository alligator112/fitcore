import { useState, type FormEvent } from 'react';
import { useDbQuery } from '@/app/useDbQuery';
import { checkinService, progressService } from '@/app/services';
import { formatNumber } from '@/core/calc/units';
import type { DailyCheckin } from '@/core/db/schemas';
import { Button, Sheet } from '@/ui/components';
import { AUTO_FOCUS, DecimalInput, Field, TextInput } from '@/ui/forms';
import { parseDecimal } from '../profile/validation';
import { SCALES } from '../recovery/service';
import { MEASUREMENTS, type MeasurementType } from './measurements';

const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

// ───────────────────────── Самочувствие ─────────────────────────

export function CheckinSheet({ open, onClose, userId, date }: { open: boolean; onClose: () => void; userId: string; date: string }) {
  const existing = useDbQuery(() => (open ? checkinService.get(userId, date) : Promise.resolve(null)), [open, userId, date]);
  if (!open || existing === undefined) return null;
  return <CheckinForm key={existing?.id ?? 'new'} existing={existing} onClose={onClose} userId={userId} date={date} />;
}

function Scale({ k, value, onChange }: { k: keyof typeof SCALES; value: number | null; onChange: (v: number | null) => void }) {
  const s = SCALES[k];
  return (
    <div className="field">
      <span className="field-label" id={`scale-${k}`}>
        {s.label}
      </span>
      <div className="scale-row">
        <span className="muted small">{s.low}</span>
        <div className="chips" role="group" aria-labelledby={`scale-${k}`}>
          {[1, 2, 3, 4, 5].map((v) => (
            <button key={v} type="button" className={`chip scale-chip ${value === v ? 'selected' : ''}`} aria-pressed={value === v} aria-label={`${s.label}: ${v}`} onClick={() => onChange(value === v ? null : v)}>
              {v}
            </button>
          ))}
        </div>
        <span className="muted small">{s.high}</span>
      </div>
    </div>
  );
}

function CheckinForm({ existing, onClose, userId, date }: { existing: DailyCheckin | null; onClose: () => void; userId: string; date: string }) {
  const [sleep, setSleep] = useState(str(existing?.sleepHours));
  const [vals, setVals] = useState({
    sleepQuality: existing?.sleepQuality ?? null,
    energy: existing?.energy ?? null,
    stress: existing?.stress ?? null,
    soreness: existing?.soreness ?? null,
  });
  const [steps, setSteps] = useState(str(existing?.steps));
  const [note, setNote] = useState(existing?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const sleepH = sleep.trim() ? parseDecimal(sleep) : null;
    const stepsN = steps.trim() ? parseDecimal(steps) : null;
    if ((sleepH !== null && Number.isNaN(sleepH)) || (stepsN !== null && Number.isNaN(stepsN))) return setError('Введите числа');
    try {
      await checkinService.save(userId, date, date, { sleepHours: sleepH, ...vals, steps: stepsN === null ? null : Math.round(stepsN), note: note || null });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка');
    }
  }

  return (
    <Sheet open onClose={onClose} title="Самочувствие">
      <form className="sheet-form sheet-scroll" onSubmit={submit} noValidate>
        <Field label="Сон, часов">{(fp) => <DecimalInput {...fp} suffix="ч" value={sleep} onChange={(e) => setSleep(e.target.value)} placeholder="7,5" autoFocus={AUTO_FOCUS} />}</Field>
        {(Object.keys(SCALES) as (keyof typeof SCALES)[]).map((k) => (
          <Scale key={k} k={k} value={vals[k]} onChange={(v) => setVals((s) => ({ ...s, [k]: v }))} />
        ))}
        <div className="field-row">
          <Field label="Шаги (необязательно)">{(fp) => <TextInput {...fp} inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} />}</Field>
          <Field label="Заметка">{(fp) => <TextInput {...fp} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
        </div>
        <p className="field-hint">Отмечайте утром — по сну и боли в мышцах система будет советовать, когда облегчить тренировку.</p>
        {error && (
          <p className="msg msg-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit">Сохранить</Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────── Замеры ─────────────────────────

export function MeasurementsSheet({ open, onClose, userId, today }: { open: boolean; onClose: () => void; userId: string; today: string }) {
  const latest = useDbQuery(() => (open ? progressService.measurements.latest(userId) : Promise.resolve({})), [open, userId]);
  if (!open || !latest) return null;
  return <MeasurementsForm latest={latest} onClose={onClose} userId={userId} today={today} />;
}

function MeasurementsForm({ latest, onClose, userId, today }: { latest: Awaited<ReturnType<typeof progressService.measurements.latest>>; onClose: () => void; userId: string; today: string }) {
  const [values, setValues] = useState<Partial<Record<MeasurementType, string>>>({});
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed: Partial<Record<MeasurementType, number>> = {};
    for (const [k, v] of Object.entries(values) as [MeasurementType, string][]) {
      if (!v.trim()) continue;
      const n = parseDecimal(v);
      if (Number.isNaN(n)) return setError('Введите числа');
      parsed[k] = n;
    }
    try {
      await progressService.measurements.log(userId, date, today, parsed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка');
    }
  }

  return (
    <Sheet open onClose={onClose} title="Замеры">
      <form className="sheet-form sheet-scroll" onSubmit={submit} noValidate>
        <p className="field-hint">Заполните то, что измерили, — остальное можно пропустить. Мерьте раз в 2–4 недели, утром, в одном и том же месте.</p>
        <div className="measure-grid">
          {MEASUREMENTS.map((m) => (
            <Field key={m.type} label={m.label} hint={latest[m.type] ? `Прошлый раз: ${formatNumber(latest[m.type]!.value, 1)} ${m.unit}` : m.hint}>
              {(fp) => <DecimalInput {...fp} suffix={m.unit} value={values[m.type] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [m.type]: e.target.value }))} />}
            </Field>
          ))}
        </div>
        <Field label="Дата">{(fp) => <TextInput {...fp} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        {error && (
          <p className="msg msg-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit">Сохранить</Button>
      </form>
    </Sheet>
  );
}
