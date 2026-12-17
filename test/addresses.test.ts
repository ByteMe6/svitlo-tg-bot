// Етап 3: адресні списки — CSV, нормалізація, індекс, пошук, перерахунок
// (ТЗ §3.5, §8.1–8.2, §8.5). Усе офлайн на фікстурах.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseAddressSheetCsv,
  parseCsv,
} from '../src/sources/addresses-sheets.js';
import {
  buildAddressIndex,
  buildIndexRows,
  expandHouseEntry,
  normalizeHouseToken,
  normalizeStreetName,
  normalizeText,
  parseAddressQuery,
  recheckAddresses,
  splitHouseEntries,
} from '../src/core/addresses.js';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8');
}

describe('CSV-шар адресних таблиць', () => {
  it('parseCsv: лапки, подвійні лапки, CRLF, порожні рядки', () => {
    const rows = parseCsv(
      '"a,b","c""d"\r\n\r\n"е","ж"\r\n',
    );
    expect(rows).toEqual([
      ['a,b', 'c"d'],
      ['е', 'ж'],
    ]);
  });

  it('parseAddressSheetCsv: жива фікстура 5.2', () => {
    const rows = parseAddressSheetCsv(fixture('addresses-sheet-52.csv'), '5.2');
    expect(rows.length).toBeGreaterThan(10);

    const ayv = rows.find((r) => r.streetRaw.includes('Айвазовського'));
    expect(ayv?.housesCell).toBe('7|9');
    expect(ayv?.queue).toBe('5.2');

    // Рядок-заголовок таблиці та «Вулиця/Будинок» у результати не потрапляють.
    expect(rows.some((r) => /Вулиця/i.test(r.streetRaw))).toBe(false);
    expect(rows.some((r) => /підчерга/i.test(r.streetRaw))).toBe(false);

    // Складні комірки лишаються як у джерелі (нормалізація — нижче).
    const vysh = rows.find((r) => r.streetRaw.includes('Вишневецького'));
    expect(vysh?.housesCell).toContain('40А п.3-4');
    const porogy = rows.find((r) => r.streetRaw.includes('Дніпровські Пороги'));
    expect(porogy?.housesCell).toContain('15 п.1, П2-3');
  });

  it('parseAddressSheetCsv: CSV без заголовка → []', () => {
    expect(parseAddressSheetCsv('"вул. Тестова","5"', '1.1')).toEqual([]);
  });
});

describe('нормалізація тексту та вулиць', () => {
  it('normalizeText: регістр, ї/і, ё/е, апострофи', () => {
    expect(normalizeText('П`ЯТИРІЧКИ  ЇЖ ё')).toBe("п'ятирічки іж е");
  });

  it('normalizeStreetName: префікс + аліас із дужок', () => {
    const st = normalizeStreetName('вул. Богдана Ступки (Третьої п`ятирічки)');
    expect(st.prefix).toBe('вул');
    expect(st.suffix).toBe('богдана ступки');
    // ї→і з normalizeText
    expect(st.aliases).toEqual(["третьоі п'ятирічки"]);
  });

  it('normalizeStreetName: ul/bul-варіанти → канон', () => {
    expect(normalizeStreetName('бульвар Шевченка').prefix).toBe('бул');
    expect(normalizeStreetName('ул. Гагаріна').prefix).toBe('вул');
    expect(normalizeStreetName('просп. Металургів').prefix).toBe('просп');
  });
});

