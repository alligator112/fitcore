import { useState, type FormEvent } from 'react';
import type { z } from 'zod';
import { profileService } from '@/app/services';
import type { ActivityLevel, Equipment, ExperienceLevel, GoalType, Sex, TrainingLocation } from '@/core/db/schemas';
import { formatNumber } from '@/core/calc/units';
import { Button, Sheet } from '@/ui/components';
import { AUTO_FOCUS, ChoiceCards, Chips, DecimalInput, Field, Stepper, TextInput } from '@/ui/forms';
import {
  ACTIVITY_OPTIONS,
  EQUIPMENT_LABELS,
  EXPERIENCE_OPTIONS,
  GOAL_OPTIONS,
  LOCATION_OPTIONS,
  PACE_OPTIONS,
  SEX_OPTIONS,
  pluralDays,
} from './labels';
import { ProfileValidationError, type ProfileState } from './service';
import { validateManualTargets } from './targets';
import { parseDecimal, type FieldErrors } from './validation';

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string | null>(null);
  async function run(fn: () => Promise<void>, onOk: () => void) {
    setBusy(true);
    setGeneral(null);
    setErrors({}); // иначе старый текст ошибки заслоняет новый
    try {
      await fn();
      onOk();
    } catch (e) {
      if (e instanceof ProfileValidationError) setErrors(e.fields);
      else setGeneral(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setBusy(false);
    }
  }
  return { busy, errors, setErrors, general, run };
}

// ───────────────────────── Вес ─────────────────────────

export function WeightSheet({ open, onClose, userId, lastKg, today }: { open: boolean; onClose: () => void; userId: string; lastKg: number | null; today: string }) {
  if (!open) return null;
  return <WeightForm onClose={onClose} userId={userId} lastKg={lastKg} today={today} />;
}

