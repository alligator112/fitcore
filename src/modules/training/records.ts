/**
 * Личные рекорды — производные данные. Считаются заново из всей истории упражнения,
 * поэтому правка или удаление старой тренировки всегда даёт корректный результат.
 */
import { estimate1RM, isWorkingSet, volumeKg, type SetLike } from '@/core/calc/strength';

export type RecordType = 'e1rm' | 'max_weight' | 'max_reps' | 'max_volume_session';

export interface SessionSets {
  sessionId: string;
  achievedAt: string; // время тренировки
  sets: (SetLike & { id: string })[];
}

export interface RecordPoint {
  recordType: RecordType;
  value: number;
  achievedAt: string;
  sessionId: string;
  workoutSetId: string | null;
}

/**
 * Хронология рекордов: точка добавляется, только когда показатель превышен.
 * Первая тренировка тоже даёт рекорд (точку отсчёта).
 * trackingType определяет, какие показатели имеют смысл.
 */
export function recordTimeline(sessions: SessionSets[], trackingType: string): RecordPoint[] {
  const ordered = [...sessions].sort((a, b) => a.achievedAt.localeCompare(b.achievedAt));
  const best: Partial<Record<RecordType, number>> = {};
  const out: RecordPoint[] = [];
  const push = (recordType: RecordType, value: number, s: SessionSets, setId: string | null) => {
    if (!(value > 0)) return;
    if (best[recordType] !== undefined && value <= best[recordType]!) return;
    best[recordType] = value;
    out.push({ recordType, value: Math.round(value * 10) / 10, achievedAt: s.achievedAt, sessionId: s.sessionId, workoutSetId: setId });
  };

  for (const s of ordered) {
    const working = s.sets.filter(isWorkingSet);
    if (!working.length) continue;
    if (trackingType === 'weight_reps') {
      let e1: { v: number; id: string } | null = null;
      let maxW: { v: number; id: string } | null = null;
      for (const set of working) {
        const est = estimate1RM(set.weightKg ?? 0, set.reps ?? 0);
        if (est !== null && (!e1 || est > e1.v)) e1 = { v: est, id: set.id };
        const w = set.weightKg ?? 0;
        if ((set.reps ?? 0) >= 1 && w > 0 && (!maxW || w > maxW.v)) maxW = { v: w, id: set.id };
      }
      if (e1) push('e1rm', e1.v, s, e1.id);
      if (maxW) push('max_weight', maxW.v, s, maxW.id);
      push('max_volume_session', volumeKg(working), s, null);
    } else if (trackingType === 'reps') {
      let maxR: { v: number; id: string } | null = null;
      for (const set of working) if ((set.reps ?? 0) > (maxR?.v ?? 0)) maxR = { v: set.reps!, id: set.id };
      if (maxR) push('max_reps', maxR.v, s, maxR.id);
    }
  }
  return out;
}

/** Текущие (лучшие) значения по каждому типу рекорда. */
export function currentRecords(timeline: RecordPoint[]): Partial<Record<RecordType, RecordPoint>> {
  const cur: Partial<Record<RecordType, RecordPoint>> = {};
  for (const p of timeline) cur[p.recordType] = p;
  return cur;
}