describe('нормалізація будинків', () => {
  it('normalizeHouseToken: живі edge-кейси зі sheets', () => {
    const cases: Array<[string, string]> = [
      ['40А п.3-4', '40а'],
      ['12 п. 1–4', '12'],
      ['12 п.1-4', '12'],
      ['40 а п. 3–4', '40а'],
      ['5/16', '5/16'],
      ['106/В', '106/в'],
      ['9/12', '9/12'],
      ['13(1–5)', '13'],
      ['3 корпус 2', '3к2'],
      ['15Г', '15г'],
      ['167б', '167б'],
      ['10A', '10а'],
      ['15 п.1, П2-3', '15'],
    ];
    for (const [raw, want] of cases) {
      expect(normalizeHouseToken(raw)?.norm, raw).toBe(want);
    }
    expect(normalizeHouseToken('просто текст')).toBeNull();
  });

  it('splitHouseEntries + expandHouseEntry', () => {
    expect(splitHouseEntries('7|9')).toEqual(['7', '9']);
    expect(expandHouseEntry('1–3')).toEqual(['1', '2', '3']);
    // Буквований кінець діапазону: '103–117б' → 103..117 + '117б'.
    const r1 = expandHouseEntry('103–117б');
    expect(r1).toContain('117б');
    expect(r1).toHaveLength(15 + 1);
    const r2 = expandHouseEntry('167а–170');
    expect(r2).toContain('167а'); // буквальний кінець — окремим рядком
    // Нечіткий/занадто великий діапазон — не розкриваємо.
    expect(expandHouseEntry('1–1000')).toEqual(['1–1000']);
    expect(expandHouseEntry('40А')).toEqual(['40А']);
  });
});

describe('parseAddressQuery (ТЗ §8.1)', () => {
  it('«бул. Шевченка 10А»', () => {
    const q = parseAddressQuery('бул. Шевченка 10А');
    expect(q?.prefix).toBe('бул');
    expect(q?.street).toBe('шевченка');
    expect(q?.house).toBe('10а');
    expect(q?.houseNum).toBe(10);
    expect(q?.village).toBeNull();
  });

  it('без префікса: «Шевченка 49»', () => {
    const q = parseAddressQuery('Шевченка 49');
    expect(q?.prefix).toBeNull();
    expect(q?.house).toBe('49');
  });

  it('«Вільнянськ, 12 Квітня 5» — село окремим полем', () => {
    const q = parseAddressQuery('Вільнянськ, 12 Квітня 5');
    expect(q?.village).toBe('Вільнянськ');
    expect(q?.street).toBe('12 квітня');
    expect(q?.house).toBe('5');
  });

  it("«м. Запоріжжя, Мрії 3 п. 1–3» — під'їзд відкинуто", () => {
    const q = parseAddressQuery('м. Запоріжжя, Мрії 3 п. 1–3');
    expect(q?.village).toBeNull();
    expect(q?.street).toBe('мріі'); // ї→і
    expect(q?.house).toBe('3');
  });

  it('«просп. Гагаріна, буд. 15/2»', () => {
    const q = parseAddressQuery('просп. Гагаріна, буд. 15/2');
    expect(q?.prefix).toBe('просп');
    expect(q?.house).toBe('15/2');
    expect(q?.houseNum).toBe(15);
  });

  it('не адреса → null', () => {
    expect(parseAddressQuery('Привіт')).toBeNull();
    expect(parseAddressQuery('вул. Мрія')).toBeNull(); // без номера
  });
});

