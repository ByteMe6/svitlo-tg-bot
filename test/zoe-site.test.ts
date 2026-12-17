import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSiteHtml } from '../src/sources/zoe-site.js';

const TODAY = '2026-12-14';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8');
}

describe('zoe_site парсер', () => {
  it('нова верстка: сьогодні + завтра, ГОП ігнорується', () => {
    const schedules = parseSiteHtml(fixture('site-current.html'), TODAY);
    expect(schedules).toHaveLength(2);

    const [today, tomorrow] = schedules;
    expect(today?.date).toBe('2026-12-14');
    expect(today?.source).toBe('zoe_site');
    expect(today?.updatedAt).toBe('00:49');
    // 12 підчерг, перша — як у фікстурі
    expect(today?.ranges['1.1']).toEqual([
      { start: '00:00', end: '00:30' },
      { start: '07:30', end: '12:00' },
      { start: '16:00', end: '21:00' },
    ]);
    expect(today?.ranges['6.2']).toEqual([
      { start: '05:30', end: '06:30' },
      { start: '10:30', end: '15:30' },
      { start: '19:30', end: '24:00' },
    ]);
    expect(Object.keys(today?.ranges ?? {})).toHaveLength(12);

    // завтра — стаття нижче, без «оновлено»
    expect(tomorrow?.date).toBe('2026-12-15');
    expect(tomorrow?.updatedAt).toBeNull();
    expect(tomorrow?.ranges['1.1']).toEqual([
      { start: '04:00', end: '09:00' },
      { start: '13:00', end: '18:00' },
      { start: '22:00', end: '24:00' },
    ]);

    // стаття за 13 грудня (поза вікном) — не потрапила
    expect(schedules.some((s) => s.date === '2026-12-13')).toBe(false);
  });

  it('стара верстка: «Черга X.Y» окремими <p>, дефіс без пробілів', () => {
    const schedules = parseSiteHtml(fixture('site-legacy.html'), TODAY);
    expect(schedules).toHaveLength(1);
    const s = schedules[0];
    expect(s?.date).toBe(TODAY); // «14.12.2026»
    expect(s?.updatedAt).toBeNull();
    expect(s?.ranges['1.1']).toEqual([
      { start: '05:30', end: '10:30' },
      { start: '14:30', end: '19:30' },
    ]);
    expect(s?.ranges['1.2']).toHaveLength(2);
    expect(s?.ranges['6.2']).toEqual([{ start: '19:30', end: '24:00' }]);
    // ГОП-рядок не створив хибну чергу
    expect(Object.keys(s?.ranges ?? {})).toEqual(['1.1', '1.2', '6.2']);
  });

  it('день без відключень / заглушка: порожній результат', () => {
    const schedules = parseSiteHtml(fixture('site-noschedule.html'), TODAY);
    expect(schedules).toEqual([]);
  });
});
