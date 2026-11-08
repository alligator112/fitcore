/**
 * Правила аналитики — чистые функции «данные → вывод». Каждый вывод объясним:
 * что заметили, на каких цифрах, насколько уверены и что предлагаем.
 * Безопасность: никаких диагнозов; при боли — к врачу; калории не ниже безопасного минимума.
 */
import type { DailyCheckin, DailySummary } from '@/core/db/schemas';
import { acuteChronicRatio } from '@/core/calc/strength';
import { formatNumber } from '@/core/calc/units';
import { addDays, diffDays, type LocalDate } from '@/core/time/dates';
import type { AdaptiveEstimate } from './adaptive';

export type Category = 'nutrition' | 'training' | 'progress' | 'recovery' | 'data_quality';
export type Severity = 'info' | 'suggestion' | 'warning';

export interface InsightDraft {
  ruleId: string;
  /** Уникальность внутри правила (например, id упражнения). */
  key: string;
  category: Category;
  severity: Severity;
  title: string;
  message: string;
  /** Факты-обоснование: показываются в «Почему?». */
  facts: string[];
  confidence: 'high' | 'medium' | 'low';
  action: { type: 'apply_adaptive_targets'; tdee: number; kcal: number } | null;
  /** Куда отправить за подробностями. */
  link: string | null;
  /** Через сколько дней вывод устаревает сам. */
  ttlDays: number;
}

export interface ExerciseTrend {
  id: string;
  name: string;
  /** Лучший расчётный 1ПМ по тренировкам, по возрастанию даты. */
  sessions: { date: LocalDate; best: number }[];
}

export interface RuleContext {
  today: LocalDate;
  since: LocalDate;
  age: number;
  goalType: string;
  trainingDaysPerWeek: number;
  weightKg: number | null;
  target: { kcal: number; proteinG: number; source: string; tdee: number | null; minKcal: number | null } | null;
  /** Сводки за последние 42 дня (могут быть пропуски). */
  summaries: DailySummary[];
  exercises: ExerciseTrend[];
  /** Подходы по типам движений за 14 дней. */
  patternSets: { push: number; pull: number; legs: number; hinge: number };
  /** Скорость тренда веса, кг/нед за 3 недели, и сколько дней покрывают взвешивания. */
  weightRate: { kgPerWeek: number; spanDays: number; weighIns: number } | null;
  checkins: DailyCheckin[];
  adaptive: AdaptiveEstimate | null;
  /** Дата последних замеров тела (без веса); null — ни разу не мерились. */
  lastMeasurement: LocalDate | null;
  /** Дата последней резервной копии; null — ни разу не делали. */
  lastBackup: LocalDate | null;
}

const n = (v: number, d = 0) => formatNumber(v, d);
const MEASURE_EVERY_DAYS = 21;
const BACKUP_FIRST_DAYS = 7;
const BACKUP_EVERY_DAYS = 14;
const lastDays = (ctx: RuleContext, days: number) => {
  const from = addDays(ctx.today, -(days - 1));
  return ctx.summaries.filter((s) => s.localDate >= from && s.localDate <= ctx.today && s.localDate >= ctx.since);
};
const daysSince = (ctx: RuleContext) => diffDays(ctx.since, ctx.today) + 1;

// ───────────────────────── Правила ─────────────────────────

/** 1. Недостаточно данных о питании — выводы будут неточными. */
export function insufficientData(ctx: RuleContext): InsightDraft | null {
  if (daysSince(ctx) < 7) return null;
  const week = lastDays(ctx, 7);
  const logged = week.filter((s) => s.mealsCount > 0).length;
  if (logged >= 4) return null;
  return {
    ruleId: 'insufficient_data',
    key: 'food',
    category: 'data_quality',
    severity: 'info',
    title: 'Мало записей о питании',
    message: `За последние 7 дней питание внесено в ${logged} ${logged === 1 ? 'день' : 'дня'}. Выводы о калориях, белке и весе пока неточные. «Повторить вчера» и шаблоны занимают 10 секунд.`,
    facts: [`Дней с записями питания: ${logged} из 7 (нужно хотя бы 4).`],
    confidence: 'high',
    action: null,
    link: '/nutrition',
    ttlDays: 3,
  };
}