describe('індекс та пошук (ТЗ §3.5, §8.2)', () => {
  const rows = [
    { streetNorm: 'бул шевченка', houseNorm: '10а', queue: '1.1' as const, city: 'Запоріжжя', streetRaw: 'бул. Шевченка', houseRaw: '10А' },
    { streetNorm: 'бул шевченка', houseNorm: '10', queue: '1.1' as const, city: 'Запоріжжя', streetRaw: 'бул. Шевченка', houseRaw: '10' },
    { streetNorm: 'бул шевченка', houseNorm: '5', queue: '1.1' as const, city: 'Запоріжжя', streetRaw: 'бул. Шевченка', houseRaw: '5' },
    { streetNorm: 'вул шевченка', houseNorm: '5', queue: '2.2' as const, city: 'Запоріжжя', streetRaw: 'вул. Шевченка', houseRaw: '5' },
    { streetNorm: 'вул гагаріна', houseNorm: '7', queue: '3.1' as const, city: 'Запоріжжя', streetRaw: 'вул. Гагаріна', houseRaw: '7' },
    { streetNorm: 'шевченка', houseNorm: '10а', queue: '4.1' as const, city: 'Запоріжжя', streetRaw: 'Шевченка (стара)', houseRaw: '10а' },
  ];
  const index = buildAddressIndex(rows);

  it('етап 1: точні збіги; кілька = «оберіть свою» (§8.2.2)', () => {
    const q = parseAddressQuery('бул. Шевченка 10А')!;
    const m = index.lookup(q);
    // Точні: 'бул шевченка' (1.1) та аліасний рядок 'шевченка' (4.1).
    expect(m).toHaveLength(2);
    // Префікс із запиту — першим.
    expect(m[0]).toMatchObject({ queue: '1.1', exact: true, house: '10а' });
    expect(m[1]).toMatchObject({ queue: '4.1', exact: true });
  });

  it('префікс розводить бул/вул з однаковими назвами', () => {
    const bul = parseAddressQuery('бул. Шевченка 5')!;
    const mb = index.lookup(bul);
    expect(mb[0]).toMatchObject({ queue: '1.1', exact: true, street: 'бул. Шевченка' });

    const vul = parseAddressQuery('вул. Шевченка 5')!;
    const mv = index.lookup(vul);
    expect(mv[0]).toMatchObject({ queue: '2.2', exact: true, street: 'вул. Шевченка' });
  });

  it('етап 2: той самий номер, інша літера', () => {
    const q = parseAddressQuery('бул. Шевченка 10')!;
    const m = index.lookup(q);
    // 10 є точним у 'бул шевченка' → лише точні.
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ exact: true });
  });

  it('етап 2: номер є, точного будинку немає', () => {
    // Прибираємо точне '10' — лишаємо лише '10а'.
    const idx2 = buildAddressIndex(rows.filter((r) => r.houseNorm !== '10'));
    const q = parseAddressQuery('бул. Шевченка 10')!;
    const m = idx2.lookup(q);
    expect(m[0]).toMatchObject({ house: '10а', exact: false });
  });

  it('етап 3: найближчий будинок', () => {
    const idx3 = buildAddressIndex([
      { streetNorm: 'вул тестова', houseNorm: '10', queue: '1.1', city: 'Запоріжжя', streetRaw: 'вул. Тестова', houseRaw: '10' },
      { streetNorm: 'вул тестова', houseNorm: '20', queue: '1.2', city: 'Запоріжжя', streetRaw: 'вул. Тестова', houseRaw: '20' },
    ]);
    const q = parseAddressQuery('вул. Тестова 18')!;
    const m = idx3.lookup(q);
    expect(m[0]).toMatchObject({ queue: '1.2', exact: false, house: '20' });
  });

  it('аліас із дужок: стара назва знаходить вулицю', () => {
    const built = buildIndexRows([
      { queue: '5.2', streetRaw: "вул. Богдана Ступки (Третьої п'ятирічки)", housesCell: '8|10' },
    ]);
    // Очікуємо рядок і під основною, і під аліасом (ї→і після нормалізації).
    expect(built.rows.some((r) => r.streetNorm === "вул богдана ступки" && r.houseNorm === '8')).toBe(true);
    expect(built.rows.some((r) => r.streetNorm === "третьоі п'ятирічки" && r.houseNorm === '10')).toBe(true);

    const idx = buildAddressIndex(built.rows);
    const m = idx.lookup(parseAddressQuery("вул. Третьої П'ятирічки 10")!);
    expect(m[0]).toMatchObject({ queue: '5.2', exact: true });
  });

  it('статичний аліас: Фрунзе → Гагаріна', () => {
    const m = index.lookup(parseAddressQuery('вул. Фрунзе 7')!);
    expect(m[0]).toMatchObject({ queue: '3.1', exact: true });
  });

  it('село → порожньо (§8.2.3)', () => {
    const q = parseAddressQuery('Вільнянськ, 12 Квітня 5')!;
    expect(index.lookup(q)).toEqual([]);
  });

  it('вулицю не знайдено → порожньо', () => {
    expect(index.lookup(parseAddressQuery('вул. Неездовжена 1')!)).toEqual([]);
  });

  it('buildIndexRows: конфлікт (одна адреса у двох чергах)', () => {
    const built = buildIndexRows([
      { queue: '1.1', streetRaw: 'вул. Тестова', housesCell: '5' },
      { queue: '2.2', streetRaw: 'вул. Тестова', housesCell: '5|7' },
    ]);
    expect(built.conflicts).toHaveLength(1);
    expect(built.conflicts[0]).toMatchObject({ houseNorm: '5', kept: '1.1', dropped: '2.2' });
    // '7' без конфлікту — є.
    expect(built.rows.some((r) => r.houseNorm === '7')).toBe(true);
  });
});

