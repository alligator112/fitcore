/**
 * Правила прогрессии — чистые функции. По истории упражнения и предписанию программы
 * предлагают вес, повторы и число подходов на следующую тренировку и объясняют почему.
 *
 * Типы:
 *  - linear        — каждая успешная тренировка +шаг; 2 провала подряд → разгрузка −10%
 *  - double        — двойная прогрессия: сначала повторы до верха диапазона, потом +вес
 *  - percent_wave  — % от тренировочного максимума по неделям (периодизация)
 *  - rpe           — вес подстраивается по ощущаемой тяжести прошлой тренировки
 * Все предложения проходят ограничитель безопасности: не более +10% за шаг.
 */
import { clampLoadIncrease } from '@/core/calc/safety';
import { estimate1RM, roundToPlate } from '@/core/calc/strength';
import { formatNumber } from '@/core/calc/units';

export type ProgressionType = 'linear' | 'double' | 'percent_wave' | 'rpe';

export interface RuleParams {
  stepKg?: number;
  failLimit?: number;
  deloadPct?: number;
  targetRpe?: number;
  adjustPctPerRpe?: number;
  /** percent_wave: [процент от ТМ, повторы] по неделям (неделя 1 = индекс 0) */
  weeks?: [number, number][];
  /** Номера разгрузочных недель (с 1). */
  deloadWeeks?: number[];
  /** Мезоцикл: прибавка подходов в неделю (дробная, округляется вниз), не больше +2. */
  addSetsPerWeek?: number;
}

export interface Rule {
  type: ProgressionType;
  params: RuleParams;
}

export interface Prescription {
  sets: number;
  repsMin: number;
  repsMax: number;
  intensityType: 'weight' | 'percent_1rm' | 'rpe' | 'rir';
  intensityValue: number | null;
}

export interface PastSet {
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
}

export interface Suggestion {
  sets: number;
  reps: number;
  weightKg: number | null;
  deload: boolean;
  /** Короткое объяснение для пользователя. */
  note: string;
}

export interface SuggestContext {
  rule: Rule;
  prescription: Prescription;
  /** Прошлые тренировки с этим упражнением, новые первыми; только выполненные рабочие подходы. */
  history: PastSet[][];
  trackingType: string;
  equipment: string;
  /** Номер недели программы с 1. */
  week: number;
  /** Тренировочный максимум (для процентных программ). */
  trainingMaxKg?: number | null;
}

/** Шаг веса по оборудованию: блины 2,5 кг, гантели 2 кг и т.д. */
export function plateStep(equipment: string): number {
  switch (equipment) {
    case 'barbell':
    case 'smith':
    case 'trap_bar':
    case 'ez_bar':
    case 'machine':
    case 'cable':
      return 2.5;
    case 'dumbbell':
    case 'kettlebell':
      return 2;
    default:
      return 0.5;
  }
}

const kg = (v: number) => `${formatNumber(v, 2)} кг`;

function topWeight(sets: PastSet[]): number | null {
  const ws = sets.map((s) => s.weightKg ?? 0).filter((w) => w > 0);
  return ws.length ? Math.max(...ws) : null;
}

/** Все предписанные подходы выполнены, и в каждом ≥ target повторов. */
function hit(sets: PastSet[], need: number, target: number): boolean {
  return sets.length >= need && sets.slice(0, need).every((s) => (s.reps ?? 0) >= target);
}

/**
 * Повышение веса с ограничителем безопасности (+10% максимум).
 * Округляем по шагу блинов ВНИЗ, чтобы округление не вывело за предел.
 * Если у лёгкого веса 10% меньше самого маленького шага (пустой гриф 20 кг → +2,5),
 * разрешаем ровно один минимальный шаг — иначе прогресс на малых весах невозможен.
 */
function safeUp(prev: number, next: number, plate: number): number {
  const capped = clampLoadIncrease(prev, next);
  const down = Math.floor(capped / plate + 1e-9) * plate;
  return Math.round((down > prev ? down : prev + plate) * 100) / 100;
}

