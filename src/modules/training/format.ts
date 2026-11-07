import type { WorkoutSet } from '@/core/db/schemas';
import { formatNumber } from '@/core/calc/units';
import { formatDuration } from './labels';

/** Короткая запись подхода: «80×8», «12 повт.», «1:00», «5 км · 30:00». */
export function formatSet(s: Pick<WorkoutSet, 'weightKg' | 'reps' | 'durationSec' | 'distanceM'>, tracking: string): string {
  switch (tracking) {
    case 'weight_reps':
      return `${formatNumber(s.weightKg ?? 0, 2)}×${s.reps ?? 0}`;
    case 'reps':
      return `${s.reps ?? 0} повт.`;
    case 'time':
      return `${s.weightKg ? `${formatNumber(s.weightKg, 2)} кг · ` : ''}${formatDuration(s.durationSec ?? 0)}`;
    default:
      return [s.distanceM ? `${formatNumber(s.distanceM / 1000, 2)} км` : null, s.durationSec ? formatDuration(s.durationSec) : null].filter(Boolean).join(' · ');
  }
}

export function formatSets(sets: Pick<WorkoutSet, 'weightKg' | 'reps' | 'durationSec' | 'distanceM'>[], tracking: string): string {
  return sets.map((s) => formatSet(s, tracking)).join(' · ');
}
