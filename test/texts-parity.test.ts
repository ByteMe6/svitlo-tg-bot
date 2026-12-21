// Паритет каталогів текстів (AGENTS.md: повний паритет ключів UK/RU).
// locale.ts приводить RU-простір імен до `typeof uk` — розбіжність ключів
// НЕ падає на компіляції, тож контролюємо це тестом: обидва модулі мають
// експортувати один і той самий набір імен (типи у runtime-просторі імен
// недоступні — порівнюємо лише значення).

import { describe, expect, it } from 'vitest';
import * as uk from '../src/bot/texts.js';
import * as ru from '../src/bot/texts-ru.js';

function exportValues(ns: Record<string, unknown>): Map<string, unknown> {
  const m = new Map<string, unknown>();
  for (const [k, v] of Object.entries(ns)) {
    if (k === 'default') continue;
    m.set(k, v);
  }
  return m;
}

describe('паритет каталогів texts.ts / texts-ru.ts', () => {
  it('однаковий набір експортів в UK та RU', () => {
    const ukV = exportValues(uk as unknown as Record<string, unknown>);
    const ruV = exportValues(ru as unknown as Record<string, unknown>);
    const onlyUk = [...ukV.keys()].filter((k) => !ruV.has(k)).sort();
    const onlyRu = [...ruV.keys()].filter((k) => !ukV.has(k)).sort();
    expect({ onlyUk, onlyRu }).toEqual({ onlyUk: [], onlyRu: [] });
  });

  it('усі значення — рядки, функції або обʼєкти-константи (без undefined)', () => {
    for (const [nsName, ns] of [
      ['texts.ts', uk],
      ['texts-ru.ts', ru],
    ] as const) {
      for (const [name, value] of Object.entries(ns as unknown as Record<string, unknown>)) {
        const kind = typeof value;
        expect(kind, `${nsName}: ${name} — очікується string, function або object`).toMatch(
          /^(string|function|object)$/,
        );
        expect(value, `${nsName}: ${name}`).toBeDefined();
      }
    }
  });
});
