import { nowIso, toLocalDate } from '../time/dates';
import type { DomainEvent, DomainEventMap, DomainEventType } from './types';

type Handler<T extends DomainEventType> = (event: DomainEvent<T>) => void | Promise<void>;
type AnyHandler = (event: DomainEvent) => void | Promise<void>;

export interface PublishResult {
  delivered: number;
  failed: number;
}

/**
 * Шина событий. Подписчики изолированы: ошибка одного не мешает остальным.
 */
export class EventBus {
  private handlers = new Map<DomainEventType, Set<AnyHandler>>();
  private wildcard = new Set<AnyHandler>();
  private onError: (err: unknown, event: DomainEvent) => void;

  constructor(onError?: (err: unknown, event: DomainEvent) => void) {
    this.onError = onError ?? ((err, event) => console.error(`[EventBus] ошибка подписчика ${event.type}`, err));
  }

  /** Подписка на событие. Возвращает функцию отписки. */
  on<T extends DomainEventType>(type: T, handler: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as AnyHandler);
    return () => set!.delete(handler as AnyHandler);
  }

  /** Подписка на все события (журнал, отладка). */
  onAny(handler: AnyHandler): () => void {
    this.wildcard.add(handler);
    return () => this.wildcard.delete(handler);
  }

  async publish<T extends DomainEventType>(
    type: T,
    payload: DomainEventMap[T],
    opts: { userId?: string | null; occurredAt?: string; localDate?: string } = {},
  ): Promise<PublishResult> {
    const occurredAt = opts.occurredAt ?? nowIso();
    const event: DomainEvent<T> = {
      type,
      payload,
      userId: opts.userId ?? null,
      occurredAt,
      localDate: opts.localDate ?? toLocalDate(occurredAt),
    };
    const targets = [...(this.handlers.get(type) ?? []), ...this.wildcard];
    const results = await Promise.allSettled(targets.map(async (h) => h(event as DomainEvent)));
    let failed = 0;
    for (const r of results) {
      if (r.status === 'rejected') {
        failed++;
        this.onError(r.reason, event as DomainEvent);
      }
    }
    return { delivered: results.length - failed, failed };
  }

  clear(): void {
    this.handlers.clear();
    this.wildcard.clear();
  }
}

/** Единая шина приложения. */
export const bus = new EventBus();
