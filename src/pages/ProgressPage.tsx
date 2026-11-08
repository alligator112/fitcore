import { MAX_WEEKLY, MIN_WEEKLY } from '@/modules/training/programs/validate';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useDbQuery } from '@/app/useDbQuery';
import { checkinService, profileService, progressService, trainingService } from '@/app/services';
import { useUserId } from '@/app/RequireUser';
import { formatNumber } from '@/core/calc/units';
import { addDays } from '@/core/time/dates';
import { Button, Card, PageHeader, Segmented } from '@/ui/components';
import { Field, TextInput } from '@/ui/forms';
import { WeightSheet } from '@/modules/profile/sheets';
import { MEASUREMENTS, MEASUREMENT_BY_TYPE, type MeasurementType } from '@/modules/progress/measurements';
import { CheckinSheet, MeasurementsSheet } from '@/modules/progress/sheets';
import { WeightChart } from '@/modules/progress/WeightChart';
import { Heatmap, type HeatmapMode } from '@/modules/progress/Heatmap';
import { presetPeriods, type Period, type PeriodStats } from '@/modules/progress/service';
import { ProgressLine } from '@/modules/training/ProgressLine';
import { SCALES } from '@/modules/recovery/service';
import { WeeklyReport } from '@/modules/analytics/WeeklyReport';

function Report() {
  const userId = useUserId();
  return <WeeklyReport userId={userId} today={profileService.today()} />;
}

type Tab = 'report' | 'body' | 'strength' | 'regularity' | 'compare' | 'wellbeing';
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' });

export function ProgressPage() {
  // рекомендация может вести сразу на нужный раздел: /progress?tab=body
  const [params] = useSearchParams();
  const toBody = params.get('tab') === 'body';
  const [tab, setTab] = useState<Tab>(toBody ? 'body' : 'report');
  useEffect(() => {
    if (toBody) setTab('body');
  }, [toBody]);
  return (
    <>
      <PageHeader title="Прогресс" />
      <div className="tabs-row">
        <Segmented<Tab>
          label="Раздел прогресса"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'report', label: 'Отчёт' },
            { value: 'body', label: 'Тело' },
            { value: 'strength', label: 'Сила' },
            { value: 'regularity', label: 'Регулярность' },
            { value: 'compare', label: 'Сравнение' },
            { value: 'wellbeing', label: 'Самочувствие' },
          ]}
        />
      </div>
      {tab === 'report' && <Report />}
      {tab === 'body' && <Body />}
      {tab === 'strength' && <Strength />}
      {tab === 'regularity' && <Regularity />}
      {tab === 'compare' && <Compare />}
      {tab === 'wellbeing' && <Wellbeing />}
    </>
  );
}

// ───────────────────────── Тело ─────────────────────────

const RANGES = [
  { value: '30', label: '30 дней' },
  { value: '90', label: '90 дней' },
  { value: '365', label: 'Год' },
  { value: 'all', label: 'Всё' },
] as const;

