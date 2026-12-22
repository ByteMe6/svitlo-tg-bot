// Етап 15 (задача №3.3): inline-режим під Київ — чисті парсери запиту та
// вибір «найкращого» будинка. Форматування текстів — у texts.ts/texts-ru.ts,
// тут лише логіка (без мережі й БД — тестується офлайн).

import { isKyivGroupKey } from '../model/types.js';
import type { KyivAddressItem } from '../sources/kyiv-yasno.js';

/** Розпарсений inline-запит: групи («20.1 30.1») або адреса. */
export type KyivInlineQuery =
  | { kind: 'groups'; groups: string[] }
  | { kind: 'address'; street: string; house: string }
  | { kind: 'street'; street: string }
  | null;

/**
 * Запит → групи / адреса / вулиця. Групи — лише якщо ВЕСЬ запит складається
 * з ключів «N.M» (щоб «Хрещатик 22» не сприйнявся як «22 …»). Адреса —
 * «вулиця [номер]» (номер відрізаємо як у /api/address/search).
 */
export function parseKyivInlineQuery(query: string): KyivInlineQuery {
  const q = query.trim();
  if (!q) return null;

  // Групи: унікальні ключі «N.M», весь запит — лише ключі (розділювачі —
  // пробіл/кома/дефіс).
  const tokens = q.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length > 0 && tokens.every((tok) => isKyivGroupKey(tok))) {
    const groups = [...new Set(tokens)].slice(0, 10);
    return { kind: 'groups', groups };
  }

  // Адреса: «Хрещатик 22», «вул. Хрещатик, 22а», «Хрещатик».
  // Номер може містити кириличну літеру («22а») — беремо будь-які не-розділювачі.
  const m = /^(.*?)[\s,]+(\d[^\s,;]*)$/.exec(q);
  const street = (m?.[1] ?? q).trim();
  const house = (m?.[2] ?? '').trim();
  if (!street || street.length < 2) return null;
  return house ? { kind: 'address', street, house } : { kind: 'street', street };
}

/**
 * «Найкращий» будинок зі списку ДТЕК: точний збіг номерa (незалежно від
 * регістра) інакше — перший у списку. Потрібен, щоб не витрачати зайвий
 * запит /group на менш релевантний будинок.
 */
export function pickBestHouse(houses: KyivAddressItem[], houseQuery: string): KyivAddressItem | null {
  if (houses.length === 0) return null;
  const wanted = houseQuery.trim().toLowerCase();
  const exact = houses.find((h) => h.value.trim().toLowerCase() === wanted);
  return exact ?? houses[0]!;
}