/** 2. Белок систематически ниже нормы. */
export function lowProtein(ctx: RuleContext): InsightDraft | null {
  if (!ctx.target || !ctx.target.proteinG) return null;
  const logged = lastDays(ctx, 7).filter((s) => s.mealsCount > 0);
  if (logged.length < 4) return null;
  const goal = ctx.target.proteinG;
  const low = logged.filter((s) => s.proteinG < goal * 0.8);
  if (low.length < Math.max(4, Math.ceil(logged.length * 0.7))) return null;
  const avg = logged.reduce((a, s) => a + s.proteinG, 0) / logged.length;
  const perKg = ctx.weightKg ? avg / ctx.weightKg : null;
  return {
    ruleId: 'low_protein',
    key: 'protein',
    category: 'nutrition',
    severity: 'suggestion',
    title: 'Белка меньше нормы',
    message: `В среднем ${n(avg)} г белка в день при норме ${n(goal)} г. Недобор белка тормозит восстановление и рост мышц, а в дефиците — ведёт к их потере. Простые источники: творог, яйца, курица, рыба, греческий йогурт.`,
    facts: [
      `Дней ниже 80% нормы: ${low.length} из ${logged.length} с записями.`,
      `Среднее: ${n(avg)} г${perKg ? ` (${n(perKg, 1)} г/кг)` : ''}, норма ${n(goal)} г.`,
    ],
    confidence: logged.length >= 6 ? 'high' : 'medium',
    action: null,
    link: '/nutrition',
    ttlDays: 3,
  };
}

/** 3. Вес идёт не туда, куда цель; или снижается слишком быстро. */
export function goalTrend(ctx: RuleContext): InsightDraft | null {
  const r = ctx.weightRate;
  if (!r || r.spanDays < 21 || r.weighIns < 4) return null;
  const intake = lastDays(ctx, 21).filter((s) => s.mealsCount > 0);
  const avgKcal = intake.length >= 10 ? intake.reduce((a, s) => a + s.kcal, 0) / intake.length : null;
  const kcalFact = avgKcal && ctx.target ? `Среднее потребление за 3 недели: ${n(avgKcal)} ккал при норме ${n(ctx.target.kcal)}.` : 'Питание внесено мало дней — точную причину назвать трудно.';
  const rateFact = `Тренд веса: ${r.kgPerWeek > 0 ? '+' : ''}${n(r.kgPerWeek, 2)} кг/нед за ${r.spanDays} дн. (${r.weighIns} взвешиваний).`;
  const weekPct = ctx.weightKg ? (Math.abs(r.kgPerWeek) / ctx.weightKg) * 100 : 0;

  if (ctx.goalType === 'lose_fat' && r.kgPerWeek > 0.1) {
    return {
      ruleId: 'goal_trend',
      key: 'up_while_losing',
      category: 'progress',
      severity: 'warning',
      title: 'Вес растёт, а цель — снизить',
      message: `Тренд веса за 3 недели идёт вверх. ${avgKcal && ctx.target && avgKcal > ctx.target.kcal ? 'Вы едите больше нормы — попробуйте держаться ближе к ней.' : 'Проверьте, всё ли съеденное записывается (масло, напитки, перекусы) — недоучёт встречается чаще всего.'}`,
      facts: [rateFact, kcalFact],
      confidence: avgKcal ? 'high' : 'medium',
      action: null,
      link: '/progress',
      ttlDays: 7,
    };
  }
  if (ctx.goalType === 'gain_muscle' && r.kgPerWeek < -0.1) {
    return {
      ruleId: 'goal_trend',
      key: 'down_while_gaining',
      category: 'progress',
      severity: 'warning',
      title: 'Вес снижается, а цель — набор',
      message: 'Для роста мышц нужен небольшой профицит калорий. Добавьте 200–300 ккал в день: порцию каши, орехи, молочные продукты.',
      facts: [rateFact, kcalFact],
      confidence: avgKcal ? 'high' : 'medium',
      action: null,
      link: '/nutrition',
      ttlDays: 7,
    };
  }
  if (r.kgPerWeek < 0 && weekPct > 1) {
    return {
      ruleId: 'goal_trend',
      key: 'too_fast',
      category: 'progress',
      severity: 'warning',
      title: 'Вес снижается слишком быстро',
      message: `Больше 1% массы тела в неделю: растёт риск потери мышц, упадка сил и срыва. Безопаснее добавить калорий, чтобы темп был 0,5–1% в неделю.`,
      facts: [rateFact, `Это ${n(weekPct, 1)}% массы тела в неделю.`, kcalFact],
      confidence: 'high',
      action: null,
      link: '/profile',
      ttlDays: 7,
    };
  }
  return null;
}

