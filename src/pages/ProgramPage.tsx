import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { programService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import { formatNumber } from '@/core/calc/units';
import { Button, Card, PageHeader, Sheet } from '@/ui/components';
import { DecimalInput, Field } from '@/ui/forms';
import { parseDecimal } from '@/modules/profile/validation';
import { RULE_PRESETS } from '@/modules/training/programs/library';
import { GROUP_LABEL } from '@/modules/training/programs/validate';
import { ProgramMeta } from '@/modules/training/programs/ui';
import type { ProgramView } from '@/modules/training/programs/service';

export function ProgramPage() {
  const { id = '' } = useParams();
  const userId = useUserId();
  const navigate = useNavigate();
  const data = useDbQuery(async () => {
    try {
      const [view, active] = await Promise.all([programService.get(userId, id), programService.active(userId)]);
      return { view, active };
    } catch {
      return null;
    }
  }, [userId, id]);
  const [enrolling, setEnrolling] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (data === null) {
    return (
      <>
        <PageHeader title="Программа" />
        <Card>
          <p className="muted">Программа не найдена.</p>
          <Link to="/training" className="link">
            К тренировкам
          </Link>
        </Card>
      </>
    );
  }
  if (!data) return <PageHeader title="Программа" />;
  const { view, active } = data;
  const isActive = active?.program.id === view.program.id;
  const p = view.program;

  async function enroll(maxes: Record<string, number> = {}) {
    try {
      await programService.enroll(userId, p.id, maxes);
      setEnrolling(false);
      navigate('/training');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    }
  }

  const groups = Object.entries(view.validation.weeklySets)
    .filter(([g]) => GROUP_LABEL[g])
    .sort((a, b) => b[1] - a[1]);
  const maxGroup = Math.max(1, ...groups.map(([, v]) => v));

  return (
    <>
      <PageHeader title={p.name} subtitle={<Link to="/training" className="link">← Тренировки</Link>} />
      <div className="grid">
        <Card className="span-2" testId="program-info">
          <ProgramMeta p={p} />
          <p className="program-desc">{p.description}</p>
          {isActive && (
            <p className="msg msg-ok" data-testid="program-active">
              Вы занимаетесь по этой программе · неделя {active!.week}
              {p.durationWeeks ? ` из ${p.durationWeeks}` : ''}
            </p>
          )}
          {error && (
            <p className="msg msg-error" role="alert">
              {error}
            </p>
          )}
          <div className="btn-row">
            {!isActive && (
              <Button onClick={() => (view.maxLifts.length ? setEnrolling(true) : enroll())}>{active ? 'Перейти на эту программу' : 'Начать программу'}</Button>
            )}
            {isActive && view.maxLifts.length > 0 && (
              <Button variant="secondary" onClick={() => setEnrolling(true)}>
                Тренировочные максимумы
              </Button>
            )}
            {isActive && (
              <Button variant="ghost" onClick={() => setConfirm('stop')}>
                Остановить
              </Button>
            )}
            {view.own ? (
              <>
                <Button variant="secondary" onClick={() => navigate(`/training/program/${p.id}/edit`)}>
                  Изменить
                </Button>
                <Button variant="ghost" className="text-danger" onClick={() => setConfirm('delete')}>
                  Удалить
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                onClick={async () => {
                  const copy = await programService.copy(userId, p.id);
                  navigate(`/training/program/${copy.id}/edit`);
                }}
              >
                Скопировать и изменить
              </Button>
            )}
          </div>
        </Card>

        {view.days.map((d, i) => (
          <Card key={d.day.id} title={`${i + 1}. ${d.day.name}`} testId="program-day">
            <ul className="plan-list">
              {d.exercises.map((e) => (
                <li key={e.pe.id}>
                  <Link to={`/training/exercise/${e.exercise.id}`} className="link-plain">
                    {e.exercise.name}
                  </Link>
                  <span className="muted small">
                    {RULE_PRESETS[e.ruleKey].type === 'percent_wave'
                      ? `${e.pe.sets} подх. · % от максимума`
                      : `${e.pe.sets}×${e.pe.repsMin === e.pe.repsMax ? e.pe.repsMin : `${e.pe.repsMin}–${e.pe.repsMax}`}${e.exercise.trackingType === 'time' ? ' с' : ''}`}
                    {e.pe.intensityType === 'rpe' && e.pe.intensityValue ? ` · RPE ${formatNumber(e.pe.intensityValue, 1)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ))}

        <Card className="span-2" title="Нагрузка по группам мышц в неделю" testId="program-volume">
          <div className="volume-bars">
            {groups.map(([g, v]) => (
              <div key={g} className="volume-row">
                <span>{GROUP_LABEL[g]}</span>
                <span className="volume-track">
                  <span className="volume-fill" style={{ width: `${(v / maxGroup) * 100}%` }} />
                </span>
                <span className="num">{formatNumber(v, 1)}</span>
              </div>
            ))}
          </div>
          <p className="hint">Рабочих подходов в неделю; упражнения на другие мышцы засчитываются вспомогательным с весом 0,5. Ориентир для роста мышц — около 10–20, для поддержания — от 6.</p>
          {view.validation.warnings.length > 0 && <ValidationList warnings={view.validation.warnings} />}
        </Card>
      </div>

      {enrolling && <MaxesSheet view={view} userId={userId} isActive={isActive} activeId={active?.userProgram.id} onClose={() => setEnrolling(false)} onEnroll={enroll} />}

      {confirm && (
        <Sheet open onClose={() => setConfirm(null)} title={confirm === 'delete' ? 'Удалить программу?' : 'Остановить программу?'}>
          <div className="sheet-form">
            <p className="muted">{confirm === 'delete' ? 'Программа исчезнет из списка. История тренировок сохранится.' : 'Тренировки останутся в истории. Программу можно будет начать заново.'}</p>
            <div className="btn-row">
              <Button
                variant="danger"
                onClick={async () => {
                  if (confirm === 'delete') {
                    await programService.delete(userId, p.id);
                    navigate('/training', { replace: true });
                  } else {
                    await programService.stop(userId);
                    setConfirm(null);
                  }
                }}
              >
                {confirm === 'delete' ? 'Да, удалить' : 'Да, остановить'}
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

export function ValidationList({ warnings, errors = [] }: { warnings: string[]; errors?: string[] }) {
  return (
    <ul className="validation" data-testid="validation">
      {errors.map((e) => (
        <li key={e} className="v-error">
          {e}
        </li>
      ))}
      {warnings.map((w) => (
        <li key={w} className="v-warn">
          {w}
        </li>
      ))}
    </ul>
  );
}

/** Тренировочные максимумы для процентных программ: подставляются оценки по истории. */
function MaxesSheet({ view, userId, isActive, activeId, onClose, onEnroll }: { view: ProgramView; userId: string; isActive: boolean; activeId?: string; onClose: () => void; onEnroll: (m: Record<string, number>) => Promise<void> }) {
  const suggested = useDbQuery(() => programService.suggestedMaxes(userId, view.program.id), [userId, view.program.id]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const val = (id: string) => values[id] ?? (suggested?.[id] ? String(suggested[id]).replace('.', ',') : '');

  async function submit() {
    const maxes: Record<string, number> = {};
    for (const e of view.maxLifts) {
      const v = parseDecimal(val(e.id));
      if (!(v > 0 && v <= 500)) return setError(`Укажите максимум для «${e.name}» (кг)`);
      maxes[e.id] = v;
    }
    try {
      if (isActive && activeId) {
        await programService.updateTrainingMaxes(userId, activeId, maxes);
        onClose();
      } else await onEnroll(maxes);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    }
  }

  return (
    <Sheet open onClose={onClose} title="Тренировочные максимумы">
      <div className="sheet-form">
        <p className="muted small">
          Веса в программе считаются в процентах от тренировочного максимума — это примерно 90% от вашего реального максимума на один повтор. Если вы уже записывали эти упражнения, значения подставлены по истории.
        </p>
        {view.maxLifts.map((e) => (
          <Field key={e.id} label={e.name}>
            {(fp) => <DecimalInput {...fp} suffix="кг" value={val(e.id)} onChange={(ev) => setValues((v) => ({ ...v, [e.id]: ev.target.value }))} />}
          </Field>
        ))}
        {error && (
          <p className="msg msg-error" role="alert">
            {error}
          </p>
        )}
        <div className="btn-row">
          <Button onClick={submit}>{isActive ? 'Сохранить' : 'Начать программу'}</Button>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
