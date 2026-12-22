// Етап 6: тексти й inline-сітки екрана «🔔 Налаштування» (ТЗ §6.2–6.6,
// §9.10–9.10.3). Перевіряємо побайтову відповідність ТЗ і правила підписів.

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/bot/settings.js';
import * as T from '../src/bot/texts.js';
import { quietKb, remindersKb, settingsKb, viewKb } from '../src/bot/keyboards.js';

type KbBtn = { text: string; callback_data?: string };
type KbShape = { inline_keyboard: KbBtn[][] };

/** Рядки кнопок (grammy зберігає їх у inline_keyboard). */
const rows = (kb: unknown): KbBtn[][] => (kb as KbShape).inline_keyboard;
const labels = (kb: unknown): string[] => rows(kb).flat().map((b) => b.text);
const pairs = (row: KbBtn[]): [string, string | undefined][] =>
  row.map((b) => [b.text, b.callback_data]);

const withSettings = (patch: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...patch });

describe('тексти налаштувань (ТЗ §9.10–9.10.3)', () => {
  it('settingsText — модульні розділи (рішення №6)', () => {
    expect(T.settingsText(DEFAULT_SETTINGS)).toContain('Оберіть розділ');
    expect(T.settingsText(DEFAULT_SETTINGS)).toContain('👥 Групи');
    expect(T.settingsText(DEFAULT_SETTINGS, 'notify')).toContain('⏰ Нагадування перед відключенням: за 30 хв');
    expect(T.settingsText(DEFAULT_SETTINGS, 'notify')).toContain('📌 Статус у закріпленому повідомленні: увімкнено');
    expect(T.settingsText(DEFAULT_SETTINGS, 'notify')).toContain('🖼 Картинка в закріпленому статусі: увімкнено');
    expect(T.settingsText(withSettings({ pinnedImage: false }), 'notify')).toContain('🖼 Картинка в закріпленому статусі: вимкнено');
    expect(T.settingsText(DEFAULT_SETTINGS, 'schedule')).toContain('🖼 Рисунок графіка: увімкнено');
    expect(T.settingsText(DEFAULT_SETTINGS, 'schedule')).toContain('🎨 Вигляд графіка: лише години без світла');
    expect(T.settingsText(DEFAULT_SETTINGS, 'other')).toContain('🌐 Мова');
    expect(T.settingsText(withSettings({ scheduleImage: false }), 'schedule')).toContain('🖼 Рисунок графіка: вимкнено');
  });

  it('fmtReminderOffsets — мультивибір за зростанням (§9.10/§9.10.1)', () => {
    expect(T.fmtReminderOffsets([30])).toBe('за 30 хв');
    expect(T.fmtReminderOffsets([30, 10])).toBe('за 10 хв, за 30 хв');
    expect(T.fmtReminderOffsets([])).toBe('вимкнено');
  });

  it('fmtQuiet — проміжок або «вимкнено»', () => {
    expect(T.fmtQuiet({ quietFrom: '00:00', quietTo: '06:00' })).toBe('00:00–06:00');
    expect(T.fmtQuiet({ quietFrom: '22:00', quietTo: '06:00' })).toBe('22:00–06:00');
    expect(T.fmtQuiet({ quietFrom: null, quietTo: null })).toBe('вимкнено');
  });

  it('fmtSoundMode — три значення (§9.10)', () => {
    expect(T.fmtSoundMode('all')).toBe('усі зміни');
    expect(T.fmtSoundMode('important')).toBe('лише важливе');
    expect(T.fmtSoundMode('off')).toBe('вимкнено');
  });

  it('fmtReturnReminder — «за X хв» або «вимкнено»', () => {
    expect(T.fmtReturnReminder({ returnReminder: true, returnOffset: 10 })).toBe('за 10 хв');
    expect(T.fmtReturnReminder({ returnReminder: true, returnOffset: 0 })).toBe('за 0 хв');
    expect(T.fmtReturnReminder({ returnReminder: false, returnOffset: 10 })).toBe('вимкнено');
  });

  it('fmtScheduleView — три вигляди (§9.10)', () => {
    expect(T.fmtScheduleView(1)).toBe('лише години без світла');
    expect(T.fmtScheduleView(2)).toBe('години без світла і зі світлом');
    expect(T.fmtScheduleView(3)).toBe('ланцюжок дня');
  });

  it('remindersText (§9.10.1) — побайтово з ТЗ', () => {
    expect(T.remindersText(DEFAULT_SETTINGS)).toBe(`⏰ Нагадування

⏰ Перед відключенням: за 30 хв
💡 Перед тим, як світло має повернутися: за 10 хв

Натисніть кнопку, щоб увімкнути або вимкнути. Можна обрати кілька: наприклад,
за 30 хв, щоб устигнути повернутися додому, і за 10 хв.`);
  });

  it('QUIET_TEXT (§9.10.2) — побайтово з ТЗ', () => {
    expect(T.QUIET_TEXT).toBe(`🌙 Тихий режим

У ці години сповіщення приходитимуть без звуку. Оберіть, з якої години:`);
  });

  it('viewText (§9.10.3) — приклади статичні, «Зараз:» — за виглядом', () => {
    const head = `🎨 Вигляд графіка

Оберіть, як показувати графік у повідомленнях. Приклад одного дня в кожному
вигляді:

1. Лише години без світла (стандартний)
🔴 Черга 1.1: без світла 07:00 – 12:00, 16:00 – 21:00 (разом 10 год)

2. Години без світла і зі світлом
🔴 Черга 1.1: без світла 07:00 – 12:00, 16:00 – 21:00 (разом 10 год)
🟢 світло є: 00:00 – 07:00, 12:00 – 16:00, 21:00 – 24:00

3. Ланцюжок дня
Черга 1.1 · 10 год без світла
💡 до 07:00
🔴 07:00 – 12:00 · 💡 до 16:00
🔴 16:00 – 21:00 · 💡 до кінця дня

Зараз: `;
    const tail = `. Змінити можна будь-коли тут або в
«🔔 Налаштування».`;
    expect(T.viewText(1)).toBe(`${head}лише години без світла${tail}`);
    expect(T.viewText(2)).toBe(`${head}години без світла і зі світлом${tail}`);
    expect(T.viewText(3)).toBe(`${head}ланцюжок дня${tail}`);
  });
});

