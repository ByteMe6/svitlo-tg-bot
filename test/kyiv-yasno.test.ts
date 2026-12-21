// Тести парсера Києва (етап 14): чисті функції на живій фікстурі API
// (test/fixtures/kyiv-planned-outages.json, знято 21.12.2026) + юніти
// перетворень. Мережі не торкаємось — HTTP-обгортки тонкі.

import { readFileSync } from 'node:fs';
import { describe, expect, it, afterEach } from 'vitest';
import {
  fetchKyivStreets,
  isoToKyivHhmm,
  kyivApiUrl,
  kyivGroupKey,
  kyivYasnoSource,
  minutesToHhmm,
  parseKyivAddressList,
  parseKyivDay,
  parseKyivGroup,
  parseKyivPlannedOutages,
  parseKyivWeekForecast,
} from '../src/sources/kyiv-yasno.js';

function fixture(name: string): unknown {
  const raw = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8');
  return JSON.parse(raw);
}

describe('minutesToHhmm', () => {
  it('хвилини → HH:MM з обрізанням меж', () => {
    expect(minutesToHhmm(0)).toBe('00:00');
    expect(minutesToHhmm(360)).toBe('06:00');
    expect(minutesToHhmm(660)).toBe('11:00');
    expect(minutesToHhmm(870)).toBe('14:30');
    expect(minutesToHhmm(1440)).toBe('24:00');
    expect(minutesToHhmm(-5)).toBe('00:00');
    expect(minutesToHhmm(2000)).toBe('24:00');
  });
});

describe('kyivGroupKey / kyivApiUrl', () => {
  it('група → ключ графіка', () => {
    expect(kyivGroupKey({ group: 1, subgroup: 1 })).toBe('1.1');
    expect(kyivGroupKey({ group: 60, subgroup: 1 })).toBe('60.1');
  });

  it('URL містить базу та параметри', () => {
    const url = kyivApiUrl('addresses/v2/streets', {
      regionId: 25,
      dsoId: 902,
      query: 'Хрещатик',
    });
    expect(url.startsWith('https://app.yasno.ua/api/blackout-service/public/shutdowns/')).toBe(true);
    expect(url).toContain('regionId=25');
    expect(url).toContain('dsoId=902');
    expect(url).toContain('query=' + encodeURIComponent('Хрещатик'));
  });
});

describe('isoToKyivHhmm', () => {
  it('UTC → Europe/Kyiv (взимку +2)', () => {
    expect(isoToKyivHhmm('2026-12-20T18:30:01+00:00')).toBe('20:30');
  });
  it('сміття → null', () => {
    expect(isoToKyivHhmm('не дата')).toBeNull();
    expect(isoToKyivHhmm(null)).toBeNull();
    expect(isoToKyivHhmm(42)).toBeNull();
  });
});

describe('parseKyivDay', () => {
  it('Definite → інтервали, NotPlanned → пропуск, сортування', () => {
    const day = parseKyivDay({
      date: '2026-12-21T00:00:00+02:00',
      status: 'ScheduleApplies',
      slots: [
        { start: 0, end: 360, type: 'NotPlanned' },
        { start: 870, end: 1260, type: 'Definite' },
        { start: 360, end: 660, type: 'Definite' },
      ],
    });
    expect(day).toEqual({
      date: '2026-12-21',
      status: 'applies',
      outages: [
        { start: '06:00', end: '11:00' },
        { start: '14:30', end: '21:00' },
      ],
    });
  });

  it('WaitingForSchedule → waiting і порожній список', () => {
    const day = parseKyivDay({
      date: '2026-12-22T00:00:00+02:00',
      status: 'WaitingForSchedule',
      slots: [],
    });
    expect(day.status).toBe('waiting');
    expect(day.outages).toEqual([]);
  });

  it('невалідні слоти пропускаються', () => {
    const day = parseKyivDay({
      date: '2026-12-21T00:00:00+02:00',
      status: 'ScheduleApplies',
      slots: [
        { start: 100, end: 50, type: 'Definite' }, // start > end
        { start: -1, end: 10, type: 'Definite' }, // від'ємні
        { start: 60, end: 120 }, // без type — не NotPlanned, лишається
        'сміття',
      ],
    });
    expect(day.outages).toEqual([{ start: '01:00', end: '02:00' }]);
  });

  it('не-обʼєкт → порожній день', () => {
    expect(parseKyivDay(null)).toEqual({ date: '', status: 'waiting', outages: [] });
  });
});

describe('parseKyivPlannedOutages (жива фікстура)', () => {
  const schedule = parseKyivPlannedOutages(fixture('kyiv-planned-outages.json'));

  it('60 груп, ключі 1.1…60.1', () => {
    expect(Object.keys(schedule.groups)).toHaveLength(60);
    expect(schedule.groups['1.1']).toBeDefined();
    expect(schedule.groups['60.1']).toBeDefined();
  });

  it('група 1.1: today — два інтервали Definite', () => {
    const g = schedule.groups['1.1'];
    expect(g?.today.date).toBe('2026-12-21');
    expect(g?.today.status).toBe('applies');
    expect(g?.today.outages).toEqual([
      { start: '06:00', end: '11:00' },
      { start: '14:30', end: '21:00' },
    ]);
  });

  it('завтра ще не опубліковано → waiting', () => {
    const g = schedule.groups['1.1'];
    expect(g?.tomorrow.status).toBe('waiting');
    expect(g?.tomorrow.outages).toEqual([]);
  });

  it('updatedOn → HH:MM у Europe/Kyiv', () => {
    expect(schedule.updatedAt).toBe('20:30');
  });

  it('порожня/бита відповідь → помилка', () => {
    expect(() => parseKyivPlannedOutages({})).toThrow();
    expect(() => parseKyivPlannedOutages('сміття')).toThrow();
  });
});