export function suggest(ctx: SuggestContext): Suggestion {
  const { rule, prescription: p, history, equipment, week } = ctx;
  const plate = plateStep(equipment);
  const step = rule.params.stepKg ?? plate;
  const deload = Boolean(rule.params.deloadWeeks?.includes(week));
  const extraSets = rule.params.addSetsPerWeek ? Math.min(2, Math.floor((week - 1) * rule.params.addSetsPerWeek)) : 0;
  let sets = p.sets + (deload ? 0 : extraSets);
  if (deload) sets = Math.max(1, Math.ceil(p.sets / 2));
  const last = history[0] ?? [];
  const lastTop = topWeight(last);
  const bodyweight = ctx.trackingType !== 'weight_reps';

  const finish = (s: Omit<Suggestion, 'deload' | 'sets'> & { sets?: number }): Suggestion => {
    if (!deload) return { sets: s.sets ?? sets, deload, reps: s.reps, weightKg: s.weightKg, note: s.note };
    const w = s.weightKg !== null && s.weightKg > 0 ? roundToPlate(s.weightKg * 0.85, plate) : s.weightKg;
    return { sets, deload, reps: s.reps, weightKg: w, note: `Разгрузочная неделя: меньше подходов и −15% веса — восстановление перед новым циклом. ${s.note}` };
  };

  // Упражнения без веса (подтягивания, планка): прогрессия по повторам/времени
  if (bodyweight) {
    const best = Math.max(0, ...last.map((s) => s.reps ?? 0));
    if (!best) return finish({ reps: p.repsMin, weightKg: null, note: `Начните с ${p.repsMin}, цель — дойти до ${p.repsMax} в каждом подходе.` });
    if (hit(last, p.sets, p.repsMax)) {
      return finish({ reps: p.repsMax, weightKg: null, note: `В прошлый раз все подходы по ${p.repsMax} — пора усложнить вариант упражнения или добавить отягощение.` });
    }
    const target = Math.min(p.repsMax, best + 1);
    return finish({ reps: target, weightKg: null, note: `Прошлый раз лучший подход — ${best}. Цель: ${target}.` });
  }

  switch (rule.type) {
    case 'percent_wave': {
      const weeks = rule.params.weeks ?? [];
      const [pct, reps] = weeks[Math.min(week, weeks.length) - 1] ?? [70, p.repsMin];
      let tm = ctx.trainingMaxKg ?? null;
      let source = 'тренировочного максимума';
      if (!tm) {
        const e1 = Math.max(0, ...history.flat().map((s) => estimate1RM(s.weightKg ?? 0, s.reps ?? 0) ?? 0));
        if (e1 > 0) {
          tm = e1 * 0.9;
          source = 'оценки по вашим подходам';
        }
      }
      if (!tm) return { sets, deload, reps, weightKg: null, note: `${pct}% от тренировочного максимума × ${reps}. Укажите максимум в настройках программы.` };
      const w = roundToPlate((tm * pct) / 100, plate);
      return { sets, deload, reps, weightKg: w, note: `Неделя ${week}: ${pct}% от ${source} (${kg(Math.round(tm))}) × ${reps}.` };
    }

    case 'linear': {
      const target = p.repsMin;
      if (lastTop === null) return finish({ reps: target, weightKg: null, note: `Подберите вес, с которым ${p.sets}×${target} даётся с запасом 2–3 повтора.` });
      if (hit(last, p.sets, target)) {
        const next = safeUp(lastTop, lastTop + step, plate);
        return finish({ reps: target, weightKg: next, note: `Прошлый раз ${p.sets}×${target} с ${kg(lastTop)} выполнено → +${kg(next - lastTop)}.` });
      }
      const failLimit = rule.params.failLimit ?? 2;
      let fails = 0;
      for (const s of history) {
        if (topWeight(s) === lastTop && !hit(s, p.sets, target)) fails++;
        else break;
      }
      if (fails >= failLimit) {
        const w = roundToPlate(lastTop * (1 - (rule.params.deloadPct ?? 10) / 100), plate);
        return finish({ reps: target, weightKg: w, note: `${fails} тренировки подряд не удалось выполнить ${p.sets}×${target} с ${kg(lastTop)} → снижение до ${kg(w)} и снова вверх.` });
      }
      return finish({ reps: target, weightKg: lastTop, note: `Прошлый раз не все подходы по ${target}. Повторите ${kg(lastTop)}.` });
    }

    case 'double': {
      if (lastTop === null) return finish({ reps: p.repsMin, weightKg: null, note: `Подберите вес на ${p.repsMin}–${p.repsMax} повторов с запасом 1–2.` });
      const atTop = last.filter((s) => (s.weightKg ?? 0) === lastTop);
      if (hit(atTop, p.sets, p.repsMax)) {
        const next = safeUp(lastTop, lastTop + step, plate);
        return finish({ reps: p.repsMin, weightKg: next, note: `Все подходы на ${p.repsMax} повторов → +${kg(next - lastTop)}, начинаем снова с ${p.repsMin}.` });
      }
      const minReps = Math.min(...atTop.map((s) => s.reps ?? 0));
      const target = Math.min(p.repsMax, Math.max(p.repsMin, minReps + 1));
      return finish({ reps: target, weightKg: lastTop, note: `Тот же вес ${kg(lastTop)}, добавьте повтор: цель ${target} в каждом подходе (до ${p.repsMax}).` });
    }

    case 'rpe': {
      const targetRpe = p.intensityType === 'rpe' && p.intensityValue ? p.intensityValue : (rule.params.targetRpe ?? 8);
      if (lastTop === null) return finish({ reps: p.repsMin, weightKg: null, note: `Подберите вес на ${p.repsMin}–${p.repsMax} повторов с тяжестью RPE ${formatNumber(targetRpe, 1)} (≈${10 - targetRpe} в запасе).` });
      const rpes = last.map((s) => s.rpe).filter((r): r is number => r !== null);
      if (!rpes.length) return finish({ reps: p.repsMin, weightKg: lastTop, note: `Отмечайте RPE подходов — тогда вес будет подстраиваться. Пока повторите ${kg(lastTop)}.` });
      const lastRpe = rpes.reduce((a, b) => a + b, 0) / rpes.length;
      const pct = (targetRpe - lastRpe) * (rule.params.adjustPctPerRpe ?? 3);
      const raw = lastTop * (1 + Math.max(-10, Math.min(10, pct)) / 100);
      const next = raw > lastTop ? safeUp(lastTop, raw, plate) : roundToPlate(raw, plate);
      const dir = next > lastTop ? 'легче цели → вес выше' : next < lastTop ? 'тяжелее цели → вес ниже' : 'в цели → вес тот же';
      return finish({ reps: p.repsMin, weightKg: next, note: `Прошлый раз RPE ${formatNumber(lastRpe, 1)} при цели ${formatNumber(targetRpe, 1)}: ${dir} (${kg(next)}).` });
    }
  }
}
