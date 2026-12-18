// Етап 8: гістограма вимкнень по годинах (ТЗ §11.1 «Завтра» без графіка).
import { describe, it, expect } from 'vitest';
import { hourHistogram, hourLabel } from '../src/api/stats.js';
import type { HistoryDay } from '../src/storage/schedules.js';

describe('hourHistogram', () => {
  it('порожня історія → нулі', () => {
    const h = hourHistogram([]);
    expect(h.hours).toHaveLength(24);
    expect(h.hours.every((x) => x === 0)).toBe(true);
    expect(h.days).toBe(0);
    expect(h.topStartHour).toBeNull();
  });

  it('інтервал 08:00–12:00 перекриває години 8..11', () => {
    const history: HistoryDay[] = [
      { date: '2026-12-01', ranges: { '5.2': [{ start: '08:00', end: '12:00' }] } },
    ];
    const h = hourHistogram(history);
    expect(h.hours[8]).toBe(1);
    expect(h.hours[11]).toBe(1);
    expect(h.hours[7]).toBe(0);
    expect(h.hours[12]).toBe(0);
    expect(h.topStartHour).toBe(8);
    expect(h.days).toBe(1);
  });

  it('кінець 24:00 включає годину 23', () => {
    const history: HistoryDay[] = [
      { date: '2026-12-01', ranges: { '1.1': [{ start: '20:30', end: '24:00' }] } },
    ];
    const h = hourHistogram(history);
    expect(h.hours[20]).toBe(1);
    expect(h.hours[23]).toBe(1);
    expect(h.hours[19]).toBe(0);
  });

  it('кілька днів: година рахується раз на день, а не раз на інтервал', () => {
    const history: HistoryDay[] = [
      {
        date: '2026-12-01',
        ranges: { '5.2': [{ start: '08:00', end: '09:00' }, { start: '08:30', end: '10:00' }] },
      },
      { date: '2026-12-02', ranges: { '5.2': [{ start: '08:00', end: '09:00' }] } },
    ];
    const h = hourHistogram(history);
    expect(h.hours[8]).toBe(2); // два різних дні
    expect(h.days).toBe(2);
    expect(h.topStartHour).toBe(8);
  });

  it('фільтр за чергами: інші черги ігноруються', () => {
    const history: HistoryDay[] = [
      {
        date: '2026-12-01',
        ranges: {
          '5.2': [{ start: '08:00', end: '09:00' }],
          '1.1': [{ start: '18:00', end: '19:00' }],
        },
      },
    ];
    const h = hourHistogram(history, ['5.2']);
    expect(h.hours[8]).toBe(1);
    expect(h.hours[18]).toBe(0);
  });

  it('порожні масиви інтервалів = світло весь день (нулі)', () => {
    const history: HistoryDay[] = [
      { date: '2026-12-01', ranges: { '5.2': [] } },
    ];
    const h = hourHistogram(history);
    expect(h.hours.every((x) => x === 0)).toBe(true);
    expect(h.days).toBe(1);
  });
});

describe('hourLabel', () => {
  it('формує HH:00', () => {
    expect(hourLabel(8)).toBe('08:00');
    expect(hourLabel(23)).toBe('23:00');
  });
});
