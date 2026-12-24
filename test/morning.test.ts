import { describe, it, expect } from 'vitest';
import {
  inQuietWindow,
  isQuietForSettings,
  morningAction,
  MORNING_FROM_HHMM,
} from '../src/notify/quiet-window.js';

describe('inQuietWindow', () => {
  it('звичайне вікно й перехід через північ', () => {
    expect(inQuietWindow('03:00', '00:00', '06:00')).toBe(true);
    expect(inQuietWindow('23:30', '23:00', '07:00')).toBe(true);
    expect(inQuietWindow('07:00', '23:00', '07:00')).toBe(false);
    expect(inQuietWindow('12:00', '23:00', '07:00')).toBe(false);
  });

  it('start == end — тихого режиму немає', () => {
    expect(inQuietWindow('06:00', '06:00', '06:00')).toBe(false);
  });
});

describe('isQuietForSettings', () => {
  it('null означає вимкнено', () => {
    expect(isQuietForSettings({ quietFrom: null, quietTo: null }, '03:00')).toBe(false);
    expect(isQuietForSettings({ quietFrom: '22:00', quietTo: null }, '23:00')).toBe(false);
  });

  it('довільний діапазон, зокрема через північ', () => {
    expect(isQuietForSettings({ quietFrom: '13:00', quietTo: '15:00' }, '14:00')).toBe(true);
    expect(isQuietForSettings({ quietFrom: '13:00', quietTo: '15:00' }, '15:00')).toBe(false);
    expect(isQuietForSettings({ quietFrom: '22:00', quietTo: '07:30' }, '02:00')).toBe(true);
  });
});

describe('morningAction (ранковий графік як тільки з\'явився)', () => {
  const base = {
    nowHhmm: MORNING_FROM_HHMM,
    hasSchedule: true,
    alreadySent: false,
    quiet: false,
    pendingQuiet: false,
  };

  it('графіка ще немає — чекаємо', () => {
    expect(morningAction({ ...base, hasSchedule: false })).toBe('wait');
  });

  it('вже надіслано — не дублюємо', () => {
    expect(morningAction({ ...base, alreadySent: true })).toBe('skip');
  });

  it('до 06:00 — ще не ранок', () => {
    expect(morningAction({ ...base, nowHhmm: '05:59' })).toBe('wait');
  });

  it('ще в тихому режимі — відкладаємо, не позначаємо надісланим', () => {
    expect(morningAction({ ...base, nowHhmm: '07:00', quiet: true })).toBe('defer');
  });

  it('після тихого режиму — надсилаємо навіть після 12:00', () => {
    expect(
      morningAction({ ...base, nowHhmm: '13:00', quiet: false, pendingQuiet: true }),
    ).toBe('send');
  });

  it('звичайне ранкове вікно до 12:00 — надсилаємо', () => {
    expect(morningAction({ ...base, nowHhmm: '07:41' })).toBe('send');
    expect(morningAction({ ...base, nowHhmm: '11:59' })).toBe('send');
  });

  it('після 12:00 без відкладення — пропускаємо', () => {
    expect(morningAction({ ...base, nowHhmm: '12:00' })).toBe('skip');
  });
});
