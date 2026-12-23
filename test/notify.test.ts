// Етап 5 «Сповіщення» (ТЗ §10): юніт-тести чистих хелперів.
import { describe, it, expect } from 'vitest';
import { inQuietWindow } from '../src/notify/engine.js';
import { parseRepairKind, parseEndTime } from '../src/sources/zoe-repairs.js';
import {
  scheduleChangeText,
  reminderText,
  returnText,
  morningText,
  weeklyBlockText,
  QUIET_DAY_TEXT,
  repairPlannedText,
  repairUrgentText,
} from '../src/bot/texts.js';

describe('inQuietWindow (§10.7)', () => {
  it('звичайне вікно 00:00–06:00', () => {
    expect(inQuietWindow('03:00', '00:00', '06:00')).toBe(true);
    expect(inQuietWindow('07:00', '00:00', '06:00')).toBe(false);
    expect(inQuietWindow('23:00', '00:00', '06:00')).toBe(false);
  });

  it('перехід через північ 23:00–07:00', () => {
    expect(inQuietWindow('23:30', '23:00', '07:00')).toBe(true);
    expect(inQuietWindow('02:00', '23:00', '07:00')).toBe(true);
    expect(inQuietWindow('12:00', '23:00', '07:00')).toBe(false);
  });

  it('кордон start == end — тихого режиму немає', () => {
    expect(inQuietWindow('06:00', '06:00', '06:00')).toBe(false);
  });
});

describe('parseRepairKind (§3.4)', () => {
  it('аварія', () => {
    expect(parseRepairKind('Аварійно-відновлювальні роботи')).toBe('emergency');
  });
  it('термінові роботи', () => {
    expect(parseRepairKind('Термінові роботи до 16:00')).toBe('urgent');
  });
  it('планові роботи', () => {
    expect(parseRepairKind('Планові роботи')).toBe('planned');
  });
  it('немає робіт — null', () => {
    expect(parseRepairKind('Не зафіксовано відключень')).toBeNull();
    expect(parseRepairKind('Світло є')).toBeNull();
  });
});

describe('parseEndTime (§3.4)', () => {
  it('останній час у тексті', () => {
    expect(parseEndTime('Планові роботи з 09:00 до 16:00')).toBe('16:00');
  });
  it('без часу — null', () => {
    expect(parseEndTime('Аварія на будинку')).toBeNull();
  });
  it('некоректний час — null', () => {
    expect(parseEndTime('до 25:99')).toBeNull();
  });
});

describe('scheduleChangeText (§10.1)', () => {
  const base = {
    queueTitle: 'Черга 2.2',
    updatedHhmm: '18:05',
    removedHhmmRange: '14:00–18:00',
    addedHhmmRange: '20:00–23:00',
    nowWithoutLight: '20:00–23:00',
  };

  it('variant removed', () => {
    const t = scheduleChangeText({ ...base, variant: 'removed' });
    expect(t).toContain('✅ <b>Графік змінився — відключення скасували</b>');
    expect(t).toContain('<blockquote>14:00–18:00</blockquote>');
  });

  it('variant added', () => {
    const t = scheduleChangeText({ ...base, variant: 'added' });
    expect(t).toContain('🔴 <b>Графік змінився — додали відключення</b>');
    expect(t).toContain('<blockquote>20:00–23:00</blockquote>');
  });

  it('variant tomorrow', () => {
    const t = scheduleChangeText({ ...base, variant: 'tomorrow' });
    expect(t).toContain("📆 <b>З'явився графік на завтра</b>");
  });

  it('variant cancelled', () => {
    const t = scheduleChangeText({ ...base, variant: 'cancelled' });
    expect(t).toContain('✅ <b>Відключення на сьогодні скасували</b>');
  });

  it('variant main', () => {
    const t = scheduleChangeText({ ...base, variant: 'main' });
    expect(t).toContain('🔔 <b>Графік змінився</b>');
    expect(t).toContain('<blockquote>14:00–18:00</blockquote>');
    expect(t).toContain('<blockquote>20:00–23:00</blockquote>');
  });
});

