import { useMemo, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import { profileService } from '@/app/services';
import { useCurrentUserId } from '@/app/hooks';
import { ImportControl } from '@/app/DataCard';
import { LOGO_URL } from '@/app/env';
import type { ActivityLevel, Equipment, ExperienceLevel, GoalType, Sex, TrainingLocation } from '@/core/db/schemas';
import { defaultTimeZone } from '@/core/time/dates';
import { formatNumber } from '@/core/calc/units';
import { Button } from '@/ui/components';
import { ChoiceCards, Chips, DecimalInput, Field, Stepper, TextInput } from '@/ui/forms';
import {
  ACTIVITY_OPTIONS,
  DEFAULT_EQUIPMENT,
  EQUIPMENT_LABELS,
  EXPERIENCE_OPTIONS,
  GOAL_OPTIONS,
  LOCATION_OPTIONS,
  PACE_OPTIONS,
  SEX_OPTIONS,
  pluralDays,
} from '@/modules/profile/labels';
import { computeTargets, weeklyAverageKcal } from '@/modules/profile/targets';
import { TargetsExplanation } from '@/modules/profile/TargetsExplanation';
import { ProfileValidationError } from '@/modules/profile/service';
import { parseDecimal, validateOnboarding, type FieldErrors, type OnboardingInput } from '@/modules/profile/validation';

type Draft = {
  displayName: string;
  sex: z.infer<typeof Sex> | null;
  birthDate: string;
  height: string;
  weight: string;
  goalType: z.infer<typeof GoalType> | null;
  pace: string | null;
  targetWeight: string;
  experienceLevel: z.infer<typeof ExperienceLevel> | null;
  trainingDaysPerWeek: number;
  trainingLocation: z.infer<typeof TrainingLocation>;
  equipment: z.infer<typeof Equipment>[];
  limitations: string;
  activityLevel: z.infer<typeof ActivityLevel>;
};

const INITIAL: Draft = {
  displayName: '',
  sex: null,
  birthDate: '',
  height: '',
  weight: '',
  goalType: null,
  pace: null,
  targetWeight: '',
  experienceLevel: null,
  trainingDaysPerWeek: 3,
  trainingLocation: 'gym',
  equipment: DEFAULT_EQUIPMENT.gym,
  limitations: '',
  activityLevel: 'light',
};

const STEPS = [
  { key: 'about', title: 'О себе', fields: ['displayName', 'sex', 'birthDate', 'heightCm', 'weightKg'] },
  { key: 'goal', title: 'Ваша цель', fields: ['goalType', 'weeklyRatePct', 'targetWeightKg'] },
  { key: 'training', title: 'Тренировки', fields: ['experienceLevel', 'trainingDaysPerWeek', 'limitations'] },
  { key: 'activity', title: 'Активность в течение дня', fields: ['activityLevel'] },
  { key: 'result', title: 'Ваша норма', fields: [] },
] as const;

function toInput(d: Draft): OnboardingInput {
  return {
    displayName: d.displayName,
    sex: d.sex as OnboardingInput['sex'],
    birthDate: d.birthDate,
    heightCm: parseDecimal(d.height),
    weightKg: parseDecimal(d.weight),
    goalType: d.goalType as OnboardingInput['goalType'],
    weeklyRatePct: d.pace !== null ? Number(d.pace) : null,
    targetWeightKg: d.targetWeight.trim() ? parseDecimal(d.targetWeight) : null,
    experienceLevel: d.experienceLevel as OnboardingInput['experienceLevel'],
    trainingDaysPerWeek: d.trainingDaysPerWeek,
    trainingLocation: d.trainingLocation,
    equipment: d.equipment,
    limitations: d.limitations || null,
    activityLevel: d.activityLevel,
    timezone: defaultTimeZone(),
  };
}

function errorsFor(d: Draft, today: string): FieldErrors {
  const e = validateOnboarding(toInput(d), today);
  if (!d.goalType) e.goalType = 'Выберите цель';
  if (!d.experienceLevel) e.experienceLevel = 'Выберите опыт';
  if (d.targetWeight.trim() && Number.isNaN(parseDecimal(d.targetWeight))) e.targetWeightKg = 'Введите число';
  return e;
}

export function OnboardingPage() {
  const userId = useCurrentUserId();
  const navigate = useNavigate();
  const today = profileService.today();
  const [step, setStep] = useState(-1); // −1 — приветствие
  const [draft, setDraft] = useState<Draft>(INITIAL);
  const [shown, setShown] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const preview = useMemo(() => {
    if (step !== STEPS.length - 1) return null;
    const i = toInput(draft);
    return computeTargets({
      sex: i.sex,
      birthDate: i.birthDate,
      heightCm: i.heightCm,
      activityLevel: i.activityLevel,
      goalType: i.goalType,
      weeklyRatePct: i.weeklyRatePct,
      weightKg: i.weightKg,
      weightSource: 'latest',
      today,
    });
  }, [step, draft, today]);

  if (userId) return <Navigate to="/" replace />;

  function next(e?: FormEvent) {
    e?.preventDefault();
    const current = STEPS[step];
    if (current) {
      const all = errorsFor(draft, today);
      const stepErrors = Object.fromEntries(
        Object.entries(all).filter(([k]) => (current.fields as readonly string[]).includes(k)),
      ) as FieldErrors;
      setShown(stepErrors);
      if (Object.keys(stepErrors).length) return;
    }
    setStep((s) => s + 1);
    window.scrollTo(0, 0);
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await profileService.completeOnboarding(toInput(draft));
      navigate('/', { replace: true });
    } catch (err) {
      setSaveError(
        err instanceof ProfileValidationError
          ? `Проверьте данные: ${Object.values(err.fields).join('; ')}`
          : 'Не удалось сохранить. Попробуйте ещё раз.',
      );
      setSaving(false);
    }
  }

  if (step === -1) {
    return (
      <div className="onb onb-welcome">
        <img src={LOGO_URL} alt="" width={72} height={72} />
        <h1>FitCore</h1>
        <p className="muted">
          Питание, тренировки и прогресс в одном месте. Ответьте на несколько вопросов — рассчитаем вашу норму и подберём
          план.
        </p>
        <Button onClick={() => setStep(0)}>Начать</Button>
        <div className="onb-restore">
          <p className="muted small">Уже пользовались приложением?</p>
          <ImportControl label="Восстановить из резервной копии" />
        </div>
      </div>
    );
  }

  const current = STEPS[step]!;
  const isResult = current.key === 'result';
  const paceOptions = draft.goalType ? PACE_OPTIONS[draft.goalType] : undefined;
  const weightNum = parseDecimal(draft.weight);

  return (
    <div className="onb">
      <div className="onb-progress" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <span key={s.key} className={i <= step ? 'done' : ''} />
        ))}
      </div>
      <p className="page-sub">
        Шаг {step + 1} из {STEPS.length}
      </p>
      <h1 className="page-title">{current.title}</h1>

      <form className="onb-form" onSubmit={next} noValidate>
        {current.key === 'about' && (
          <>
            <Field label="Имя или никнейм" error={shown.displayName}>
              {(p) => (
                <TextInput {...p} value={draft.displayName} onChange={(e) => set('displayName', e.target.value)} autoComplete="nickname" maxLength={60} />
              )}
            </Field>
            <ChoiceCards name="sex" label="Пол" columns={2} value={draft.sex} options={SEX_OPTIONS} onChange={(v) => set('sex', v)} error={shown.sex} />
            <Field label="Дата рождения" error={shown.birthDate}>
              {(p) => <TextInput {...p} type="date" max={today} value={draft.birthDate} onChange={(e) => set('birthDate', e.target.value)} />}
            </Field>
            <div className="field-row">
              <Field label="Рост" error={shown.heightCm}>
                {(p) => <DecimalInput {...p} suffix="см" value={draft.height} onChange={(e) => set('height', e.target.value)} placeholder="175" />}
              </Field>
              <Field label="Вес" error={shown.weightKg}>
                {(p) => <DecimalInput {...p} suffix="кг" value={draft.weight} onChange={(e) => set('weight', e.target.value)} placeholder="70,5" />}
              </Field>
            </div>
            <p className="field-hint">Пол, возраст, рост и вес нужны для формулы расхода калорий.</p>
          </>
        )}

        {current.key === 'goal' && (
          <>
            <ChoiceCards
              name="goal"
              label="Чего хотите достичь?"
              value={draft.goalType}
              options={GOAL_OPTIONS}
              columns={2}
              onChange={(v) => setDraft((d) => ({ ...d, goalType: v, pace: PACE_OPTIONS[v]?.[1]?.value ?? null }))}
              error={shown.goalType}
            />
            {paceOptions && (
              <ChoiceCards
                name="pace"
                label="Темп"
                value={draft.pace}
                options={paceOptions}
                columns={3}
                onChange={(v) => set('pace', v)}
                error={shown.weeklyRatePct}
              />
            )}
            {(draft.goalType === 'lose_fat' || draft.goalType === 'gain_muscle') && (
              <Field label="Целевой вес (необязательно)" error={shown.targetWeightKg} hint={Number.isFinite(weightNum) ? `Сейчас: ${formatNumber(weightNum, 1)} кг` : undefined}>
                {(p) => <DecimalInput {...p} suffix="кг" value={draft.targetWeight} onChange={(e) => set('targetWeight', e.target.value)} />}
              </Field>
            )}
          </>
        )}

        {current.key === 'training' && (
          <>
            <ChoiceCards
              name="experience"
              label="Опыт силовых тренировок"
              value={draft.experienceLevel}
              options={EXPERIENCE_OPTIONS}
              onChange={(v) => set('experienceLevel', v)}
              error={shown.experienceLevel}
            />
            <Stepper
              label="Сколько дней в неделю готовы тренироваться"
              value={draft.trainingDaysPerWeek}
              min={0}
              max={7}
              onChange={(v) => set('trainingDaysPerWeek', v)}
              format={(v) => (v === 0 ? 'пока не тренируюсь' : pluralDays(v))}
            />
            <ChoiceCards
              name="location"
              label="Где тренируетесь"
              value={draft.trainingLocation}
              options={LOCATION_OPTIONS}
              columns={3}
              onChange={(v) => setDraft((d) => ({ ...d, trainingLocation: v, equipment: DEFAULT_EQUIPMENT[v] }))}
            />
            <Chips
              label="Доступное оборудование"
              values={draft.equipment}
              options={Object.entries(EQUIPMENT_LABELS).map(([value, label]) => ({ value: value as Draft['equipment'][number], label }))}
              onChange={(v) => set('equipment', v)}
            />
            <Field label="Травмы и ограничения (необязательно)" error={shown.limitations} hint="Учтём при подборе упражнений">
              {(p) => (
                <textarea {...p} className="input" rows={2} maxLength={1000} value={draft.limitations} onChange={(e) => set('limitations', e.target.value)} placeholder="Например: болит колено при глубоком приседе" />
              )}
            </Field>
          </>
        )}

        {current.key === 'activity' && (
          <ChoiceCards
            name="activity"
            label="Как проходит обычный день — без учёта тренировок?"
            value={draft.activityLevel}
            options={ACTIVITY_OPTIONS}
            onChange={(v) => set('activityLevel', v)}
          />
        )}

        {isResult && preview && (
          <div className="onb-result" data-testid="onboarding-result">
            <div className="result-kcal">
              <span className="result-num">{formatNumber(preview.kcal)}</span>
              <span className="muted">ккал в день</span>
            </div>
            <div className="result-macros">
              <div><strong>{preview.proteinG}</strong><span>белки, г</span></div>
              <div><strong>{preview.fatG}</strong><span>жиры, г</span></div>
              <div><strong>{preview.carbsG}</strong><span>углеводы, г</span></div>
            </div>
            <p className="muted small">
              В тренировочный день: +{preview.trainingDayKcalDelta} ккал. Средняя за неделю —{' '}
              {formatNumber(weeklyAverageKcal(preview.kcal, preview.trainingDayKcalDelta, draft.trainingDaysPerWeek))} ккал.
            </p>
            <details className="details" open>
              <summary>Как это посчитано</summary>
              <TargetsExplanation
                explanation={preview.explanation}
                kcal={preview.kcal}
                proteinG={preview.proteinG}
                fatG={preview.fatG}
                carbsG={preview.carbsG}
                trainingDaysPerWeek={draft.trainingDaysPerWeek}
              />
            </details>
            <p className="muted small">После сохранения в разделе «Тренировки» будут подобраны программы под ваш уровень, цель и график.</p>
          </div>
        )}

        {saveError && (
          <p className="msg msg-error" role="alert">
            {saveError}
          </p>
        )}

        <div className="onb-actions">
          <Button variant="ghost" onClick={() => { setShown({}); setStep((s) => s - 1); }} disabled={saving}>
            Назад
          </Button>
          {isResult ? (
            <Button onClick={save} disabled={saving}>
              {saving ? 'Сохраняем…' : 'Сохранить и начать'}
            </Button>
          ) : (
            <Button type="submit">Далее</Button>
          )}
        </div>
      </form>
    </div>
  );
}
