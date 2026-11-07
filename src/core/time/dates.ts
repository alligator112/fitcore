/**
 * Общая ось времени системы.
 *
 * Каждая запись хранит:
 *  - occurredAt — точный момент в UTC (ISO-строка);
 *  - localDate  — день пользователя в формате ГГГГ-ММ-ДД.
 *
 * Все модули агрегируют данные по localDate, поэтому «день» одинаков везде,
 * даже если пользователь поел в 23:50 или сменил часовой пояс.
 */

export type LocalDate = string; // 'YYYY-MM-DD'

const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isLocalDate(value: string): value is LocalDate {
  if (!LOCAL_DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** День пользователя для момента времени в заданном часовом поясе. */
export function toLocalDate(at: Date | string = new Date(), timeZone: string = defaultTimeZone()): LocalDate {
  const date = typeof at === 'string' ? new Date(at) : at;
  // en-CA форматирует как YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function nowIso(): string {
  return new Date().toISOString();
}

function parse(d: LocalDate): Date {
  if (!isLocalDate(d)) throw new Error(`Некорректная дата: ${d}`);
  return new Date(`${d}T00:00:00Z`);
}

function format(d: Date): LocalDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: LocalDate, days: number): LocalDate {
  const date = parse(d);
  date.setUTCDate(date.getUTCDate() + days);
  return format(date);
}

/** Количество дней от a до b (b − a). */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
}

/** Понедельник недели, в которую входит дата. */
export function startOfWeek(d: LocalDate): LocalDate {
  const dow = parse(d).getUTCDay(); // 0 = воскресенье
  const shift = dow === 0 ? -6 : 1 - dow;
  return addDays(d, shift);
}

/** Все даты от from до to включительно. */
export function dateRange(from: LocalDate, to: LocalDate): LocalDate[] {
  const n = diffDays(from, to);
  if (n < 0) return [];
  return Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

/** Полных лет на дату. */
export function ageOn(birthDate: LocalDate, on: LocalDate): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

const RU_WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const RU_MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/** «суббота, 7 ноября» */
export function formatRuDate(d: LocalDate): string {
  const date = parse(d);
  return `${RU_WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${RU_MONTHS_GEN[date.getUTCMonth()]}`;
}