describe('parseKyivGroup / parseKyivAddressList', () => {
  it('валідна група', () => {
    expect(parseKyivGroup({ group: 1, subgroup: 1 })).toEqual({ group: 1, subgroup: 1 });
  });
  it('subgroup відсутній → 0', () => {
    expect(parseKyivGroup({ group: 5 })).toEqual({ group: 5, subgroup: 0 });
  });
  it('сміття → null', () => {
    expect(parseKyivGroup(null)).toBeNull();
    expect(parseKyivGroup({ group: 'x' })).toBeNull();
    expect(parseKyivGroup({ group: 0 })).toBeNull();
  });
  it('список адрес: тільки валідні позиції', () => {
    expect(
      parseKyivAddressList([
        { id: 911, value: 'вул. Хрещатик' },
        { id: 'x', value: 'брак' },
        { id: 2, value: 42 },
        'сміття',
      ]),
    ).toEqual([{ id: 911, value: 'вул. Хрещатик' }]);
  });
});

describe('parseKyivWeekForecast', () => {
  const fake = {
    '25': {
      dsos: {
        '902': {
          groups: {
            '1.1': {
              slots: {
                '0': [
                  { start: 0, end: 360, type: 'NotPlanned' },
                  { start: 360, end: 660, type: 'Definite' },
                ],
                '3': [{ start: 60, end: 120, type: 'Definite' }],
                '9': 'сміття',
              },
            },
            '2.1': { slots: { '0': [] } },
          },
        },
      },
    },
  };

  it('розкладає групи → дні → інтервали', () => {
    const fc = parseKyivWeekForecast(fake);
    expect(fc['1.1']?.[0]).toEqual([{ start: '06:00', end: '11:00' }]);
    expect(fc['1.1']?.[3]).toEqual([{ start: '01:00', end: '02:00' }]);
    expect(fc['1.1']?.[9]).toBeUndefined();
    expect(fc['2.1']?.[0]).toEqual([]);
  });

  it('сміття → порожній прогноз', () => {
    expect(parseKyivWeekForecast(null)).toEqual({});
    expect(parseKyivWeekForecast({})).toEqual({});
  });
});

// HTTP-обгортка компілюється і приймає opts (живий виклик — у smoke-скрипті).
it('fetchKyivStreets — функція визначена', () => {
  expect(typeof fetchKyivStreets).toBe('function');
});

describe('kyivYasnoSource (адаптер Source, офлайн)', () => {
  const realFetch = globalThis.fetch;

  function stubFetch(payload: unknown): void {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;
  }

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('жива фікстура → один DaySchedule: applies-день, 60 ключів груп', async () => {
    stubFetch(fixture('kyiv-planned-outages.json'));
    const days = await kyivYasnoSource.fetch({ timeoutMs: 1000, today: '2026-12-21' });
    expect(days).toHaveLength(1); // завтра ще waiting → день пропускаємо
    const d = days[0]!;
    expect(d.date).toBe('2026-12-21');
    expect(d.updatedAt).toBe('20:30');
    expect(d.source).toBe('kyiv_yasno');
    expect(Object.keys(d.ranges)).toHaveLength(60);
    expect(d.ranges['1.1']).toEqual([
      { start: '06:00', end: '11:00' },
      { start: '14:30', end: '21:00' },
    ]);
    expect(d.ranges['60.1']).toBeDefined();
  });

  it('обидва дні waiting → [] (ланцюг лишає попередній стан)', async () => {
    const payload: Record<string, unknown> = {};
    for (let i = 1; i <= 60; i++) {
      payload[`${i}.1`] = {
        today: { date: '2026-12-22T00:00:00+02:00', status: 'WaitingForSchedule', slots: [] },
        tomorrow: { date: '2026-12-23T00:00:00+02:00', status: 'WaitingForSchedule', slots: [] },
      };
    }
    stubFetch(payload);
    const days = await kyivYasnoSource.fetch({ timeoutMs: 1000, today: '2026-12-22' });
    expect(days).toEqual([]);
  });

  it('today applies + tomorrow applies → два дні з різними датами', async () => {
    const payload: Record<string, unknown> = {
      '3.1': {
        today: {
          date: '2026-12-21T00:00:00+02:00',
          status: 'ScheduleApplies',
          slots: [{ start: 60, end: 120, type: 'Definite' }],
        },
        tomorrow: {
          date: '2026-12-22T00:00:00+02:00',
          status: 'ScheduleApplies',
          slots: [], // світло весь день → ключ присутній з порожнім масивом
        },
      },
    };
    stubFetch(payload);
    const days = await kyivYasnoSource.fetch({ timeoutMs: 1000, today: '2026-12-21' });
    expect(days).toHaveLength(2);
    expect(days[0]!.date).toBe('2026-12-21');
    expect(days[0]!.ranges['3.1']).toEqual([{ start: '01:00', end: '02:00' }]);
    expect(days[1]!.date).toBe('2026-12-22');
    expect(days[1]!.ranges['3.1']).toEqual([]);
  });

  it('HTTP-помилка → кидок (ланцюг переходить до наступного джерела)', async () => {
    globalThis.fetch = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    await expect(
      kyivYasnoSource.fetch({ timeoutMs: 1000, today: '2026-12-21' }),
    ).rejects.toThrow(/HTTP 500/);
  });
});