describe('сітки налаштувань (ТЗ §6.2–6.6)', () => {
  it('settingsKb — головний екран: розділи + мова, без «⬅️ Назад»', () => {
    const kb = settingsKb(DEFAULT_SETTINGS);
    const r = rows(kb);
    expect(r).toHaveLength(3);
    expect(pairs(r[0]!)).toEqual([
      [T.SET_SEC_NOTIFY, 'set:sec:notify'],
      [T.SET_SEC_SCHEDULE, 'set:sec:schedule'],
    ]);
    expect(pairs(r[1]!)).toEqual([
      [T.SET_SEC_GROUPS, 'set:sec:groups'],
      [T.SET_SEC_OTHER, 'set:sec:other'],
    ]);
    expect(pairs(r[2]!)).toEqual([[T.LANG_BTN, 'more:lang']]);
    expect(labels(kb)).not.toContain('⬅️ Назад');
  });

  it('settingsKb — розділ notify: перемикачі та «⬅️ Назад»', () => {
    const s = withSettings({
      morningBrief: false,
      quietDays: false,
      weeklySummary: false,
      pinnedStatus: false,
      pinnedImage: false,
      soundMode: 'important',
      returnReminder: false,
    });
    const r = rows(settingsKb(s, 'uk', 'notify'));
    expect(r[0]).toEqual([
      { text: '⏰ Нагадування', callback_data: 'set:reminders' },
      { text: '🌙 Тихий режим', callback_data: 'set:quiet' },
    ]);
    expect(r[1]!.map((b) => b.text)).toEqual(['☀️ Ранковий графік —', '📭 Спокійні дні —']);
    expect(r[2]![0]!.text).toBe('💡 Світло повернеться: вимкнено');
    expect(r[3]!.map((b) => b.text)).toEqual(['📊 Тижневий підсумок —', '📌 Статус у закріпі —']);
    // Картинка в закріпленому статусі — поруч із перемикачем статусу.
    expect(r[4]).toEqual([
      { text: '🖼 Картинка в закріпленому статусі —', callback_data: 'set:pinnedImage' },
    ]);
    expect(r[5]![0]!.text).toBe('🔔 Звук: лише важливе');
    expect(r[6]).toEqual([{ text: '⬅️ Назад', callback_data: 'set:back' }]);
  });

  it('settingsKb — розділ schedule: рисунок графіка вмикається/вимикається', () => {
    const r = rows(settingsKb(withSettings({ scheduleImage: false }), 'uk', 'schedule'));
    expect(r[0]).toEqual([{ text: '🖼 Рисунок графіка —', callback_data: 'set:scheduleImage' }]);
    expect(rows(settingsKb(DEFAULT_SETTINGS, 'uk', 'schedule'))[0]![0]!.text).toBe('🖼✅ Рисунок графіка');
    expect(r[r.length - 1]).toEqual([{ text: '⬅️ Назад', callback_data: 'set:back' }]);
  });

  it('remindersKb (§6.4) — ⏰ мультивибір, 💡 вибір, offset 0, «⬅️ Назад»', () => {
    const s = withSettings({ reminderOffsets: [30], returnReminder: true, returnOffset: 10 });
    const r = rows(remindersKb(s));
    expect(r).toHaveLength(4);
    expect(pairs(r[0]!)).toEqual([
      ['⏰ 10 хв', 'remt:10'],
      ['⏰ 20 хв', 'remt:20'],
      ['⏰✅ 30 хв', 'remt:30'],
      ['⏰ 60 хв', 'remt:60'],
    ]);
    expect(pairs(r[1]!)).toEqual([
      ['💡✅ 10 хв', 'retr:10'],
      ['💡 20 хв', 'retr:20'],
      ['💡 30 хв', 'retr:30'],
      ['💡 60 хв', 'retr:60'],
    ]);
    expect(pairs(r[2]!)).toEqual([
      ['💡 У момент, коли світло має повернутися', 'retr:0'],
    ]);
    expect(pairs(r[3]!)).toEqual([['⬅️ Назад', 'set:back']]);
  });

  it('remindersKb — «у момент» обрано (offset 0); вимкнений 💡 без ✅', () => {
    const r = rows(remindersKb(withSettings({ returnReminder: true, returnOffset: 0 })));
    expect(pairs(r[2]!)).toEqual([['💡✅ У момент, коли світло має повернутися', 'retr:0']]);
    expect(r[1]!.every((b) => !b.text.includes('✅'))).toBe(true);
    const off = rows(remindersKb(withSettings({ returnReminder: false, returnOffset: 10 })));
    expect(off[1]!.every((b) => !b.text.includes('✅'))).toBe(true);
    expect(off[2]![0]!.text).toBe('💡 У момент, коли світло має повернутися');
  });

  it('quietKb (§6.5) — години-початок; «Вимкнути» лише коли увімкнено', () => {
    const off = rows(quietKb(false));
    expect(off).toHaveLength(2);
    expect(pairs(off[0]!)).toEqual([
      ['20:00', 'quiet:20'],
      ['21:00', 'quiet:21'],
      ['22:00', 'quiet:22'],
      ['23:00', 'quiet:23'],
      ['00:00', 'quiet:0'],
      ['01:00', 'quiet:1'],
    ]);
    expect(pairs(off[1]!)).toEqual([['⬅️ Назад', 'set:back']]);

    const on = rows(quietKb(true));
    expect(on).toHaveLength(3);
    expect(pairs(on[1]!)).toEqual([['Вимкнути тихий режим', 'quiet:off']]);
    expect(pairs(on[2]!)).toEqual([['⬅️ Назад', 'set:back']]);
  });

  it('viewKb (§6.6) — ✅ перед номером поточного вигляду, без «⬅️ Назад»', () => {
    const kb = viewKb(2);
    const r = rows(kb);
    expect(r).toHaveLength(3);
    expect(pairs(r[0]!)).toEqual([['1. лише години без світла', 'view:1']]);
    expect(pairs(r[1]!)).toEqual([['✅ 2. години без світла і зі світлом', 'view:2']]);
    expect(pairs(r[2]!)).toEqual([['3. ланцюжок дня', 'view:3']]);
    expect(labels(kb)).not.toContain('⬅️ Назад');
  });
});