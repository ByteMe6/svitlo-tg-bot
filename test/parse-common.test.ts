import { describe, expect, it } from 'vitest';
import {
  allRanges,
  findDate,
  findUpdatedAt,
  firstRange,
  parseQueueLines,
  scheduleLines,
} from '../src/sources/parse-common.js';

const TODAY = '2026-12-14';

describe('firstRange / allRanges', () => {
  it('дефіси: – — - з довільними пробілами', () => {
    expect(firstRange('05:30–10:30')).toEqual({ start: '05:30', end: '10:30' });
    expect(firstRange('05:30 – 10:30')).toEqual({ start: '05:30', end: '10:30' });
    expect(firstRange('05:30-10:30')).toEqual({ start: '05:30', end: '10:30' });
    expect(firstRange('05:30 — 10:30')).toEqual({ start: '05:30', end: '10:30' });
    expect(firstRange('з 05:30 до 10:30')).toEqual({ start: '05:30', end: '10:30' });
  });

  it('24:00 як кінець — валідний', () => {
    expect(firstRange('19:30–24:00')).toEqual({ start: '19:30', end: '24:00' });
    expect(firstRange('24:00–25:00')).toBeNull();
    expect(firstRange('10:30–05:30')).toBeNull(); // навпаки — не ГПВ
  });

  it('кілька інтервалів через кому', () => {
    expect(allRanges('1.1: 00:00 – 00:30, 07:30 – 12:00, 16:00 – 21:00')).toEqual([
      { start: '00:00', end: '00:30' },
      { start: '07:30', end: '12:00' },
      { start: '16:00', end: '21:00' },
    ]);
  });
});

describe('parseQueueLines', () => {
  it('формат 1: кожен рядок — черга', () => {
    const ranges = parseQueueLines([
      '1.1: 05:30–10:30, 14:30–19:30',
      '1.2: 00:00–02:30',
    ]);
    expect(ranges['1.1']).toHaveLength(2);
    expect(ranges['1.2']).toHaveLength(1);
  });

  it('формат 2: «Черга X.Y» + рядки «з … до …»', () => {
    const ranges = parseQueueLines([
      '⚡ Черга 1.1',
      'з 04:00 до 09:00',
      'з 13:00 до 18:00',
      '',
      '⚡ Черга 1.2',
      'з 00:00 до 02:30',
      '05:30 – 08:30',
    ]);
    expect(ranges['1.1']).toEqual([
      { start: '04:00', end: '09:00' },
      { start: '13:00', end: '18:00' },
    ]);
    expect(ranges['1.2']).toEqual([
      { start: '00:00', end: '02:30' },
      { start: '05:30', end: '08:30' },
    ]);
  });

  it('невідомі черги (7.1) ігноруються', () => {
    const ranges = parseQueueLines(['7.1: 05:30–10:30']);
    expect(Object.keys(ranges)).toHaveLength(0);
  });
});

describe('findDate', () => {
  it('формати з ТЗ §3.2', () => {
    expect(findDate('Графік на 13.12.2026', TODAY)).toBe('2026-12-13');
    expect(findDate('13 грудня по Запорізькій області', TODAY)).toBe('2026-12-13');
    expect(findDate('ГПВ НА 13 ГРУДНЯ ПО ЗАПОРІЗЬКІЙ ОБЛАСТІ', TODAY)).toBe('2026-12-13');
    expect(findDate('завтра, 13 грудня діятимуть ГПВ', TODAY)).toBe('2026-12-13');
    expect(findDate('13.12 по області', TODAY)).toBe('2026-12-13');
  });

  it('«1.1» (номер черги) не приймається за дату', () => {
    expect(findDate('1.1: 05:30–10:30', TODAY)).toBeNull();
    expect(findDate('Черга 1.1', TODAY)).toBeNull();
  });

  it('місяць без року — рік поточного року', () => {
    expect(findDate('графік на 20 грудня', TODAY)).toBe('2026-12-20');
  });

  it('без дати — null', () => {
    expect(findDate('ГПВ на найближчу добу', TODAY)).toBeNull();
  });
});

describe('findUpdatedAt / scheduleLines', () => {
  it('«оновлено HH:MM»', () => {
    expect(findUpdatedAt('ОНОВЛЕНО ГПВ НА 14 ГРУДНЯ (оновлено 00:49)')).toBe('00:49');
    expect(findUpdatedAt('ГПВ НА 14 ГРУДНЯ')).toBeNull();
  });

  it('ГОП і прогноз відфільтровані', () => {
    const lines = scheduleLines(
      [
        '1.1: 05:30–10:30',
        'Також з 00:00 до 24:00 діятимуть графіки обмеження потужності (ГОП).',
        'За прогнозом НЕК “Укренерго” для промисловості та бізнесу — ГОП.',
        '',
        '6.2: 19:30–24:00',
      ].join('\n'),
    );
    expect(lines).toEqual(['1.1: 05:30–10:30', '6.2: 19:30–24:00']);
  });
});
