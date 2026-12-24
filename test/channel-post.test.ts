// Задача 2 (канал @checkEnergy_Kyiv): юніт-тести чистих функцій формування
// постів — групування 60 груп, діф графіків, журнал змін, тижневий підсумок.
import { describe, it, expect } from 'vitest';
import {
  sortKyivGroups,
  mergeTimeRanges,
  diffKyivSchedules,
  formatChangeLogText,
  pushChangeLog,
  groupIdenticalSchedules,
  formatKyivDayPost,
  fmtHours,
  formatWeekRange,
  computeWeeklyStats,
  formatWeeklySummary,
  CHANGE_LOG_MAX,
  MAX_POST_CHARS,
  type ChangeLogEntry,
} from '../src/notify/channel-post.js';
import type { HistoryDay } from '../src/storage/schedules.js';

describe('sortKyivGroups', () => {
  it('числовий порядок ключів «N.M» (не лексикографічний)', () => {
    expect(sortKyivGroups(['10.1', '2.1', '1.2', '60.1', '1.1', '10.2'])).toEqual([
      '1.1',
      '1.2',
      '2.1',
      '10.1',
      '10.2',
      '60.1',
    ]);
  });
});

describe('mergeTimeRanges', () => {
  it("об'єднує перекриття: '00:00–04:30' + '04:00–08:00' → '00:00–08:00'", () => {
    expect(
      mergeTimeRanges([
        { start: '00:00', end: '04:30' },
        { start: '04:00', end: '08:00' },
      ]),
    ).toEqual([{ start: '00:00', end: '08:00' }]);
  });

  it('сортує перед злиттям і зливає стикування', () => {
    expect(
      mergeTimeRanges([
        { start: '04:30', end: '08:00' },
        { start: '00:00', end: '04:30' },
      ]),
    ).toEqual([{ start: '00:00', end: '08:00' }]);
  });

  it('не чіпає різні інтервали; відкидає порожні', () => {
    expect(
      mergeTimeRanges([
        { start: '08:00', end: '12:00' },
        { start: '13:00', end: '14:00' },
        { start: '10:00', end: '10:00' },
      ]),
    ).toEqual([
      { start: '08:00', end: '12:00' },
      { start: '13:00', end: '14:00' },
    ]);
  });

  it("'24:00' — валидний кінець доби", () => {
    expect(mergeTimeRanges([{ start: '22:00', end: '24:00' }])).toEqual([
      { start: '22:00', end: '24:00' },
    ]);
  });

  it('порожній список → порожній', () => {
    expect(mergeTimeRanges([])).toEqual([]);
  });
});

describe('diffKyivSchedules', () => {
  it('фіксує додано/скасовано по групах', () => {
    const diff = diffKyivSchedules(
      { '5.2': [{ start: '00:30', end: '02:00' }] },
      { '1.1': [{ start: '13:00', end: '13:30' }], '5.2': [] },
    );
    expect(diff).toEqual([
      { group: '1.1', added: [{ start: '13:00', end: '13:30' }], removed: [] },
      { group: '5.2', added: [], removed: [{ start: '00:30', end: '02:00' }] },
    ]);
  });

  it('злиті інтервали не дають хибних змін', () => {
    const diff = diffKyivSchedules(
      { '1.1': [{ start: '00:00', end: '01:00' }, { start: '01:00', end: '02:00' }] },
      { '1.1': [{ start: '00:00', end: '02:00' }] },
    );
    expect(diff).toEqual([]);
  });

  it('ідентичні графіки → порожній діф', () => {
    const r = { '2.1': [{ start: '08:00', end: '12:00' }] };
    expect(diffKyivSchedules(r, { ...r })).toEqual([]);
  });
});

