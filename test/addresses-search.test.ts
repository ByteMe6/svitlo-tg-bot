// Тести нормалізації й пошуку: латиниця → кириця, токени «St/Street»,
// опечатки (ТЗ §3.5, §8.2). Офлайн на невеликому індексі.

import { describe, expect, it } from 'vitest';
import {
  buildAddressIndex,
  parseAddressQuery,
  type AddressIndexRow,
} from '../src/core/addresses.js';

const rows: AddressIndexRow[] = [
  {
    streetNorm: 'вул дніпровські пороги',
    houseNorm: '15',
    queue: '5.2',
    city: 'Запоріжжя',
    streetRaw: 'вул. Дніпровські Пороги',
    houseRaw: '15',
  },
  {
    streetNorm: 'вул шевченка',
    houseNorm: '49',
    queue: '1.1',
    city: 'Запоріжжя',
    streetRaw: 'вул. Шевченка',
    houseRaw: '49',
  },
];

const index = buildAddressIndex(rows);

function lookup(text: string) {
  const q = parseAddressQuery(text);
  expect(q, `parse: ${text}`).not.toBeNull();
  return index.lookup(q!);
}

describe('parseAddressQuery: латиниця і «St»', () => {
  it("латиниця + «St,» розпізнається як адреса (не село!)", () => {
    const q = parseAddressQuery("Dniprovs'ki Porohy St, 15");
    expect(q).not.toBeNull();
    expect(q!.village).toBeNull();
    expect(q!.houseNum).toBe(15);
  });

  it('«вул.» і «вулиця» — префікс, не частина назви', () => {
    expect(parseAddressQuery('вул. Шевченка 49')?.street).toBe('шевченка');
    expect(parseAddressQuery('вулиця Шевченка 49')?.street).toBe('шевченка');
    expect(parseAddressQuery('вул. Шевченка, 49')?.street).toBe('шевченка');
  });

  it('англійські тип-токени відкидаються', () => {
    const q = parseAddressQuery('Shevchenka Street 49');
    expect(q).not.toBeNull();
    expect(q!.street).toBe('шевченка');
  });
});

describe('parseAddressQuery: опечатки не ламають парсинг', () => {
  it('«поррги» → назва зберігається, будинок 15В', () => {
    const q = parseAddressQuery('Дніпровські поррги 15В');
    expect(q).not.toBeNull();
    expect(q!.house).toBe('15в');
    // Парсинг опечатки не виправляє — це робить нечіткий пошук нижче.
    expect(q!.street).toContain('поррги');
  });

  it('латинські i замість і не ламають нормалізацію', () => {
    const q = parseAddressQuery('днiпровськi пороги 15');
    expect(q).not.toBeNull();
    expect(q!.houseNum).toBe(15);
  });
});

describe('lookup із новими правилами', () => {
  it("латинський запит із «St» знаходить чергу 5.2", () => {
    const matches = lookup("Dniprovs'ki Porohy St, 15");
    expect(matches[0]?.queue).toBe('5.2');
  });

  it('запит з опечаткою «поррги» знаходить «пороги»', () => {
    const matches = lookup('Дніпровські поррги 15В');
    expect(matches[0]?.queue).toBe('5.2');
  });

  it('звичайний точний запит — без змін', () => {
    const matches = lookup('вул. Шевченка 49');
    expect(matches[0]?.queue).toBe('1.1');
    expect(matches[0]?.exact).toBe(true);
  });

  it('село все ще відокремлюється від вулиці', () => {
    const q = parseAddressQuery('Вільнянськ, 12 Квітня 5');
    expect(q?.village).toBe('Вільнянськ');
    expect(q?.house).toBe('5');
  });
});