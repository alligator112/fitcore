import { describe, expect, it } from 'vitest';
import { addDays, ageOn, dateRange, diffDays, formatRuDate, isLocalDate, startOfWeek, toLocalDate } from './dates';

describe('dates', () => {
  it('день пользователя зависит от часового пояса', () => {
    const at = '2026-11-07T22:30:00Z';
    expect(toLocalDate(at, 'UTC')).toBe('2026-11-07');
    expect(toLocalDate(at, 'Europe/Moscow')).toBe('2026-11-08'); // 01:30 по Москве
    expect(toLocalDate(at, 'America/New_York')).toBe('2026-11-07');
  });

  it('проверяет корректность даты', () => {
    expect(isLocalDate('2026-11-07')).toBe(true);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalDate('2026-2-3')).toBe(false);
    expect(isLocalDate('мусор')).toBe(false);
  });

  it('добавляет дни через границу месяца и года', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); // високосный
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('считает разницу и диапазоны', () => {
    expect(diffDays('2026-11-01', '2026-11-07')).toBe(6);
    expect(diffDays('2026-11-07', '2026-11-01')).toBe(-6);
    expect(dateRange('2026-11-05', '2026-11-07')).toEqual(['2026-11-05', '2026-11-06', '2026-11-07']);
    expect(dateRange('2026-11-07', '2026-11-05')).toEqual([]);
  });

  it('неделя начинается с понедельника', () => {
    expect(startOfWeek('2026-11-07')).toBe('2026-11-02'); // суббота
    expect(startOfWeek('2026-11-08')).toBe('2026-11-02'); // воскресенье
    expect(startOfWeek('2026-11-02')).toBe('2026-11-02'); // понедельник
  });

  it('считает полный возраст', () => {
    expect(ageOn('2000-11-08', '2026-11-07')).toBe(25);
    expect(ageOn('2000-11-07', '2026-11-07')).toBe(26);
    expect(ageOn('2000-02-29', '2026-02-28')).toBe(25);
  });

  it('форматирует дату по-русски', () => {
    expect(formatRuDate('2026-11-07')).toBe('суббота, 7 ноября');
  });

  it('бросает ошибку на некорректной дате', () => {
    expect(() => addDays('2026-13-01', 1)).toThrow();
  });
});
