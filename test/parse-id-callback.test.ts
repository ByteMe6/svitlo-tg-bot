import { describe, expect, it } from 'vitest';
import { parseIdCallback } from '../src/bot/keyboards.js';

describe('parseIdCallback', () => {
  it('витягує цілий id з коректного префікса', () => {
    expect(parseIdCallback('arename:2', 'arename:')).toBe(2);
    expect(parseIdCallback('adel:17', 'adel:')).toBe(17);
  });

  it('відкидає off-by-one зрізи (регресія 17.12: slice(7) на 8-символьному префіксі)', () => {
    // Старий баг: 'arename:2'.slice(7) → ':2' → NaN → тихий no-op UPDATE.
    expect('arename:2'.slice(7)).toBe(':2');
    expect(parseIdCallback('arename:2', 'arename:')).toBe(2);
    // Якщо префікс у коді буде скорочено — парсер не дасть NaN пробратися:
    expect(parseIdCallback(':2', 'arename:')).toBeNull();
  });

  it('повертає null для чужих префіксів, дробів, відʼємних і нулів', () => {
    expect(parseIdCallback('q:5.2', 'arename:')).toBeNull();
    expect(parseIdCallback('arename:abc', 'arename:')).toBeNull();
    expect(parseIdCallback('arename:2.5', 'arename:')).toBeNull();
    expect(parseIdCallback('arename:0', 'arename:')).toBeNull();
    expect(parseIdCallback('arename:-1', 'arename:')).toBeNull();
  });
});
