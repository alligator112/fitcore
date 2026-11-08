import { useEffect, useState, useSyncExternalStore } from 'react';
import Dexie from 'dexie';

/**
 * Реактивное чтение из БД.
 *
 * Почему не useLiveQuery из dexie-react-hooks: он отслеживает, какие данные прочитаны, через
 * «зону» выполнения Dexie. В наших сервисах много вложенных async-функций, и после нескольких
 * await зона теряется — экран переставал обновляться после записи (найдено на этапе 4).
 *
 * Здесь проще и надёжнее: любой зафиксированный коммит в БД (событие storagemutated, в том числе
 * из другой вкладки) перезапускает все активные запросы. Данных локально немного, запись — по
 * действию пользователя, так что это дёшево.
 */

let version = 0;
const listeners = new Set<() => void>();
let subscribed = false;
let pending: ReturnType<typeof setTimeout> | null = null;
/** Изменения, пришедшие подряд в пределах этого окна, дают одно обновление экрана. */
const COALESCE_MS = 40;

function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  Dexie.on('storagemutated', () => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      version++;
      for (const l of listeners) l();
    }, COALESCE_MS);
  });
}

function subscribe(cb: () => void) {
  ensureSubscribed();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const getVersion = () => version;

/** Номер «версии» БД: меняется после каждого коммита. */
export function useDbVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

/**
 * Выполняет запрос и перезапускает его при изменении данных или зависимостей.
 * ВАЖНО: запрос должен только читать. Запись внутри него вызывает перезапуск, тот — новую запись,
 * и экран зацикливается в «Загрузке» (найдено на этапе 7). Подготовку данных делайте в useEffect.
 * undefined — пока первый результат не получен. Пока идёт перезапрос, показывается прошлый результат.
 */
export function useDbQuery<T>(querier: () => Promise<T>, deps: unknown[]): T | undefined {
  const v = useDbVersion();
  const [state, setState] = useState<{ value: T | undefined; key: string | null }>({ value: undefined, key: null });
  const depsKey = JSON.stringify(deps);

  useEffect(() => {
    let cancelled = false;
    querier().then(
      (value) => {
        if (!cancelled) setState({ value, key: depsKey });
      },
      (err) => console.error('[useDbQuery]', err),
    );
    return () => {
      cancelled = true;
    };
    // querier меняется на каждом рендере — зависимости передаёт вызывающий
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depsKey, v]);

  // при смене зависимостей (другой день, другая тренировка) не показываем чужие данные
  return state.key === depsKey ? state.value : undefined;
}
