// Задача №3.3: inline-режим під Київ — парсери запиту, вибір будинку й тексти.

import { describe, expect, it } from 'vitest';
import { parseKyivInlineQuery, pickBestHouse } from '../src/bot/kyiv-inline.js';
import * as T from '../src/bot/texts.js';
import * as TRu from '../src/bot/texts-ru.js';

describe('parseKyivInlineQuery', () => {
  it('групи: один або кілька ключів «N.M»', () => {
    expect(parseKyivInlineQuery('20.1')).toEqual({ kind: 'groups', groups: ['20.1'] });
    expect(parseKyivInlineQuery('20.1, 30.1 20.1')).toEqual({
      kind: 'groups',
      groups: ['20.1', '30.1'],
    });
  });

  it('адреса: вулиця + будинок', () => {
    expect(parseKyivInlineQuery('Хрещатик 22')).toEqual({
      kind: 'address',
      street: 'Хрещатик',
      house: '22',
    });
    expect(parseKyivInlineQuery('вул. Хрещатик, 22а')).toEqual({
      kind: 'address',
      street: 'вул. Хрещатик',
      house: '22а',
    });
  });

  it('лише вулиця без номера', () => {
    expect(parseKyivInlineQuery('Хрещатик')).toEqual({ kind: 'street', street: 'Хрещатик' });
  });

  it('порожній або закороткий запит → null', () => {
    expect(parseKyivInlineQuery('  ')).toBeNull();
    expect(parseKyivInlineQuery('Х')).toBeNull();
  });
});

describe('pickBestHouse', () => {
  const houses = [
    { id: 1, value: '20' },
    { id: 2, value: '22' },
    { id: 3, value: '22а' },
  ];

  it('точний збіг номера (без регістра)', () => {
    expect(pickBestHouse(houses, '22')?.id).toBe(2);
    expect(pickBestHouse([{ id: 4, value: '22А' }], '22а')?.id).toBe(4);
  });

  it('без точного збігу — перший будинок', () => {
    expect(pickBestHouse(houses, '99')?.id).toBe(1);
  });

  it('порожній список → null', () => {
    expect(pickBestHouse([], '22')).toBeNull();
  });
});

describe('київські inline-тексти та фактична статистика', () => {
  it('група й адреса — українською та російською', () => {
    expect(T.kyivInlineGroupTitle('20.1')).toBe('Група 20.1');
    expect(TRu.kyivInlineGroupTitle('20.1')).toBe('Группа 20.1');
    expect(T.kyivInlineScheduleDesc([])).toBe('сьогодні: відключень немає');
    expect(T.kyivInlineScheduleDesc([{ start: '08:00', end: '12:00' }])).toContain('08:00');
    expect(T.kyivInlineAddressTitle('Хрещатик', '22', '20.1')).toBe(
      'Хрещатик, 22 · група 20.1',
    );
    expect(TRu.KYIV_INLINE_OPEN).toBe('Открыть бота');
  });

  it('statsText додає фактичні години, лише якщо є звіти', () => {
    const base = T.statsText(['1.1'], 5, 20);
    expect(base).not.toContain('Фактично сьогодні');
    const withActual = T.statsText(['1.1'], 5, 20, [
      { queue: '1.1', actualMinutes: 190, scheduledMinutes: 180 },
    ]);
    expect(withActual).toContain('Фактично сьогодні');
    expect(withActual).toContain('1.1: 3 год 10 хв (за графіком 3 год)');
    const ru = TRu.statsText(['1.1'], 5, 20, [
      { queue: '1.1', actualMinutes: 45, scheduledMinutes: 60 },
    ]);
    expect(ru).toContain('Фактически сегодня');
    expect(ru).toContain('45 мин (по графику 1 ч)');
  });
});