describe('formatChangeLogText', () => {
  it('кілька груп з однаковою зміною — через кому (§10.15.2)', () => {
    const text = formatChangeLogText([
      { group: '1.1', added: [{ start: '13:00', end: '13:30' }], removed: [] },
      { group: '2.2', added: [{ start: '13:00', end: '13:30' }], removed: [] },
    ]);
    expect(text).toBe('1.1, 2.2: додано 13:00 – 13:30');
  });

  it('скасовано + додано в одному рядку', () => {
    const text = formatChangeLogText([
      {
        group: '5.2',
        added: [{ start: '13:00', end: '13:30' }],
        removed: [{ start: '00:30', end: '02:00' }],
      },
    ]);
    expect(text).toBe('5.2: додано 13:00 – 13:30; скасовано 00:30 – 02:00');
  });

  it('порожній діф → порожній рядок', () => {
    expect(formatChangeLogText([])).toBe('');
  });
});

describe('pushChangeLog', () => {
  it('нові записи зверху, максимум CHANGE_LOG_MAX', () => {
    let log: ChangeLogEntry[] = [];
    for (let i = 0; i < CHANGE_LOG_MAX + 4; i++) {
      log = pushChangeLog(log, `12:${String(i).padStart(2, '0')}`, `зміна ${i}`);
    }
    expect(log).toHaveLength(CHANGE_LOG_MAX);
    expect(log[0]?.text).toBe(`зміна ${CHANGE_LOG_MAX + 3}`);
    expect(log[CHANGE_LOG_MAX - 1]?.text).toBe('зміна 4');
  });

  it('порожній текст зміни — запис не додаємо', () => {
    const log = pushChangeLog([], '12:00', '');
    expect(log).toEqual([]);
  });
});