/** 4. Застой в упражнении + вероятная причина. */
export function stalls(ctx: RuleContext): InsightDraft[] {
  const out: InsightDraft[] = [];
  const recent = lastDays(ctx, 21);
  const loggedFood = recent.filter((s) => s.mealsCount > 0);
  const lowProteinShare = ctx.target && loggedFood.length >= 7 ? loggedFood.filter((s) => s.proteinG < ctx.target!.proteinG * 0.8).length / loggedFood.length : 0;
  const avgKcal = loggedFood.length >= 7 ? loggedFood.reduce((a, s) => a + s.kcal, 0) / loggedFood.length : null;
  const sleeps = ctx.checkins.filter((c) => c.sleepHours !== null && c.localDate >= addDays(ctx.today, -21)).map((c) => c.sleepHours!);
  const avgSleep = sleeps.length >= 4 ? sleeps.reduce((a, b) => a + b, 0) / sleeps.length : null;

  for (const ex of ctx.exercises) {
    const s = ex.sessions;
    if (s.length < 5) continue;
    // Застой — это минимум 3 тренировки И минимум 2 недели без роста. При трёх тренировках в неделю
    // три занятия — всего неделя, а вес обычно растёт шагами раз в 1–2 недели (найдено на этапе 8).
    let from = s.length - 3;
    while (from > 0 && diffDays(s[from]!.date, s.at(-1)!.date) < 14) from--;
    if (from < 2) continue;
    const last3 = s.slice(from);
    const before = s.slice(0, from);
    const bestBefore = Math.max(...before.map((x) => x.best));
    const bestRecent = Math.max(...last3.map((x) => x.best));
    if (bestRecent > bestBefore) continue;
    if (diffDays(last3[0]!.date, ctx.today) > 30) continue; // давно не делали — не застой, а перерыв
    const causes: string[] = [];
    if (lowProteinShare >= 0.6) causes.push('белка в большинство дней меньше 80% нормы');
    if (avgKcal && ctx.target && ctx.goalType !== 'lose_fat' && avgKcal < ctx.target.kcal - 300) causes.push(`калорий в среднем ${n(avgKcal)} при норме ${n(ctx.target.kcal)}`);
    if (ctx.goalType === 'lose_fat') causes.push('вы в дефиците калорий — в похудении сила часто стоит, это нормально, если не падает');
    if (avgSleep !== null && avgSleep < 6.5) causes.push(`сон в среднем ${n(avgSleep, 1)} ч`);
    const advice = causes.length
      ? `Вероятная причина: ${causes.join('; ')}.`
      : 'Попробуйте разгрузочную неделю (−10–15% веса, меньше подходов) или смените диапазон повторов на 4–6 недель.';
    out.push({
      ruleId: 'stall',
      key: ex.id,
      category: 'training',
      severity: 'suggestion',
      title: `${ex.name}: застой`,
      message: `Последние ${last3.length} тренировок без роста расчётного максимума (лучший — ${n(bestBefore, 1)} кг). ${advice}`,
      facts: [
        `Лучший 1ПМ до этого: ${n(bestBefore, 1)} кг; за последние ${last3.length} тренировок: ${n(bestRecent, 1)} кг.`,
        ...causes.map((c) => `Замечено: ${c}.`),
      ],
      confidence: causes.length ? 'medium' : 'low',
      action: null,
      link: `/training/exercise/${ex.id}`,
      ttlDays: 10,
    });
  }
  return out;
}