function Body() {
  const userId = useUserId();
  const today = profileService.today();
  const data = useDbQuery(() => progressService.body(userId), [userId]);
  const [range, setRange] = useState<(typeof RANGES)[number]['value']>('90');
  const [sheet, setSheet] = useState<'weight' | 'measure' | null>(null);
  const [mType, setMType] = useState<MeasurementType | null>(null);
  if (!data) return null;
  const { weight, series } = data;
  const from = range === 'all' ? '0000-01-01' : addDays(today, -Number(range));
  const points = weight.trend.filter((p) => p.localDate >= from);
  const types = MEASUREMENTS.filter((m) => series[m.type]?.length);
  const selected = mType && series[mType] ? mType : (types[0]?.type ?? null);

  return (
    <div className="grid">
      <Card className="span-2" title="Вес" action={<Button variant="secondary" onClick={() => setSheet('weight')}>Внести</Button>} testId="weight-card">
        {weight.latest ? (
          <dl className="stats">
            <div>
              <dt>Последний</dt>
              <dd data-testid="weight-last">{formatNumber(weight.latest.value, 1)} кг</dd>
            </div>
            <div>
              <dt>Тренд</dt>
              <dd>{weight.trendKg !== null ? `${formatNumber(weight.trendKg, 1)} кг` : '—'}</dd>
            </div>
            <div>
              <dt>Скорость</dt>
              <dd>{weight.weeklyRateKg !== null ? `${weight.weeklyRateKg > 0 ? '+' : ''}${formatNumber(weight.weeklyRateKg, 2)} кг/нед` : '—'}</dd>
            </div>
            {data.targetWeightKg !== null && (
              <div>
                <dt>До цели</dt>
                <dd>{weight.trendKg !== null ? `${formatNumber(Math.abs(weight.trendKg - data.targetWeightKg), 1)} кг` : '—'}</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="muted">Нет взвешиваний.</p>
        )}
        <div className="chart-controls">
          <Segmented label="Период графика" value={range} onChange={setRange} options={RANGES.map((r) => ({ ...r }))} />
        </div>
        <WeightChart points={points} target={data.targetWeightKg} />
        <p className="hint">Вес за день колеблется на 1–2 кг из-за воды и еды. Смотрите на тренд — он показывает реальное изменение.</p>
      </Card>

      <Card className="span-2" title="Замеры" action={<Button variant="secondary" onClick={() => setSheet('measure')}>Внести</Button>} testId="measurements-card">
        {types.length ? (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>Замер</th>
                  <th className="num">Сейчас</th>
                  <th className="num">Изменение</th>
                  <th className="num">Дата</th>
                </tr>
              </thead>
              <tbody>
                {types.map((m) => {
                  const s = series[m.type]!;
                  const d = s.length > 1 ? s.at(-1)!.value - s[0]!.value : null;
                  return (
                    <tr key={m.type}>
                      <td>{m.label}</td>
                      <td className="num">
                        {formatNumber(s.at(-1)!.value, 1)} {m.unit}
                      </td>
                      <td className="num muted">{d === null ? '—' : `${d > 0 ? '+' : ''}${formatNumber(d, 1)}`}</td>
                      <td className="num muted">{fmtDate(s.at(-1)!.localDate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {selected && (
              <>
                <div className="chips measure-chips" role="group" aria-label="График замера">
                  {types.map((m) => (
                    <button key={m.type} type="button" className={`chip ${selected === m.type ? 'selected' : ''}`} aria-pressed={selected === m.type} onClick={() => setMType(m.type)}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <ProgressLine
                  points={series[selected]!.map((r) => ({ date: r.localDate, value: r.value }))}
                  unit={MEASUREMENT_BY_TYPE[selected].unit}
                  label={`${MEASUREMENT_BY_TYPE[selected].label} по датам`}
                  emptyText="График появится после второго замера."
                />
              </>
            )}
          </>
        ) : (
          <p className="muted">Обхваты талии, груди, рук и бёдер показывают изменения, которые не видны на весах: при наборе мышц в дефиците вес может стоять, а талия — уменьшаться.</p>
        )}
      </Card>

      <Card title="Оценка % жира" testId="bodyfat-card">
        {data.navyBodyFat !== null ? (
          <>
            <p className="big-line" data-testid="bodyfat">
              ≈ {formatNumber(data.navyBodyFat, 1)}%
            </p>
            <p className="muted small">По формуле ВМС США из роста и обхватов талии, шеи{data.sex === 'female' ? ' и бёдер' : ''}. Точность ±3–4% — следите за динамикой, а не за точной цифрой.</p>
          </>
        ) : (
          <p className="muted small">Внесите обхваты талии и шеи{data.sex === 'female' ? ' (и бёдер)' : ''} — посчитаем примерный процент жира.</p>
        )}
      </Card>

      <WeightSheet open={sheet === 'weight'} onClose={() => setSheet(null)} userId={userId} lastKg={weight.latest?.value ?? null} today={today} />
      <MeasurementsSheet open={sheet === 'measure'} onClose={() => setSheet(null)} userId={userId} today={today} />
    </div>
  );
}

// ───────────────────────── Сила ─────────────────────────

function Strength() {
  const userId = useUserId();
  const data = useDbQuery(() => progressService.strength(userId), [userId]);
  if (!data) return null;
  if (!data.length) {
    return (
      <Card>
        <p className="muted">Здесь появятся графики по упражнениям, которые вы делаете чаще всего. Запишите несколько тренировок.</p>
      </Card>
    );
  }
  return (
    <div className="grid">
      <MuscleVolume />
      {data.map((s) => (
        <Card key={s.exercise.id} title={<Link to={`/training/exercise/${s.exercise.id}`} className="link-plain">{s.exercise.name}</Link>} testId="strength-card">
          <p className="muted small">
            Расчётный максимум: {s.best !== null ? `${formatNumber(s.best, 1)} кг` : '—'}
            {s.change !== null && s.change !== 0 && ` · ${s.change > 0 ? '+' : ''}${formatNumber(s.change, 1)} кг за полгода`}
          </p>
          <ProgressLine points={s.points} unit="кг" label={`Расчётный 1ПМ: ${s.exercise.name}`} />
        </Card>
      ))}
    </div>
  );
}

/** Хватает ли нагрузки каждой группе мышц: те же границы, что у проверки программ. */
function MuscleVolume() {
  const userId = useUserId();
  const today = profileService.today();
  const rows = useDbQuery(() => trainingService.muscleSets(userId, addDays(today, -6), today), [userId, today]);
  if (!rows) return null;
  const scale = Math.max(MAX_WEEKLY, ...rows.map((r) => r.sets));
  return (
    <Card className="span-2" title="Подходы на мышцы за 7 дней" testId="muscle-volume">
      <ul className="muscles">
        {rows.map((r) => (
          <li key={r.group}>
            <div className="macro-row">
              <span className="macro-label">{r.label}</span>
              <span className="macro-val">
                {formatNumber(r.sets, 1)}
                {r.sets > 0 && r.sets < MIN_WEEKLY && <span className="muted"> мало</span>}
                {r.sets > MAX_WEEKLY && <span className="macro-over"> много</span>}
              </span>
            </div>
            <div className="bar">
              <div className="bar-fill" style={{ width: `${(r.sets / scale) * 100}%`, background: 'var(--carbs)' }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="muted small hint">
        Для роста обычно хватает {MIN_WEEKLY}–{MAX_WEEKLY} подходов в неделю. Вспомогательная мышца считается за половину подхода.
      </p>
    </Card>
  );
}

// ───────────────────────── Регулярность ─────────────────────────

function Regularity() {
  const userId = useUserId();
  const today = profileService.today();
  const [weeks, setWeeks] = useState<'12' | '26'>('12');
  const [mode, setMode] = useState<HeatmapMode>('all');
  const period = { from: addDays(today, -Number(weeks) * 7 + 1), to: today };
  const data = useDbQuery(() => progressService.regularity(userId, period), [userId, period.from, period.to]);
  if (!data) return null;
  const pct = (n: number) => `${Math.round((n / Math.max(1, data.totalDays)) * 100)}%`;
  return (
    <div className="grid">
      <Card className="span-2" title="Календарь" testId="regularity-card">
        <div className="chart-controls">
          <Segmented<HeatmapMode>
            label="Что показывать"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'all', label: 'Всё' },
              { value: 'food', label: 'Питание' },
              { value: 'trained', label: 'Тренировки' },
            ]}
          />
          <Segmented<'12' | '26'>
            label="Период"
            value={weeks}
            onChange={setWeeks}
            options={[
              { value: '12', label: '12 недель' },
              { value: '26', label: 'Полгода' },
            ]}
          />
        </div>
        <Heatmap days={data.days} today={today} mode={mode} />
        {data.since > period.from && <p className="muted small">Учёт ведётся с {fmtDate(data.since)} — более ранние дни не считаются.</p>}
      </Card>
      <Card className="span-2" title="Итоги за период" testId="regularity-stats">
        <dl className="stats">
          <div>
            <dt>Дней с питанием</dt>
            <dd data-testid="food-days">
              {data.foodDays} из {data.totalDays} ({pct(data.foodDays)})
            </dd>
          </div>
          <div>
            <dt>Серия питания</dt>
            <dd data-testid="food-streak">
              {data.foodStreak.current} дн. <span className="muted small">(лучшая {data.foodStreak.best})</span>
            </dd>
          </div>
          <div>
            <dt>Тренировок в неделю</dt>
            <dd data-testid="workouts-week">
              {formatNumber(data.workoutsPerWeek, 1)}
              {data.planPerWeek ? <span className="muted small"> из {data.planPerWeek} по плану</span> : null}
            </dd>
          </div>
          <div>
            <dt>Отметок самочувствия</dt>
            <dd>{data.checkinDays}</dd>
          </div>
          <div>
            <dt>Взвешиваний</dt>
            <dd>{data.weighDays}</dd>
          </div>
        </dl>
        {data.totalDays >= 7 && data.foodDays / data.totalDays < 0.5 && (
          <p className="hint">Питание внесено меньше чем в половине дней — выводы о калориях и весе будут неточными. Попробуйте «Повторить вчера» и шаблоны — это 10 секунд.</p>
        )}
      </Card>
    </div>
  );
}

// ───────────────────────── Сравнение ─────────────────────────

type Preset = 'week' | 'month' | '30d' | 'custom';

function Compare() {
  const userId = useUserId();
  const today = profileService.today();
  const [preset, setPreset] = useState<Preset>('week');
  const [custom, setCustom] = useState<{ a: Period; b: Period }>(presetPeriods('30d', today));
  const periods = preset === 'custom' ? custom : presetPeriods(preset, today);
  const valid = periods.a.from <= periods.a.to && periods.b.from <= periods.b.to;
  const data = useDbQuery(() => (valid ? progressService.compare(userId, periods.a, periods.b) : Promise.resolve(null)), [userId, periods.a.from, periods.a.to, periods.b.from, periods.b.to]);
  const labelOf = (p: Period) => `${fmtDate(p.from)} — ${fmtDate(p.to)}`;

  return (
    <div className="grid">
      <Card className="span-2" testId="compare-card">
        <Segmented<Preset>
          label="Что сравнить"
          value={preset}
          onChange={setPreset}
          options={[
            { value: 'week', label: 'Неделя к неделе' },
            { value: 'month', label: 'Месяц к месяцу' },
            { value: '30d', label: '30 дней к 30' },
            { value: 'custom', label: 'Свои даты' },
          ]}
        />
        {preset === 'custom' && (
          <div className="compare-dates">
            {(['a', 'b'] as const).map((k) => (
              <div key={k} className="field-row">
                <Field label={k === 'a' ? 'Период А: с' : 'Период Б: с'}>
                  {(fp) => <TextInput {...fp} type="date" max={today} value={custom[k].from} onChange={(e) => setCustom((c) => ({ ...c, [k]: { ...c[k], from: e.target.value } }))} />}
                </Field>
                <Field label="по">{(fp) => <TextInput {...fp} type="date" max={today} value={custom[k].to} onChange={(e) => setCustom((c) => ({ ...c, [k]: { ...c[k], to: e.target.value } }))} />}</Field>
              </div>
            ))}
          </div>
        )}
        {!valid && <p className="msg msg-error">Начало периода должно быть не позже конца.</p>}
        {data && <CompareTable a={data.a} b={data.b} strength={data.strength} labelA={labelOf(periods.a)} labelB={labelOf(periods.b)} />}
      </Card>
    </div>
  );
}

function CompareTable({ a, b, strength, labelA, labelB }: { a: PeriodStats; b: PeriodStats; strength: { exercise: { id: string; name: string }; a: number | null; b: number | null }[]; labelA: string; labelB: string }) {
  type Row = { label: string; a: number | null; b: number | null; unit?: string; digits?: number };
  const rows: { group: string; rows: Row[] }[] = [
    {
      group: 'Тело',
      rows: [
        { label: 'Вес в среднем', a: a.weightAvg, b: b.weightAvg, unit: 'кг', digits: 1 },
        ...MEASUREMENTS.filter((m) => a.measurements[m.type] !== undefined || b.measurements[m.type] !== undefined).map((m) => ({
          label: m.label,
          a: a.measurements[m.type] ?? null,
          b: b.measurements[m.type] ?? null,
          unit: m.unit,
          digits: 1,
        })),
      ],
    },
    {
      group: 'Питание (в среднем за день с записями)',
      rows: [
        { label: 'Калории', a: a.nutrition.loggedDays ? a.nutrition.avgKcal : null, b: b.nutrition.loggedDays ? b.nutrition.avgKcal : null, unit: 'ккал' },
        { label: 'Белок', a: a.nutrition.loggedDays ? a.nutrition.avgProteinG : null, b: b.nutrition.loggedDays ? b.nutrition.avgProteinG : null, unit: 'г' },
        { label: 'Дней с записями', a: a.nutrition.loggedDays, b: b.nutrition.loggedDays },
      ],
    },
    {
      group: 'Тренировки',
      rows: [
        { label: 'Тренировок', a: a.workouts, b: b.workouts },
        { label: 'Рабочих подходов', a: a.workingSets, b: b.workingSets },
        { label: 'Объём', a: a.volumeKg, b: b.volumeKg, unit: 'кг' },
        ...strength.map((s) => ({ label: `1ПМ: ${s.exercise.name}`, a: s.a, b: s.b, unit: 'кг', digits: 1 })),
      ],
    },
    {
      group: 'Самочувствие (среднее)',
      rows: [
        { label: 'Сон', a: a.sleepAvg, b: b.sleepAvg, unit: 'ч', digits: 1 },
        { label: 'Энергия (1–5)', a: a.energyAvg, b: b.energyAvg, digits: 1 },
        { label: 'Стресс (1–5)', a: a.stressAvg, b: b.stressAvg, digits: 1 },
      ],
    },
  ];
  const fmt = (v: number | null, r: Row) => (v === null ? '—' : `${formatNumber(v, r.digits ?? 0)}${r.unit ? ` ${r.unit}` : ''}`);
  return (
    <div className="table-scroll">
      <table className="table compare-table" data-testid="compare-table">
        <thead>
          <tr>
            <th />
            <th className="num">
              А<span className="muted small block">{labelA}</span>
            </th>
            <th className="num">
              Б<span className="muted small block">{labelB}</span>
            </th>
            <th className="num">А − Б</th>
          </tr>
        </thead>
        {rows.map((g) => (
          <tbody key={g.group}>
            <tr className="group-row">
              <td colSpan={4}>{g.group}</td>
            </tr>
            {g.rows.map((r) => {
              const d = r.a !== null && r.b !== null ? r.a - r.b : null;
              return (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  <td className="num">{fmt(r.a, r)}</td>
                  <td className="num muted">{fmt(r.b, r)}</td>
                  <td className="num">{d === null || Math.abs(d) < 0.05 ? '—' : `${d > 0 ? '+' : '−'}${formatNumber(Math.abs(d), r.digits ?? 0)}`}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

// ───────────────────────── Самочувствие ─────────────────────────

function Wellbeing() {
  const userId = useUserId();
  const today = profileService.today();
  const [open, setOpen] = useState(false);
  const list = useDbQuery(() => checkinService.range(userId, addDays(today, -59), today), [userId, today]);
  if (!list) return null;
  const sleep = list.filter((c) => c.sleepHours !== null).map((c) => ({ date: c.localDate, value: c.sleepHours! }));
  const energy = list.filter((c) => c.energy !== null).map((c) => ({ date: c.localDate, value: c.energy! }));
  return (
    <div className="grid">
      <Card className="span-2" title="Отметки за 60 дней" action={<Button variant="secondary" onClick={() => setOpen(true)}>Отметить сегодня</Button>} testId="wellbeing-card">
        {list.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Дата</th>
                  <th className="num">Сон</th>
                  <th className="num">{SCALES.energy.label}</th>
                  <th className="num">{SCALES.stress.label}</th>
                  <th className="num">{SCALES.soreness.label}</th>
                </tr>
              </thead>
              <tbody>
                {[...list].reverse().slice(0, 14).map((c) => (
                  <tr key={c.id}>
                    <td>{fmtDate(c.localDate)}</td>
                    <td className="num">{c.sleepHours !== null ? `${formatNumber(c.sleepHours, 1)} ч` : '—'}</td>
                    <td className="num">{c.energy ?? '—'}</td>
                    <td className="num">{c.stress ?? '—'}</td>
                    <td className="num">{c.soreness ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Отмечайте сон, энергию, стресс и боль в мышцах — по этим данным система будет подсказывать, когда облегчить тренировку.</p>
        )}
      </Card>
      <Card title="Сон, часов">
        <ProgressLine points={sleep} unit="ч" label="Сон по дням" emptyText="График появится после второй отметки сна." />
      </Card>
      <Card title="Энергия (1–5)">
        <ProgressLine points={energy} unit="из 5" label="Энергия по дням" emptyText="График появится после второй отметки энергии." />
      </Card>
      <CheckinSheet open={open} onClose={() => setOpen(false)} userId={userId} date={today} />
    </div>
  );
}