describe('groupIdenticalSchedules', () => {
  it('однакові розклади — один блок; групи без відключень — окремо', () => {
    const blocks = groupIdenticalSchedules({
      '3.1': [{ start: '08:00', end: '12:00' }],
      '1.1': [{ start: '08:00', end: '12:00' }],
      '2.1': [{ start: '08:00', end: '12:00' }],
      '5.2': [],
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.groups).toEqual(['1.1', '2.1', '3.1']);
    expect(blocks[0]?.ranges).toEqual([{ start: '08:00', end: '12:00' }]);
  });

  it('різні розклади — різні блоки в числовому порядку', () => {
    const blocks = groupIdenticalSchedules({
      '10.1': [{ start: '12:00', end: '16:00' }],
      '2.2': [{ start: '02:30', end: '07:30' }],
    });
    expect(blocks.map((b) => b.groups[0])).toEqual(['2.2', '10.1']);
  });
});

describe('formatKyivDayPost', () => {
  const base = {
    dateIso: '2026-12-14',
    kind: 'today' as const,
    updatedAtHhmm: '22:52',
  };

  it('групує однакові розклади, 🟢 окремим рядком, без 60 рядків', () => {
    const text = formatKyivDayPost({
      ...base,
      ranges: {
        '7.1': [{ start: '00:00', end: '00:30' }],
        '1.1': [{ start: '00:00', end: '00:30' }],
        '2.2': [{ start: '02:30', end: '07:30' }],
        '3.1': [],
      },
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe('⚡ Графік на сьогодні, 14 грудня · оновлено 22:52');
    expect(text).toContain('Груп з відключеннями: 3 · без відключень: 1');
    expect(text).toContain('🔴 1.1, 7.1: 00:00–00:30');
    expect(text).toContain('🔴 2.2: 02:30–07:30');
    expect(text).toContain('🟢 Без відключень: 3.1');
    expect(text).toContain('Графік у цьому пості завжди актуальний');
    expect(text).not.toContain('Що змінювалось');
  });

  it('✏️ на групах, що змінились в останньому оновленні', () => {
    const text = formatKyivDayPost({
      ...base,
      ranges: { '1.1': [{ start: '00:00', end: '00:30' }] },
      changedGroups: ['1.1'],
    });
    expect(text).toContain('🔴 1.1: 00:00–00:30 ✏️');
  });

  it('вечірній пост на завтра — заголовок ☀️', () => {
    const text = formatKyivDayPost({
      ...base,
      kind: 'tomorrow',
      dateIso: '2026-12-15',
      ranges: { '1.1': [{ start: '00:00', end: '04:30' }] },
    });
    expect(text.split('\n')[0]).toBe('☀️ Графік на 15 грудня · оновлено 22:52');
  });

  it('порожній день — один рядок ✅ замість 60 порожніх', () => {
    const text = formatKyivDayPost({ ...base, ranges: {} });
    expect(text).toContain('✅ 14 грудня: відключень за графіком немає');
    expect(text).not.toContain('🔴');
  });

  it('закритий пост — рядок закриття замість живого футера', () => {
    const text = formatKyivDayPost({
      ...base,
      ranges: { '1.1': [] },
      closed: true,
    });
    expect(text).toContain('⤵️ Цей пост більше не оновлюється. Актуальний графік у новішому пості.');
    expect(text).not.toContain('завжди актуальний');
  });

  it("блок «Що змінювалось» — записи з часом, зверху", () => {
    const text = formatKyivDayPost({
      ...base,
      ranges: { '1.1': [] },
      changeLog: [
        { time: '22:52', text: '1.1: скасовано 00:30 – 03:00' },
        { time: '12:49', text: '2.1: додано 12:50 – 13:30' },
      ],
    });
    expect(text).toContain('✏️ Що змінювалось');
    expect(text).toContain('22:52  1.1: скасовано 00:30 – 03:00');
    expect(text).toContain('12:49  2.1: додано 12:50 – 13:30');
  });

  it('за постом без «оновлено» — заголовок без хвоста', () => {
    const text = formatKyivDayPost({ ...base, updatedAtHhmm: null, ranges: {} });
    expect(text.split('\n')[0]).toBe('⚡ Графік на сьогодні, 14 грудня');
  });

  it('гігапост >3900 символів — скорочуємо і даємо вказівник на бота', () => {
    // 60 різних розкладів + довгий журнал — запевно перевищує ліміт 4096.
    const ranges: Record<string, { start: string; end: string }[]> = {};
    for (let i = 1; i <= 60; i++) {
      const end = `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`;
      ranges[`${i}.1`] = [
        { start: '00:00', end },
        { start: '11:00', end: '12:00' },
        { start: '18:00', end: '19:00' },
      ];
    }
    const longText = `${Array(20).fill('1.1, 7.1, 15.2, 33.1').join(', ')}: додано 13:00 – 13:30`;
    const changeLog: ChangeLogEntry[] = Array.from({ length: 8 }, (_, i) => ({
      time: `12:${String(i).padStart(2, '0')}`,
      text: longText,
    }));
    const text = formatKyivDayPost({
      ...base,
      ranges,
      changeLog,
      botUsername: 'TestBot',
    });
    expect(text.length).toBeLessThanOrEqual(MAX_POST_CHARS);
    expect(text).toContain('https://t.me/TestBot');
  });
});

describe('fmtHours / formatWeekRange', () => {
  it('години: ціле без «.0», дробове з одним знаком', () => {
    expect(fmtHours(81)).toBe('81');
    expect(fmtHours(11.5)).toBe('11.5');
    expect(fmtHours(72.46)).toBe('72.5');
  });

  it("'7–13 грудня 2026' — той самий місяць", () => {
    expect(formatWeekRange('2026-12-07', '2026-12-13')).toBe('7–13 грудня 2026');
  });

  it('тиждень через рік — повні дати', () => {
    expect(formatWeekRange('2026-12-28', '2027-01-03')).toBe('28 грудня – 3 січня 2027');
  });
});

describe('computeWeeklyStats + formatWeeklySummary (§10.15.6)', () => {
  const day = (date: string, ranges: HistoryDay['ranges']): HistoryDay => ({ date, ranges });

  const days: HistoryDay[] = [
    day('2026-12-07', { '1.1': [{ start: '00:00', end: '04:00' }] }),
    day('2026-12-08', {
      '1.1': [{ start: '00:00', end: '08:00' }],
      '2.1': [{ start: '10:00', end: '12:00' }],
    }),
  ];
  const prevDays: HistoryDay[] = [
    day('2026-11-30', { '1.1': [{ start: '00:00', end: '06:00' }] }),
  ];

  it('середнє на групу, max/min, % до попереднього тижня, найважчий день', () => {
    const s = computeWeeklyStats(days, prevDays, { '2026-12-07': 2, '2026-12-08': 3 });
    expect(s.daysWithData).toBe(2);
    expect(s.daysWithOutages).toBe(2);
    expect(s.avgHoursPerGroup).toBe(7); // (12 + 2) / 2 групи
    expect(s.maxGroup).toEqual({ group: '1.1', hours: 12 });
    expect(s.minGroup).toEqual({ group: '2.1', hours: 2 });
    expect(s.deltaPct).toBe(17); // (7 − 6) / 6
    expect(s.hardestDay).toEqual({ date: '2026-12-08', avgHours: 5 });
    expect(s.easiestDay).toEqual({ date: '2026-12-07', avgHours: 4 });
    expect(s.changesTotal).toBe(5);
    expect(s.changesMaxDay).toEqual({ date: '2026-12-08', count: 3 });
  });

  it('текст підсумку — усі блоки на місці', () => {
    const s = computeWeeklyStats(days, prevDays, { '2026-12-07': 2, '2026-12-08': 3 });
    const text = formatWeeklySummary(s);
    expect(text).toContain('📊 Підсумки тижня 7–8 грудня 2026');
    expect(text).toContain('діяли 2 з 7 днів');
    expect(text).toContain('в середньому 7 год відключень: це 1 год на добу');
    expect(text).toContain('Найбільше в групи 1.1: 12 год, найменше в групи 2.1: 2 год');
    expect(text).toContain('Це на 17% більше, ніж тижнем раніше (6 год на групу)');
    expect(text).toContain('• Різниця між групами за тиждень: 10 год.');
    expect(text).toContain('• Найважчий день: 8 грудня');
    expect(text).toContain('• Найлегший день з відключеннями: 7 грудня');
    expect(text).toContain('• Змін уже опублікованих графіків за тиждень: 5.');
    expect(text).toContain('Рахуємо за останньою версією графіка Ясно');
  });

  it('без даних про зміни — блок змін не показуємо', () => {
    const s = computeWeeklyStats(days, prevDays, null);
    const text = formatWeeklySummary(s);
    expect(text).not.toContain('Змін уже опублікованих');
    expect(s.changesTotal).toBeNull();
  });

  it('попередній тиждень порожній — % порівняння пропускаємо', () => {
    const s = computeWeeklyStats(days, [], null);
    expect(s.prevAvgHoursPerGroup).toBeNull();
    expect(s.deltaPct).toBeNull();
    const text = formatWeeklySummary(s);
    expect(text).not.toContain('тижнем раніше');
  });
});

describe('renderKyivDayImage (рішення №4, п. 4.5)', () => {
  it('малює PNG-сітку 60 груп', async () => {
    const { renderKyivDayImage } = await import('../src/notify/channel-image.js');
    const ranges: Record<string, { start: string; end: string }[]> = {};
    for (let i = 1; i <= 60; i++) {
      ranges[`${i}.1`] = i % 10 === 0 ? [] : [{ start: '03:30', end: '06:30' }];
    }
    const png = renderKyivDayImage({
      title: 'Графік відключень на сьогодні',
      subtitle: '22 грудня · оновлено 20:45',
      ranges,
    });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.length).toBeGreaterThan(50_000);
  });
});

describe('formatKyivDayPost — HTML-форматування для каналу', () => {
  it('цитати blockquote, жирні групи й курсив заголовка/легенди', async () => {
    const { formatKyivDayPost } = await import('../src/notify/channel-post.js');
    const html = formatKyivDayPost({
      dateIso: '2026-12-23',
      kind: 'today',
      updatedAtHhmm: '21:30',
      ranges: { '1.1': [{ start: '08:00', end: '12:00' }], '2.1': [] },
      html: true,
    });
    expect(html).toContain('⚡ <b>Графік на сьогодні, 23 грудня</b>');
    expect(html).toContain('<i>оновлено 21:30</i>');
    expect(html).toContain('<blockquote>🔴 <b>1.1</b>');
    expect(html).toContain('08:00–12:00');
    expect(html).toContain('🟢 <b>Без відключень:</b> 2.1');
    const visible = html.replace(/<[^>]*>/g, '').length;
    expect(visible).toBeLessThan(1024);
  });
});

describe('formatKyivDayCaption (photo+caption, ліміт 1024)', () => {
  it('усі 60 груп + зміни вміщуються у видимий ліміт ≤1024', async () => {
    const { formatKyivDayCaption } = await import('../src/notify/channel-post.js');
    const ranges: Record<string, { start: string; end: string }[]> = {};
    const scheds = [
      '00:30-05:00,08:00-15:30,17:30-24:00',
      '01:00-05:30,06:30-07:00,08:30-16:00,18:00-24:00',
      '01:00-08:00,09:30-17:30,19:30-24:00',
      '01:00-08:30,10:00-18:00,20:00-24:00',
      '01:00-09:30,11:00-19:30,21:30-24:00',
      '02:00-10:00,11:30-20:00,22:00-24:00',
      '03:00-11:00,12:30-21:30,23:30-24:00',
      '03:30-11:30,13:00-22:00',
      '05:00-12:30,14:00-23:30',
      '00:00-00:30,01:00-02:00,05:30-13:00,14:30-24:00',
      '00:00-03:00,06:30-14:00,15:30-24:00',
      '00:00-03:30,07:00-14:30,16:00-24:00',
    ];
    for (let b = 0; b < 12; b++) {
      const rs = scheds[b]!.split(',').map((x) => {
        const [start, end] = x.split('-');
        return { start: start!, end: end! };
      });
      for (let k = 0; k < 5; k++) ranges[`${b + 1 + k * 12}.1`] = rs;
    }
    const cap = formatKyivDayCaption({
      dateIso: '2026-12-23',
      kind: 'today',
      updatedAtHhmm: '06:46',
      ranges,
      changedGroups: ['1.1'],
      changeLog: [{ time: '12:26', text: '1.1: додано ...; '.repeat(20) }],
    });
    const visible = cap.replace(/<[^>]*>/g, '').length;
    expect(visible).toBeLessThanOrEqual(1024);
    expect(cap).toContain('<blockquote>🔴 <b>1.1, 13.1, 25.1, 37.1, 49.1</b>');
    expect(cap).toContain('Графік у цьому пості завжди актуальний.');
    expect(cap).toContain('Зміни о 12:26');
    expect(cap).not.toContain('додано ...;');
  });

  it('регресія 23.12: підпис ніколи не ріже HTML посеред тега', async () => {
    const { formatKyivDayCaption } = await import('../src/notify/channel-post.js');
    // 60 груп з різними довгими розкладами — багато рядків blockquote,
    // раніше fallback робив build(kept).slice(0, 1024) і ламав теги.
    const ranges: Record<string, { start: string; end: string }[]> = {};
    for (let i = 1; i <= 60; i++) {
      const m = String(i).padStart(2, '0');
      ranges[`${i}.1`] = [
        { start: `${m}:00`, end: `${m}:30` },
        { start: `0${i % 9}:15`, end: `1${i % 9}:45` },
      ];
    }
    const cap = formatKyivDayCaption({
      dateIso: '2026-12-23',
      kind: 'today',
      updatedAtHhmm: '19:19',
      ranges,
      changedGroups: ['1.1', '2.1'],
      changeLog: [{ time: '19:19', text: 'дуже довгий текст змін '.repeat(50) }],
    });
    const visible = cap
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&').length;
    expect(visible).toBeLessThanOrEqual(1024);
    // Кожен відкритий тег має бути закритий (без «обірваних» хвостів).
    for (const tag of ['blockquote', 'b', 'i']) {
      const opens = (cap.match(new RegExp(`<${tag}>`, 'g')) ?? []).length;
      const closes = (cap.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
      expect(closes, tag).toBe(opens);
    }
    expect(cap).not.toMatch(/<\/?(blockquote|b|i)$/);
  });
});