/** 5. Резкий рост нагрузки (острая/хроническая > 1,5). */
export function loadSpike(ctx: RuleContext): InsightDraft | null {
  if (daysSince(ctx) < 28) return null;
  const byDate = new Map(ctx.summaries.map((s) => [s.localDate, s.workoutVolumeKg]));
  const series = Array.from({ length: 28 }, (_, i) => byDate.get(addDays(ctx.today, i - 27)) ?? 0);
  const acr = acuteChronicRatio(series);
  if (acr === null || acr <= 1.5) return null;
  const week = series.slice(-7).reduce((a, b) => a + b, 0);
  const avgWeek = (series.reduce((a, b) => a + b, 0) / 28) * 7;
  return {
    ruleId: 'load_spike',
    key: 'volume',
    category: 'training',
    severity: 'warning',
    title: 'Нагрузка резко выросла',
    message: 'Объём за неделю намного выше обычного — растёт риск перетренированности и травм. Наращивайте постепенно: не больше 10–20% в неделю.',
    facts: [`Объём за 7 дней: ${n(week)} кг; в среднем за неделю месяца: ${n(avgWeek)} кг.`, `Отношение острой нагрузки к хронической: ${n(acr, 2)} (норма 0,8–1,3).`],
    confidence: 'high',
    action: null,
    link: '/training',
    ttlDays: 5,
  };
}

/** 6. Пропуски тренировок относительно плана. */
export function missedWorkouts(ctx: RuleContext): InsightDraft | null {
  if (daysSince(ctx) < 14 || ctx.trainingDaysPerWeek < 1) return null;
  const done = lastDays(ctx, 14).filter((s) => s.trained).length;
  const planned = ctx.trainingDaysPerWeek * 2;
  if (done >= planned * 0.6) return null;
  return {
    ruleId: 'missed_workouts',
    key: 'plan',
    category: 'training',
    severity: 'suggestion',
    title: 'Тренировок меньше плана',
    message: `За 2 недели — ${done} из ${planned} запланированных. Регулярность важнее идеальной программы. Если график не позволяет, уменьшите число тренировок в профиле — программа подстроится, а прогресс сохранится.`,
    facts: [`Выполнено тренировок за 14 дней: ${done}; по плану: ${planned} (${ctx.trainingDaysPerWeek} в неделю).`],
    confidence: 'high',
    action: null,
    link: '/profile',
    ttlDays: 4,
  };
}

/** 7. Признаки плохого восстановления по отметкам самочувствия. */
export function poorRecovery(ctx: RuleContext): InsightDraft | null {
  const recent = ctx.checkins.filter((c) => c.localDate >= addDays(ctx.today, -2) && c.localDate <= ctx.today);
  if (recent.length < 2) return null;
  if (!recent.some((c) => c.localDate >= addDays(ctx.today, -1))) return null;
  const vals = (k: 'sleepHours' | 'energy' | 'soreness' | 'stress') => recent.map((c) => c[k]).filter((v): v is number => v !== null);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const sleep = mean(vals('sleepHours'));
  const energy = mean(vals('energy'));
  const soreness = mean(vals('soreness'));
  const stress = mean(vals('stress'));
  const signs: string[] = [];
  if (sleep !== null && sleep < 6) signs.push(`сон в среднем ${n(sleep, 1)} ч`);
  if (energy !== null && energy <= 2) signs.push(`энергия ${n(energy, 1)} из 5`);
  if (soreness !== null && soreness >= 4) signs.push(`мышцы болят на ${n(soreness, 1)} из 5`);
  if (stress !== null && stress >= 4.5) signs.push(`стресс ${n(stress, 1)} из 5`);
  if (signs.length < 2) return null;
  return {
    ruleId: 'poor_recovery',
    key: 'recovery',
    category: 'recovery',
    severity: 'warning',
    title: 'Организм не успевает восстановиться',
    message: 'Сегодня лучше облегчить тренировку: на 1 подход меньше в каждом упражнении и −10% веса — или день отдыха с прогулкой. Если есть боль в суставах или недомогание — обратитесь к врачу.',
    facts: signs.map((s) => `Последние дни: ${s}.`),
    confidence: signs.length >= 3 ? 'high' : 'medium',
    action: null,
    link: '/progress',
    ttlDays: 1,
  };
}

