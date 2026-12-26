import { describe, expect, it } from 'vitest';
import { createKyivGroupLookup } from '../src/storage/kyiv-map-match.js';

describe('пошук групи для імпорту мапи', () => {
  it('розрізняє вулицю та однойменний провулок', () => {
    const lookup = createKyivGroupLookup({
      'вулиця Садова': { '1': '2.1' },
      'Садовий провулок': { '1': '3.1' },
      'провулок Садова': { '1': '4.1' },
    });
    expect(lookup('вул. Садова', '1')).toBe('2.1');
    expect(lookup('пров. Садова', '1')).toBe('4.1');
    expect(lookup('Садова', '1')).toBeNull();
  });

  it('не обирає групу, якщо записи з однаковим ключем суперечать один одному', () => {
    const lookup = createKyivGroupLookup({
      'вул. Садова': { '12-А': '1.1' },
      'вулиця Садова': { '12А': '2.1' },
    });
    expect(lookup('вулиця Садова', '12а')).toBeNull();
  });

  it('нормалізує літери й корпуси, зберігаючи числові діапазони', () => {
    const lookup = createKyivGroupLookup({ 'вул. Садова': { '12-А': '1.1', '4/к1': '2.1', '10-12': '3.1' } });
    expect(lookup('вулиця Садова', '12а')).toBe('1.1');
    expect(lookup('вулиця Садова', '4 корпус 1')).toBe('2.1');
    expect(lookup('вулиця Садова', '10-12')).toBe('3.1');
    expect(lookup('вулиця Садова', '1012')).toBeNull();
  });
});
