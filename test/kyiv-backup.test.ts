// Резервне джерело Києва (outage-data-ua/kyiv.json): розбір погодинного
// знімка у наш формат DaySchedule (інтервали, сусідні години склеюються).

import { describe, expect, it } from 'vitest';
import { parseKyivBackup } from '../src/sources/kyiv-backup.js';

const tz: Record<string, [string, string, string]> = {};
for (let h = 0; h < 24; h++) {
  const a = String(h).padStart(2, '0');
  const b = String(h + 1).padStart(2, '0');
  tz[String(h + 1)] = [`${a}-${b}`, `${a}:00`, `${b}:00`];
}

function fixture(hours: Record<string, string>) {
  return {
    fact: {
      today: 1797976800,
      update: '23.12.2026 06:46',
      data: { '1797976800': { 'GPV4.1': hours, 'GPV1.1': { '1': 'yes' } } },
    },
    preset: { time_zone: tz },
    lastUpdated: '2026-12-23T06:15:57.118Z',
  };
}

describe('parseKyivBackup', () => {
  it('склеює сусідні години, half-слоти first/second, ігнорує maybe', () => {
    const hours: Record<string, string> = {};
    for (let i = 1; i <= 24; i++) hours[String(i)] = 'yes';
    hours['2'] = 'no';
    hours['3'] = 'no';
    hours['4'] = 'first';
    hours['5'] = 'second';
    hours['6'] = 'no';
    hours['12'] = 'maybe';
    hours['13'] = 'mfirst';
    const days = parseKyivBackup(fixture(hours), '2026-12-23');
    expect(days).toHaveLength(1);
    const d = days[0]!;
    expect(d.date).toBe('2026-12-23');
    expect(d.updatedAt).toBe('06:46');
    expect(d.source).toBe('kyiv_yasno');
    // 01:00–03:00 no + 03:00–03:30 first → 01:00–03:30
    // 04:30–05:00 second + 05:00–06:00 no → 04:30–06:00
    expect(d.ranges['4.1']).toEqual([
      { start: '01:00', end: '03:30' },
      { start: '04:30', end: '06:00' },
    ]);
    expect(d.ranges['1.1']).toEqual([]);
  });

  it('мережу переносить через північ коректно (00:00/24:00)', () => {
    const hours: Record<string, string> = {};
    for (let i = 1; i <= 24; i++) hours[String(i)] = 'yes';
    hours['1'] = 'no';
    hours['24'] = 'second';
    const d = parseKyivBackup(fixture(hours), '2026-12-23')[0]!;
    // 00:00–01:00 і 23:30–24:00 окремо, без склейки між ними
    expect(d.ranges['4.1']).toEqual([
      { start: '00:00', end: '01:00' },
      { start: '23:30', end: '24:00' },
    ]);
  });

  it('бере лише сьогодні/завтра й кидає на порожньому payload', () => {
    const days = parseKyivBackup(fixture({}), '2026-12-24');
    expect(days).toHaveLength(0);
    expect(() => parseKyivBackup({}, '2026-12-23')).toThrow();
  });
});
