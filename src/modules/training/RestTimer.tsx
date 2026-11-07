import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { formatDuration } from './labels';

const KEY = 'fitcore.restTimer';
const DEFAULT_REST = 90;

interface TimerState {
  endAt: number | null;
  total: number;
}

interface RestTimerApi {
  remaining: number | null;
  total: number;
  start: (seconds?: number) => void;
  add: (seconds: number) => void;
  stop: () => void;
}

const Ctx = createContext<RestTimerApi | null>(null);

function load(): TimerState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as TimerState;
      if (v.endAt && v.endAt > Date.now()) return v;
    }
  } catch {
    /* хранилище недоступно — таймер просто не переживёт перезагрузку */
  }
  return { endAt: null, total: DEFAULT_REST };
}

function save(v: TimerState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/** Короткий сигнал по окончании отдыха (если браузер разрешает звук). */
function beep() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    osc.onended = () => void ctx.close();
  } catch {
    /* звук недоступен */
  }
}

export function RestTimerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<TimerState>(load);
  const [now, setNow] = useState(Date.now());
  const fired = useRef(false);

  useEffect(() => {
    if (!state.endAt) return;
    fired.current = false;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [state.endAt]);

  const remaining = state.endAt ? Math.max(0, Math.ceil((state.endAt - now) / 1000)) : null;

  useEffect(() => {
    if (remaining === 0 && !fired.current) {
      fired.current = true;
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {
        /* нет вибрации */
      }
      beep();
      const t = setTimeout(() => setState((s) => ({ ...s, endAt: null })), 2500);
      return () => clearTimeout(t);
    }
  }, [remaining]);

  useEffect(() => save(state), [state]);

  const start = useCallback((seconds = DEFAULT_REST) => {
    setNow(Date.now());
    setState({ endAt: Date.now() + seconds * 1000, total: seconds });
  }, []);
  const add = useCallback((seconds: number) => {
    setState((s) => (s.endAt ? { endAt: Math.max(Date.now() + 1000, s.endAt + seconds * 1000), total: Math.max(1, s.total + seconds) } : s));
  }, []);
  const stop = useCallback(() => setState((s) => ({ ...s, endAt: null })), []);

  return <Ctx.Provider value={{ remaining, total: state.total, start, add, stop }}>{children}</Ctx.Provider>;
}

export function useRestTimer(): RestTimerApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRestTimer вне RestTimerProvider');
  return v;
}

/** Плавающая панель отдыха — видна в любом разделе, пока идёт отсчёт. */
export function RestTimerBar() {
  const { remaining, total, add, stop } = useRestTimer();
  if (remaining === null) return null;
  const done = remaining === 0;
  return (
    <div className={`rest-bar ${done ? 'done' : ''}`} role="timer" aria-live={done ? 'assertive' : 'off'} aria-label="Таймер отдыха">
      <div className="rest-progress" style={{ width: `${total ? (remaining / total) * 100 : 0}%` }} />
      <span className="rest-label">{done ? 'Отдых окончен' : 'Отдых'}</span>
      <strong className="rest-time" data-testid="rest-time">
        {formatDuration(remaining)}
      </strong>
      {!done && (
        <>
          <button type="button" onClick={() => add(-15)} aria-label="Минус 15 секунд">
            −15
          </button>
          <button type="button" onClick={() => add(15)} aria-label="Плюс 15 секунд">
            +15
          </button>
        </>
      )}
      <button type="button" onClick={stop} aria-label="Закрыть таймер">
        ✕
      </button>
    </div>
  );
}
