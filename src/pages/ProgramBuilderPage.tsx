import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { programService, trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import type { Exercise } from '@/core/db/schemas';
import { Button, Card, PageHeader } from '@/ui/components';
import { Field, Stepper, TextInput } from '@/ui/forms';
import { pluralDays } from '@/modules/profile/labels';
import { ExercisePickerSheet } from '@/modules/training/ExercisePicker';
import { LEVEL_LABEL } from '@/modules/training/labels';
import { RULE_PRESETS, type RuleKey } from '@/modules/training/programs/library';
import { PROGRAM_GOAL_LABEL } from '@/modules/training/programs/ui';
import type { DraftExercise, ProgramDraft } from '@/modules/training/programs/service';
import type { ValidationResult } from '@/modules/training/programs/validate';
import { ValidationList } from './ProgramPage';

const EDITABLE_RULES: RuleKey[] = ['dbl', 'lin_u', 'lin_l', 'rpe'];
const REST_OPTIONS = [45, 60, 75, 90, 120, 150, 180, 240];

const EMPTY: ProgramDraft = {
  name: '',
  description: '',
  level: 'beginner',
  goal: 'general',
  location: 'gym',
  daysPerWeek: 3,
  durationWeeks: null,
  days: [{ name: 'День 1', exercises: [] }],
};

export function ProgramBuilderPage() {
  const { id } = useParams();
  const userId = useUserId();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ProgramDraft | null>(id ? null : EMPTY);
  const [names, setNames] = useState<Record<string, Exercise>>({});
  const [picker, setPicker] = useState<number | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // загрузка программы для правки
  useEffect(() => {
    if (!id) return;
    void programService
      .draftFrom(userId, id)
      .then(async (d) => {
        // названия упражнений — параллельно и вместе с черновиком, чтобы не мелькали пустые строки
        const ids = [...new Set(d.days.flatMap((x) => x.exercises.map((e) => e.exerciseId)))];
        const list = await Promise.all(ids.map((exId) => trainingService.getExercise(userId, exId)));
        setNames(Object.fromEntries(list.map((e) => [e.id, e])));
        setDraft(d);
      })
      .catch(() => setError('Программа не найдена'));
  }, [id, userId]);

  // проверка на лету
  useEffect(() => {
    if (!draft) return;
    const t = setTimeout(() => void programService.validateDraft(draft).then(setValidation), 250);
    return () => clearTimeout(t);
  }, [draft]);

  if (!draft) return <PageHeader title="Программа" subtitle={error ?? 'Загрузка…'} />;

  const set = (patch: Partial<ProgramDraft>) => setDraft((d) => ({ ...d!, ...patch }));
  const setDay = (i: number, patch: Partial<ProgramDraft['days'][number]>) => set({ days: draft.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const setEx = (di: number, ei: number, patch: Partial<DraftExercise>) =>
    setDay(di, { exercises: draft.days[di]!.exercises.map((e, j) => (j === ei ? { ...e, ...patch } : e)) });
  const moveEx = (di: number, ei: number, dir: -1 | 1) => {
    const list = [...draft.days[di]!.exercises];
    const j = ei + dir;
    if (j < 0 || j >= list.length) return;
    [list[ei], list[j]] = [list[j]!, list[ei]!];
    setDay(di, { exercises: list });
  };

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { program } = await programService.save(userId, draft!, id);
      navigate(`/training/program/${program.id}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title={id ? 'Изменить программу' : 'Новая программа'} subtitle={<Link to="/training" className="link">← Тренировки</Link>} />
      <div className="grid">
        <Card className="span-2" title="Основное" testId="builder-main">
          <div className="sheet-form">
            <Field label="Название">{(fp) => <TextInput {...fp} value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} placeholder="Например: Моя программа на массу" />}</Field>
            <Field label="Описание (необязательно)">
              {(fp) => <textarea {...fp} className="input" rows={2} maxLength={4000} value={draft.description} onChange={(e) => set({ description: e.target.value })} />}
            </Field>
            <div className="field-row three">
              <Field label="Уровень">
                {(fp) => (
                  <select {...fp} className="input" value={draft.level} onChange={(e) => set({ level: e.target.value as ProgramDraft['level'] })}>
                    {Object.entries(LEVEL_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Цель">
                {(fp) => (
                  <select {...fp} className="input" value={draft.goal} onChange={(e) => set({ goal: e.target.value as ProgramDraft['goal'] })}>
                    {Object.entries(PROGRAM_GOAL_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Где">
                {(fp) => (
                  <select {...fp} className="input" value={draft.location} onChange={(e) => set({ location: e.target.value as ProgramDraft['location'] })}>
                    <option value="gym">В зале</option>
                    <option value="home">Дома</option>
                    <option value="outdoor">На улице</option>
                  </select>
                )}
              </Field>
            </div>
            <div className="field-row">
              <Stepper label="Тренировок в неделю" value={draft.daysPerWeek} min={1} max={7} onChange={(v) => set({ daysPerWeek: v })} format={pluralDays} />
              <Field label="Длительность, недель" hint="Пусто — без срока">
                {(fp) => (
                  <TextInput
                    {...fp}
                    inputMode="numeric"
                    value={draft.durationWeeks ?? ''}
                    onChange={(e) => set({ durationWeeks: e.target.value.trim() ? Number(e.target.value) || 0 : null })}
                  />
                )}
              </Field>
            </div>
            <p className="field-hint">Дни программы идут по кругу. Например, 2 дня при 3 тренировках в неделю: А, Б, А — Б, А, Б.</p>
          </div>
        </Card>

        {draft.days.map((day, di) => (
          <Card
            key={di}
            className="span-2"
            testId="builder-day"
            title={
              <input
                className="input day-name"
                aria-label={`Название дня ${di + 1}`}
                value={day.name}
                onChange={(e) => setDay(di, { name: e.target.value })}
                maxLength={80}
              />
            }
            action={
              draft.days.length > 1 && (
                <button type="button" className="icon-btn" aria-label={`Удалить день ${di + 1}`} onClick={() => set({ days: draft.days.filter((_, j) => j !== di) })}>
                  ×
                </button>
              )
            }
          >
            {day.exercises.length > 0 && (
              <div className="builder-head" aria-hidden="true">
                <span>Упражнение</span>
                <span>Подх.</span>
                <span>Повт.</span>
                <span>Отдых</span>
                <span>Прогрессия</span>
                <span />
              </div>
            )}
            {day.exercises.map((e, ei) => {
              const ex = names[e.exerciseId];
              const label = ex?.name ?? '…';
              const rules = EDITABLE_RULES.includes(e.ruleKey) ? EDITABLE_RULES : [e.ruleKey, ...EDITABLE_RULES];
              return (
                <div key={`${e.exerciseId}-${ei}`} className="builder-row" data-testid="builder-exercise">
                  <span className="builder-name">{label}</span>
                  <input className="input small-input" type="number" min={1} max={20} aria-label={`${label}: подходы`} value={e.sets} onChange={(v) => setEx(di, ei, { sets: Number(v.target.value) || 0 })} />
                  <span className="reps-pair">
                    <input className="input small-input" type="number" min={1} max={100} aria-label={`${label}: повторов от`} value={e.repsMin} onChange={(v) => setEx(di, ei, { repsMin: Number(v.target.value) || 0 })} />
                    –
                    <input className="input small-input" type="number" min={1} max={100} aria-label={`${label}: повторов до`} value={e.repsMax} onChange={(v) => setEx(di, ei, { repsMax: Number(v.target.value) || 0 })} />
                  </span>
                  <select className="input small-input" aria-label={`${label}: отдых`} value={e.restSec} onChange={(v) => setEx(di, ei, { restSec: Number(v.target.value) })}>
                    {[...new Set([...REST_OPTIONS, e.restSec])].sort((a, b) => a - b).map((s) => (
                      <option key={s} value={s}>
                        {s < 60 ? `${s} с` : `${(s / 60).toLocaleString('ru-RU')} мин`}
                      </option>
                    ))}
                  </select>
                  <span className="rule-pair">
                    <select className="input small-input" aria-label={`${label}: прогрессия`} value={e.ruleKey} onChange={(v) => setEx(di, ei, { ruleKey: v.target.value as RuleKey })}>
                      {rules.map((k) => (
                        <option key={k} value={k}>
                          {RULE_PRESETS[k].label}
                        </option>
                      ))}
                    </select>
                    {(e.ruleKey === 'rpe' || e.ruleKey === 'rpe_d') && (
                      <input className="input small-input" type="number" min={6} max={10} step={0.5} aria-label={`${label}: целевой RPE`} value={e.rpe ?? 8} onChange={(v) => setEx(di, ei, { rpe: Number(v.target.value) || 8 })} />
                    )}
                  </span>
                  <span className="row-tools">
                    <button type="button" className="icon-btn small" aria-label={`${label}: выше`} onClick={() => moveEx(di, ei, -1)} disabled={ei === 0}>
                      ↑
                    </button>
                    <button type="button" className="icon-btn small" aria-label={`${label}: ниже`} onClick={() => moveEx(di, ei, 1)} disabled={ei === day.exercises.length - 1}>
                      ↓
                    </button>
                    <button type="button" className="icon-btn small" aria-label={`${label}: убрать`} onClick={() => setDay(di, { exercises: day.exercises.filter((_, j) => j !== ei) })}>
                      ×
                    </button>
                  </span>
                </div>
              );
            })}
            <Button variant="ghost" icon="plus" onClick={() => setPicker(di)} aria-label={`Добавить упражнение в день ${di + 1}`}>
              Упражнение
            </Button>
          </Card>
        ))}

        <div className="span-2 btn-row">
          <Button variant="secondary" icon="plus" onClick={() => set({ days: [...draft.days, { name: `День ${draft.days.length + 1}`, exercises: [] }] })}>
            Добавить день
          </Button>
        </div>

        <Card className="span-2" title="Проверка программы" testId="builder-validation">
          {validation && (validation.errors.length || validation.warnings.length) ? (
            <ValidationList errors={validation.errors} warnings={validation.warnings} />
          ) : (
            <p className="msg msg-ok">{validation ? 'Программа сбалансирована.' : 'Проверяем…'}</p>
          )}
          {error && (
            <p className="msg msg-error" role="alert">
              {error}
            </p>
          )}
          <div className="btn-row">
            <Button onClick={save} disabled={saving || Boolean(validation?.errors.length)}>
              Сохранить программу
            </Button>
            <Button variant="ghost" onClick={() => navigate(-1)}>
              Отмена
            </Button>
          </div>
        </Card>
      </div>

      <ExercisePickerSheet
        open={picker !== null}
        onClose={() => setPicker(null)}
        userId={userId}
        onPick={(ex) => {
          const di = picker!;
          setNames((n) => ({ ...n, [ex.id]: ex }));
          const weighted = ex.trackingType === 'weight_reps';
          const compound = ex.mechanic === 'compound';
          setDay(di, {
            exercises: [
              ...draft.days[di]!.exercises,
              {
                exerciseId: ex.id,
                sets: 3,
                repsMin: ex.trackingType === 'time' ? 30 : compound ? 6 : 10,
                repsMax: ex.trackingType === 'time' ? 60 : compound ? 10 : 15,
                restSec: compound && weighted ? 120 : 75,
                ruleKey: 'dbl',
                rpe: null,
              },
            ],
          });
          setPicker(null);
        }}
      />
    </>
  );
}
