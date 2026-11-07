import type { EventBus } from '../events/bus';
import type { FitDB } from './database';
import { TABLE_NAMES } from './tables';

/**
 * Атомарная операция над несколькими таблицами: либо сохраняется всё, либо ничего.
 * Репозитории внутри fn присоединяются к общей транзакции.
 * События придерживаются и доставляются подписчикам только после успешной фиксации.
 *
 * Внутри fn можно ждать только операции с БД (правило IndexedDB):
 * сетевые запросы и таймеры внутри транзакции её закроют.
 */
export async function atomic<T>(db: FitDB, bus: EventBus, fn: () => Promise<T>): Promise<T> {
  bus.hold();
  let committed = false;
  try {
    const result = await db.transaction(
      'rw',
      TABLE_NAMES.map((n) => db.table(n)),
      fn,
    );
    committed = true;
    return result;
  } finally {
    await bus.release(committed);
  }
}