function WeightForm({ onClose, userId, lastKg, today }: { onClose: () => void; userId: string; lastKg: number | null; today: string }) {
  const [value, setValue] = useState(lastKg !== null ? String(lastKg).replace('.', ',') : '');
  const [date, setDate] = useState(today);
  const s = useSubmit();
  function submit(e: FormEvent) {
    e.preventDefault();
    const kg = parseDecimal(value);
    if (Number.isNaN(kg)) {
      s.setErrors({ weightKg: 'Введите число' });
      return;
    }
    void s.run(async () => {
      await profileService.weight.log(userId, kg, date, today);
    }, onClose);
  }
  return (
    <Sheet open onClose={onClose} title="Вес">
      <form onSubmit={submit} className="sheet-form" noValidate>
        <Field label="Вес" error={s.errors.weightKg ?? s.general ?? undefined}>
          {(p) => <DecimalInput {...p} suffix="кг" value={value} onChange={(e) => setValue(e.target.value)} autoFocus={AUTO_FOCUS} />}
        </Field>
        <Field label="Дата">{(p) => <TextInput {...p} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        <p className="field-hint">Лучше взвешиваться утром натощак — так тренд точнее.</p>
        <Button type="submit" disabled={s.busy}>
          Сохранить
        </Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────── Личные данные ─────────────────────────

export function EditProfileSheet({ open, onClose, state }: { open: boolean; onClose: () => void; state: ProfileState }) {
  if (!open) return null;
  return <EditProfileForm onClose={onClose} state={state} />;
}

function EditProfileForm({ onClose, state }: { onClose: () => void; state: ProfileState }) {
  const p0 = state.profile;
  const [name, setName] = useState(state.user.displayName);
  const [sex, setSex] = useState<z.infer<typeof Sex>>(p0.sex);
  const [birthDate, setBirthDate] = useState(p0.birthDate);
  const [height, setHeight] = useState(String(p0.heightCm).replace('.', ','));
  const [activity, setActivity] = useState<z.infer<typeof ActivityLevel>>(p0.activityLevel);
  const [experience, setExperience] = useState<z.infer<typeof ExperienceLevel>>(p0.experienceLevel);
  const [days, setDays] = useState(p0.trainingDaysPerWeek);
  const [location, setLocation] = useState<z.infer<typeof TrainingLocation>>(p0.trainingLocation);
  const [equipment, setEquipment] = useState<z.infer<typeof Equipment>[]>(p0.equipment);
  const [limitations, setLimitations] = useState(p0.limitations ?? '');
  const s = useSubmit();

  function submit(e: FormEvent) {
    e.preventDefault();
    void s.run(
      () =>
        profileService.updateProfile(
          state.user.id,
          {
            sex,
            birthDate,
            heightCm: parseDecimal(height),
            activityLevel: activity,
            experienceLevel: experience,
            trainingDaysPerWeek: days,
            trainingLocation: location,
            equipment,
            limitations: limitations || null,
          },
          name,
        ),
      onClose,
    );
  }

  return (
    <Sheet open onClose={onClose} title="Личные данные">
      <form onSubmit={submit} className="sheet-form sheet-scroll" noValidate>
        <Field label="Имя или никнейм" error={s.errors.displayName}>
          {(p) => <TextInput {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />}
        </Field>
        <ChoiceCards name="sex" label="Пол" columns={2} value={sex} options={SEX_OPTIONS} onChange={setSex} error={s.errors.sex} />
        <div className="field-row">
          <Field label="Дата рождения" error={s.errors.birthDate}>
            {(p) => <TextInput {...p} type="date" max={state.today} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />}
          </Field>
          <Field label="Рост" error={s.errors.heightCm}>
            {(p) => <DecimalInput {...p} suffix="см" value={height} onChange={(e) => setHeight(e.target.value)} />}
          </Field>
        </div>
        <ChoiceCards name="activity" label="Бытовая активность (без тренировок)" value={activity} options={ACTIVITY_OPTIONS} onChange={setActivity} />
        <ChoiceCards name="experience" label="Опыт тренировок" value={experience} options={EXPERIENCE_OPTIONS} onChange={setExperience} />
        <Stepper label="Тренировок в неделю" value={days} min={0} max={7} onChange={setDays} format={(v) => (v === 0 ? 'не тренируюсь' : pluralDays(v))} />
        <ChoiceCards name="location" label="Где тренируюсь" columns={3} value={location} options={LOCATION_OPTIONS} onChange={setLocation} />
        <Chips
          label="Оборудование"
          values={equipment}
          options={Object.entries(EQUIPMENT_LABELS).map(([value, label]) => ({ value: value as z.infer<typeof Equipment>, label }))}
          onChange={setEquipment}
        />
        <Field label="Травмы и ограничения" error={s.errors.limitations}>
          {(p) => <textarea {...p} className="input" rows={2} value={limitations} onChange={(e) => setLimitations(e.target.value)} maxLength={1000} />}
        </Field>
        {s.general && <p className="msg msg-error">{s.general}</p>}
        <p className="field-hint">Изменения сохранятся в истории, норма пересчитается автоматически.</p>
        <Button type="submit" disabled={s.busy}>
          Сохранить
        </Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────── Цель ─────────────────────────

export function GoalSheet({ open, onClose, state }: { open: boolean; onClose: () => void; state: ProfileState }) {
  if (!open) return null;
  return <GoalForm onClose={onClose} state={state} />;
}

function GoalForm({ onClose, state }: { onClose: () => void; state: ProfileState }) {
  const g0 = state.activeGoal;
  const [goalType, setGoalType] = useState<z.infer<typeof GoalType>>(g0?.type ?? 'maintain');
  const [pace, setPace] = useState<string | null>(g0?.weeklyRatePct != null && PACE_OPTIONS[g0.type] ? String(g0.weeklyRatePct) : (PACE_OPTIONS[g0?.type ?? 'maintain']?.[1]?.value ?? null));
  const [target, setTarget] = useState(g0?.targetWeightKg != null ? String(g0.targetWeightKg).replace('.', ',') : '');
  const [closeAs, setCloseAs] = useState<'completed' | 'abandoned'>('abandoned');
  const s = useSubmit();
  const paceOptions = PACE_OPTIONS[goalType];
  const typeChanged = g0 && g0.type !== goalType;

  function submit(e: FormEvent) {
    e.preventDefault();
    const targetKg = target.trim() ? parseDecimal(target) : null;
    if (targetKg !== null && Number.isNaN(targetKg)) {
      s.setErrors({ targetWeightKg: 'Введите число' });
      return;
    }
    void s.run(
      () =>
        profileService.changeGoal(
          state.user.id,
          { goalType, weeklyRatePct: paceOptions && pace !== null ? Number(pace) : null, targetWeightKg: paceOptions ? targetKg : null },
          closeAs,
        ),
      onClose,
    );
  }

  return (
    <Sheet open onClose={onClose} title="Цель">
      <form onSubmit={submit} className="sheet-form sheet-scroll" noValidate>
        <ChoiceCards
          name="goal"
          label="Цель"
          columns={2}
          value={goalType}
          options={GOAL_OPTIONS}
          onChange={(v) => {
            setGoalType(v);
            setPace(PACE_OPTIONS[v]?.[1]?.value ?? null);
          }}
        />
        {paceOptions && <ChoiceCards name="pace" label="Темп" columns={3} value={pace} options={paceOptions} onChange={setPace} error={s.errors.weeklyRatePct} />}
        {paceOptions && (
          <Field
            label="Целевой вес (необязательно)"
            error={s.errors.targetWeightKg}
            hint={state.weight.forCalc ? `Сейчас: ${formatNumber(state.weight.forCalc.kg, 1)} кг` : undefined}
          >
            {(p) => <DecimalInput {...p} suffix="кг" value={target} onChange={(e) => setTarget(e.target.value)} />}
          </Field>
        )}
        {typeChanged && g0.startedAt !== state.today && (
          <ChoiceCards
            name="closeAs"
            label="Предыдущая цель"
            columns={2}
            value={closeAs}
            onChange={setCloseAs}
            options={[
              { value: 'completed', label: 'Достигнута' },
              { value: 'abandoned', label: 'Не достигнута' },
            ]}
          />
        )}
        {s.general && <p className="msg msg-error">{s.general}</p>}
        <p className="field-hint">Норма КБЖУ пересчитается под новую цель. Прошлые цели остаются в истории.</p>
        <Button type="submit" disabled={s.busy}>
          Сохранить цель
        </Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────── Ручная норма ─────────────────────────

export function ManualTargetsSheet({ open, onClose, state }: { open: boolean; onClose: () => void; state: ProfileState }) {
  if (!open || !state.target) return null;
  return <ManualTargetsForm onClose={onClose} state={state} />;
}

function ManualTargetsForm({ onClose, state }: { onClose: () => void; state: ProfileState }) {
  const t = state.target!;
  const [p, setP] = useState(String(t.proteinG));
  const [f, setF] = useState(String(t.fatG));
  const [c, setC] = useState(String(t.carbsG));
  const s = useSubmit();
  const values = { proteinG: parseDecimal(p), fatG: parseDecimal(f), carbsG: parseDecimal(c) };
  const bmr = (t.explanation as { bmr?: number }).bmr ?? 0;
  const check = validateManualTargets(values, { sex: state.profile.sex, bmr, weightKg: state.weight.forCalc?.kg ?? 0 });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (check.errors.length) return;
    void s.run(async () => {
      await profileService.setManualTargets(state.user.id, values);
    }, onClose);
  }

  return (
    <Sheet open onClose={onClose} title="Своя норма">
      <form onSubmit={submit} className="sheet-form" noValidate>
        <div className="field-row three">
          <Field label="Белки">{(fp) => <DecimalInput {...fp} suffix="г" value={p} onChange={(e) => setP(e.target.value)} />}</Field>
          <Field label="Жиры">{(fp) => <DecimalInput {...fp} suffix="г" value={f} onChange={(e) => setF(e.target.value)} />}</Field>
          <Field label="Углеводы">{(fp) => <DecimalInput {...fp} suffix="г" value={c} onChange={(e) => setC(e.target.value)} />}</Field>
        </div>
        <p className="manual-kcal">
          = <strong data-testid="manual-kcal">{Number.isFinite(check.kcal) ? formatNumber(check.kcal) : '—'}</strong> ккал
        </p>
        {check.errors.length > 0 && (
          <ul className="field-error list" role="alert">
            {check.errors.map((er) => (
              <li key={er}>{er}</li>
            ))}
          </ul>
        )}
        {s.general && <p className="msg msg-error">{s.general}</p>}
        <p className="field-hint">Ручная норма не меняется при новых взвешиваниях. Вернуть расчёт можно в любой момент.</p>
        <Button type="submit" disabled={s.busy || check.errors.length > 0}>
          Сохранить
        </Button>
      </form>
    </Sheet>
  );
}