describe('reminderText (§10.2)', () => {
  it('звичайний offset', () => {
    const t = reminderText('Черга 1', '14:00–18:00', 30, false);
    expect(t).toContain('Через 30 хв відключення');
    expect(t).toContain('Черга 1: 14:00–18:00');
  });

  it('offset 0 — «зараз»', () => {
    const t = reminderText('Черга 1', '14:00–18:00', 0, false);
    expect(t).toContain('зараз');
  });

  it('завтра', () => {
    const t = reminderText('Черга 1', '09:00–12:00', 10, true);
    expect(t).toContain('завтра');
  });
});

describe('returnText (§10.3)', () => {
  it('звичайний offset', () => {
    const t = returnText('Черга 1', 30, '18:00', false);
    expect(t).toContain('за 30 хв світло має повернутися');
    expect(t).toContain('до 18:00');
  });

  it('offset 0 — зараз', () => {
    const t = returnText('Черга 1', 0, '18:00', true);
    expect(t).toContain('зараз');
  });
});

describe('morningText (§10.4)', () => {
  it('без відключень', () => {
    const t = morningText({
      dateHuman: '15 грудня',
      updatedLabel: '07:30',
      queueLines: [],
    });
    expect(t).toContain('Доброго ранку');
    expect(t).toContain('Відключень за графіком сьогодні немає');
  });

  it('з відключеннями', () => {
    const t = morningText({
      dateHuman: '15 грудня',
      updatedLabel: null,
      queueLines: ['Черга 1: 🔴 14:00–18:00'],
    });
    expect(t).toContain('Черга 1: 🔴 14:00–18:00');
  });
});

describe('weeklyBlockText (§10.5)', () => {
  it('були відключення', () => {
    const t = weeklyBlockText({
      queueTitle: 'Черга 1',
      thisWeekHours: '12',
      lastWeekHours: '8',
      daysWithOutage: 3,
      totalDays: 7,
    });
    expect(t).toContain('Черга 1: 12 год без світла');
    expect(t).toContain('(минулого тижня 8 год)');
    expect(t).toContain('3 з 7');
  });

  it('не було відключень', () => {
    const t = weeklyBlockText({
      queueTitle: 'Черга 1',
      thisWeekHours: '0',
      lastWeekHours: null,
      daysWithOutage: 0,
      totalDays: 7,
    });
    expect(t).toContain('🟢');
    expect(t).toContain('відключень за графіком не було');
  });

  it('минулого тижня не було', () => {
    const t = weeklyBlockText({
      queueTitle: 'Черга 1',
      thisWeekHours: '5',
      lastWeekHours: null,
      daysWithOutage: 2,
      totalDays: 7,
    });
    expect(t).toContain('(минулого тижня не було)');
  });
});

describe('QUIET_DAY_TEXT (§10.6)', () => {
  it('містить текст', () => {
    expect(QUIET_DAY_TEXT).toContain('Сьогодні відключень за графіком не передбачено');
  });
});

describe('repairPlannedText (§10.8)', () => {
  it('планові роботи', () => {
    const t = repairPlannedText({
      label: 'Дім',
      address: 'Запоріжжя, вул. Центральна, 10',
      dateHuman: '16 грудня',
      fromHhmm: '09:00',
      toHhmm: '16:00',
    });
    expect(t).toContain('🛠 Завтра планові роботи ДТЕК');
    expect(t).toContain('з 09:00 до 16:00');
  });
});

describe('repairUrgentText (§10.8)', () => {
  it('термінові', () => {
    const t = repairUrgentText({
      kind: 'urgent',
      label: 'Дім',
      address: 'вул. Тестова, 5',
      toHhmm: '18:00',
    });
    expect(t).toContain('термінові роботи');
    expect(t).toContain('до 18:00');
  });

  it('аварія', () => {
    const t = repairUrgentText({
      kind: 'emergency',
      label: 'Дім',
      address: 'вул. Тестова, 5',
      toHhmm: '20:00',
    });
    expect(t).toContain('аварію');
  });
});
