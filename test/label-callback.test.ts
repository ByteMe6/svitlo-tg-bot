// Регресійний тест парсингу callback-а назви адреси `lbl:<id>:<kind>`.
// Баг (17.12.2026): хибний деструкторинг `[, , idStr, kind]` у обробнику
// `lbl:` давав id=NaN → клік по кнопці «Дім» мовчки ігнорувався.

import { describe, expect, it } from 'vitest';
import { parseLabelCallback } from '../src/bot/keyboards.js';

describe('parseLabelCallback', () => {
  it('lbl:2:h → { id: 2, kind: "h" } (Дім)', () => {
    expect(parseLabelCallback('lbl:2:h')).toEqual({ id: 2, kind: 'h' });
  });

  it('lbl:7:c → своя назва (FSM)', () => {
    expect(parseLabelCallback('lbl:7:c')).toEqual({ id: 7, kind: 'c' });
  });

  it('усі типи міток парсяться', () => {
    for (const kind of ['h', 'p', 'w', 'd', 'c']) {
      expect(parseLabelCallback(`lbl:1:${kind}`)).toEqual({ id: 1, kind });
    }
  });

  it('сміття → null (без мовчазних NaN)', () => {
    expect(parseLabelCallback('lbl:x:h')).toBeNull(); // не число
    expect(parseLabelCallback('lbl::h')).toBeNull(); // порожній id
    expect(parseLabelCallback('lbl:0:h')).toBeNull(); // id <= 0
    expect(parseLabelCallback('lbl:-1:h')).toBeNull();
    expect(parseLabelCallback('lbl:2')).toBeNull(); // бракує kind
    expect(parseLabelCallback('lbl:2:h:x')).toBeNull(); // зайва частина
    expect(parseLabelCallback('q:1')).toBeNull(); // чужий префікс
    expect(parseLabelCallback('')).toBeNull();
  });
});