describe('повний конвеєр на живій фікстурі', () => {
  const built = buildIndexRows(parseAddressSheetCsv(fixture('addresses-sheet-52.csv'), '5.2'));
  const index = buildAddressIndex(built.rows);

  it('вул. Айвазовського 7 — точний збіг у 5.2', () => {
    const m = index.lookup(parseAddressQuery('вул. Айвазовського 7')!);
    expect(m[0]).toMatchObject({ queue: '5.2', exact: true });
  });

  it('вул. Дмитра Вишневецького 40А — точний', () => {
    const m = index.lookup(parseAddressQuery('вул. Дмитра Вишневецького 40А')!);
    expect(m[0]).toMatchObject({ queue: '5.2', exact: true, house: '40а' });
  });

  it('Дніпровські Пороги 15 (запис «15 п.1, П2-3») — точний', () => {
    const m = index.lookup(parseAddressQuery("вул. Дніпровські Пороги 15")!);
    expect(m[0]).toMatchObject({ queue: '5.2', exact: true });
  });

  it('діапазон 1–39 (Богдана Ступки) розкритий', () => {
    const m = index.lookup(parseAddressQuery("вул. Богдана Ступки 25")!);
    expect(m[0]).toMatchObject({ queue: '5.2', exact: true });
  });
});

describe('перерахунок збережених адрес (ТЗ §8.5)', () => {
  const index = buildAddressIndex([
    { streetNorm: 'вул тестова', houseNorm: '5', queue: '1.1', city: 'Запоріжжя', streetRaw: 'вул. Тестова', houseRaw: '5' },
    { streetNorm: 'вул тестова', houseNorm: '7', queue: '2.2', city: 'Запоріжжя', streetRaw: 'вул. Тестова', houseRaw: '7' },
  ]);
  const saved = [
    { id: 1, userId: 10, chatId: null, label: 'дім', city: 'Запоріжжя', street: 'вул. Тестова', house: '5', queue: '1.1' as const, exact: true },
    { id: 2, userId: 11, chatId: null, label: 'робота', city: 'Запоріжжя', street: 'вул. Тестова', house: '7', queue: '1.1' as const, exact: true },
    { id: 3, userId: 12, chatId: null, label: 'село', city: 'Вільнянськ', street: '12 Квітня', house: '5', queue: '3.1' as const, exact: true },
    { id: 4, userId: 13, chatId: null, label: 'зникла', city: 'Запоріжжя', street: 'вул. Зникла', house: '1', queue: '1.2' as const, exact: true },
  ];

  it('черга не змінилась → без сповіщення; змінилась → queueChanged', () => {
    const results = recheckAddresses(saved, index);
    const r1 = results.find((r) => r.id === 1)!;
    expect(r1.queueChanged).toBe(false);
    expect(r1.newQueue).toBe('1.1');

    const r2 = results.find((r) => r.id === 2)!;
    expect(r2.queueChanged).toBe(true);
    expect(r2.newQueue).toBe('2.2');
  });

  it('сільські та зниклі адреси не чіпаємо', () => {
    const results = recheckAddresses(saved, index);
    expect(results.some((r) => r.id === 3)).toBe(false);
    expect(results.some((r) => r.id === 4)).toBe(false);
  });
});
