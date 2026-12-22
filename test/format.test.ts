// Регресія: formatDateHuman колись повертав «12 » замість «14 грудня»
// (зсув деструктуризації: m=рік, d=місяць) — заголовки бота втрачали день.
import { describe, it, expect } from 'vitest';
import { formatDateHuman } from '../src/bot/format.js';

describe('formatDateHuman', () => {
  it('«14 грудня» — день і назва місяця', () => {
    expect(formatDateHuman('2026-12-14')).toBe('14 грудня');
  });

  it('російською', () => {
    expect(formatDateHuman('2026-12-01', 'ru')).toBe('1 декабря');
  });

  it('3 січня — однорозрядний день (без провідного нуля)', () => {
    expect(formatDateHuman('2027-01-03')).toBe('3 січня');
    expect(formatDateHuman('2026-12-31')).toBe('31 грудня');
  });
});