/** 8. Хороший прогресс — тоже вывод (мотивация и подтверждение, что план работает). */
export function progressStreak(ctx: RuleContext): InsightDraft[] {
  const out: InsightDraft[] = [];
  for (const ex of ctx.exercises) {
    const s = ex.sessions;
    if (s.length < 3) continue;
    const last = s.at(-1)!;
    if (diffDays(last.date, ctx.today) > 7) continue;
    const prevBest = Math.max(...s.slice(0, -1).map((x) => x.best));
    const tail = s.slice(-3);
    const rising = tail.every((x, i) => i === 0 || x.best > tail[i - 1]!.best);
    if (last.best <= prevBest || !rising) continue;
    const gain = last.best - s[0]!.best;
    out.push({
      ruleId: 'progress',
      key: ex.id,
      category: 'training',
      severity: 'info',
      title: `${ex.name}: растёте`,
      message: `Новый лучший результат — расчётный максимум ${n(last.best, 1)} кг, +${n(gain, 1)} кг за ${s.length} тренировок. Текущий план работает — продолжайте.`,
      facts: [`Три последние тренировки подряд с ростом: ${tail.map((x) => n(x.best, 1)).join(' → ')} кг.`],
      confidence: 'high',
      action: null,
      link: `/training/exercise/${ex.id}`,
      ttlDays: 5,
    });
  }
  return out;
}

/** 9. Дисбаланс жимов и тяг за 2 недели. */
export function imbalance(ctx: RuleContext): InsightDraft | null {
  const { push, pull, legs, hinge } = ctx.patternSets;
  if (push + pull < 12) return null;
  if (pull > 0 && push / pull <= 1.5) {
    if (legs > 0 && hinge === 0 && legs >= 8) {
      return {
        ruleId: 'imbalance',
        key: 'posterior',
        category: 'training',
        severity: 'suggestion',
        title: 'Нет работы на заднюю поверхность бедра',
        message: 'Приседания есть, а наклонов (румынская тяга, мостик, становая) за 2 недели нет. Добавьте одно упражнение — это баланс ног и здоровье поясницы.',
        facts: [`Подходов за 14 дней: приседы и выпады — ${legs}, наклоны — 0.`],
        confidence: 'medium',
        action: null,
        link: '/training',
        ttlDays: 7,
      };
    }
    return null;
  }
  return {
    ruleId: 'imbalance',
    key: 'push_pull',
    category: 'training',
    severity: 'suggestion',
    title: 'Жимов больше, чем тяг',
    message: 'Перекос в сторону жимов перегружает плечи и портит осанку. Добавьте тяги (горизонтальные и вертикальные), чтобы подходов было примерно поровну.',
    facts: [`Подходов за 14 дней: жимы — ${push}, тяги — ${pull}.`],
    confidence: 'medium',
    action: null,
    link: '/training',
    ttlDays: 7,
  };
}

