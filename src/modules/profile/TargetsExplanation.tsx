import { formatNumber } from '@/core/calc/units';
import { ACTIVITY_LABEL, GOAL_LABEL, formatRate } from './labels';
import type { TargetExplanation } from './targets';
import { weeklyAverageKcal } from './targets';

/** Пошаговое объяснение нормы — «почему именно такие цифры». */
export function TargetsExplanation({
  explanation,
  kcal,
  proteinG,
  fatG,
  carbsG,
  trainingDaysPerWeek,
  manual,
}: {
  explanation: Record<string, unknown>;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  trainingDaysPerWeek: number;
  manual?: boolean;
}) {
  const e = explanation as unknown as TargetExplanation & { autoKcal?: number; adaptive?: boolean; formulaTdee?: number };
  const n = (v: number, d = 0) => formatNumber(v, d);
  const sexTerm = e.sex === 'male' ? '+ 5' : '− 161';
  const rateChanged = e.requestedRatePct !== null && Math.abs(e.requestedRatePct - e.appliedRatePct) > 0.01;

  return (
    <ol className="explain" data-testid="targets-explanation">
      {manual && (
        <li className="explain-note">
          Норма задана вручную. Автоматический расчёт дал бы {n(e.autoKcal ?? 0)} ккал — ниже показано, как он
          получается.
        </li>
      )}
      {e.adaptive && (
        <li className="explain-note" data-testid="adaptive-note">
          Расход уточнён по вашим реальным данным (питание и динамика веса): {n(e.tdee)} ккал вместо {n(e.formulaTdee ?? e.tdee)} по формуле. Шаги ниже — как это сочетается с целью.
        </li>
      )}
      <li>
        <strong>Базовый обмен — {n(e.bmr)} ккал.</strong> Столько организм тратит в полном покое. Формула Миффлина — Сан
        Жеора: 10 × {n(e.weightKg, 1)} кг + 6,25 × {n(e.heightCm)} см − 5 × {e.age} лет {sexTerm}.
        <span className="muted">
          {' '}
          Вес: {e.weightSource === 'trend' ? 'сглаженный тренд по взвешиваниям' : 'последний замер'}.
        </span>
      </li>
      <li>
        <strong>Расход без тренировок — {n(e.tdee)} ккал{e.adaptive ? ' (по данным)' : ''}.</strong> Базовый обмен × {n(e.activityFactor, 2)} (
        {ACTIVITY_LABEL[e.activityLevel].toLowerCase()} образ жизни). Тренировки сюда не входят — они учитываются отдельно,
        чтобы не считать нагрузку дважды.
      </li>
      <li>
        <strong>
          Цель «{GOAL_LABEL[e.goalType]}» — {e.goalKcalDelta === 0 ? 'без поправки' : `${e.goalKcalDelta > 0 ? '+' : '−'}${n(Math.abs(e.goalKcalDelta))} ккал`}.
        </strong>{' '}
        Темп: {formatRate(e.appliedRatePct)}. 1 кг массы тела ≈ 7700 ккал.
        {rateChanged && <span className="muted"> Запрошенный темп ({formatRate(e.requestedRatePct)}) скорректирован.</span>}
      </li>
      {e.adjustments.length > 0 && (
        <li className="explain-warn">
          <strong>Сработали ограничители безопасности:</strong>
          <ul>
            {e.adjustments.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </li>
      )}
      <li>
        <strong>Итого: {n(kcal)} ккал в день отдыха.</strong> Безопасный минимум для вас — {n(e.minKcal)} ккал.
      </li>
      <li>
        <strong>Белки, жиры, углеводы.</strong> Белок {n(e.proteinPerKg, 1)} г на кг веса → {n(proteinG)} г. Жиры — не меньше{' '}
        {n(e.fatMinPerKg, 1)} г/кг или 25% калорий → {n(fatG)} г. Углеводы — оставшиеся калории → {n(carbsG)} г.
      </li>
      <li>
        <strong>Тренировочный день: +{n(e.trainingDayKcalDelta)} ккал</strong> (за счёт углеводов: +
        {n(Math.round(e.trainingDayKcalDelta / 4))} г). Это ≈ 3,5 ккал на кг веса за час силовой тренировки. Начисляется от 3 рабочих подходов за день или за кардио от 20 минут. При{' '}
        {trainingDaysPerWeek} тренировках в неделю средняя норма —{' '}
        {n(weeklyAverageKcal(kcal, e.trainingDayKcalDelta, trainingDaysPerWeek))} ккал/день.
      </li>
      {e.isMinor && (
        <li className="explain-warn">
          До 18 лет организм растёт: дефицит калорий не назначается, норма равна расходу. Для похудения — больше движения и
          качество питания, а не урезание калорий.
        </li>
      )}
      <li className="muted small">
        Это ориентир, а не медицинская рекомендация. Через 2–3 недели система уточнит расход по реальной динамике веса.
      </li>
    </ol>
  );
}