/** 10. Норма калорий по реальным данным (адаптивный расход). */
export function adaptiveTdee(ctx: RuleContext): InsightDraft | null {
  const a = ctx.adaptive;
  if (!a || !ctx.target || ctx.target.source === 'manual' || ctx.target.tdee === null) return null;
  const diff = a.tdee - ctx.target.tdee;
  if (Math.abs(diff) < 150) return null;
  const goalDelta = ctx.target.kcal - ctx.target.tdee; // поправка цели сохраняется
  const kcal = Math.max(ctx.target.minKcal ?? 0, Math.round((a.tdee + goalDelta) / 10) * 10);
  const facts = [
    `Среднее потребление: ${n(a.avgIntake)} ккал (${a.loggedDays} дней с записями из ${a.windowDays}).`,
    `Вес по тренду за ${a.spanDays} дн.: ${a.weightChangeKg > 0 ? '+' : ''}${n(a.weightChangeKg, 2)} кг.`,
    `Расход = потребление − изменение веса × 7700 ккал/кг ≈ ${n(a.tdee)} ккал (формула давала ${n(ctx.target.tdee)}).`,
  ];
  if (ctx.target.minKcal && kcal === ctx.target.minKcal) facts.push(`Норма ограничена безопасным минимумом ${n(ctx.target.minKcal)} ккал.`);
  return {
    ruleId: 'adaptive_tdee',
    key: 'tdee',
    category: 'nutrition',
    severity: 'suggestion',
    title: 'Уточнили ваш расход калорий',
    message: `По вашим данным расход ${diff > 0 ? 'выше' : 'ниже'} расчётного примерно на ${n(Math.abs(diff))} ккал. Предлагаем норму ${n(kcal)} ккал вместо ${n(ctx.target.kcal)}.`,
    facts,
    confidence: a.confidence,
    action: { type: 'apply_adaptive_targets', tdee: a.tdee, kcal },
    link: '/profile',
    ttlDays: 7,
  };
}

/** 11. Напоминание о замерах: вес не показывает, уходит жир или растут мышцы. */
export function measurementsDue(ctx: RuleContext): InsightDraft | null {
  if (daysSince(ctx) < MEASURE_EVERY_DAYS) return null;
  const ago = ctx.lastMeasurement ? diffDays(ctx.lastMeasurement, ctx.today) : null;
  if (ago !== null && ago < MEASURE_EVERY_DAYS) return null;
  return {
    ruleId: 'measurements_due',
    key: 'body',
    category: 'progress',
    severity: 'info',
    title: 'Пора сделать замеры',
    message: 'Талия, грудь, бёдра и рука показывают то, чего не видно на весах: уходит жир или растут мышцы. Замеры занимают пару минут.',
    facts: [ago === null ? 'Замеров ещё не было.' : `Последние замеры — ${n(ago)} дн. назад. Удобно мериться раз в 3–4 недели.`],
    confidence: 'high',
    action: null,
    link: '/progress?tab=body',
    ttlDays: 7,
  };
}

/** 12. Данные живут только в браузере: без копии их можно потерять целиком. */
export function backupDue(ctx: RuleContext): InsightDraft | null {
  if (daysSince(ctx) < BACKUP_FIRST_DAYS) return null;
  const ago = ctx.lastBackup ? diffDays(ctx.lastBackup, ctx.today) : null;
  if (ago !== null && ago < BACKUP_EVERY_DAYS) return null;
  return {
    ruleId: 'backup_due',
    key: 'data',
    category: 'data_quality',
    severity: 'suggestion',
    title: 'Сделайте резервную копию',
    message: 'Все записи хранятся только на этом устройстве. Если очистить данные браузера, они пропадут. Копия делается в «Профиль» → «Данные».',
    facts: [ago === null ? 'Резервной копии ещё не было.' : `Последняя копия — ${n(ago)} дн. назад.`],
    confidence: 'high',
    action: null,
    link: '/profile',
    ttlDays: 7,
  };
}

/** Все правила. Новое правило = новая функция здесь — остальные не меняются. */
export function runRules(ctx: RuleContext): InsightDraft[] {
  const drafts: (InsightDraft | null)[] = [
    insufficientData(ctx),
    lowProtein(ctx),
    goalTrend(ctx),
    ...stalls(ctx),
    loadSpike(ctx),
    missedWorkouts(ctx),
    poorRecovery(ctx),
    ...progressStreak(ctx),
    imbalance(ctx),
    adaptiveTdee(ctx),
    measurementsDue(ctx),
    backupDue(ctx),
  ];
  return drafts.filter((d): d is InsightDraft => d !== null);
}

const SEVERITY_ORDER: Record<Severity, number> = { warning: 0, suggestion: 1, info: 2 };
export function bySeverity<T extends { severity: Severity }>(a: T, b: T) {
  return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
}
