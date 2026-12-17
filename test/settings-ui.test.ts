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
  it('settingsText (§9.10) — побайтово з ТЗ для дефолтів', () => {
    expect(T.settingsText(DEFAULT_SETTINGS)).toBe(`🔔 Налаштування сповіщень

⏰ Нагадування перед відключенням: за 30 хв
🌙 Тихий режим: вимкнено
🔔 Звук про зміни графіка: усі зміни
🧹 Прибирати з чату застарілі зміни графіка: увімкнено
☀️ Ранковий графік: увімкнено
📭 Повідомлення в дні без відключень: увімкнено
💡 Світло повернеться: за 10 хв
📊 Тижневий підсумок у неділю: увімкнено
📌 Статус у закріпленому повідомленні: увімкнено
👥 Питання «чи є у вас світло», коли сусіди повідомляють про відключення: увімкнено
📤 Кнопки «Попередити сусідів» і «У чат будинку» під змінами графіка: вимкнено
🎨 Вигляд графіка: лише години без світла

Натисніть кнопки, щоб змінити.`);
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
  it('settingsKb (§6.2) — 10 рядів, ✅ за правилами, без «⬅️ Назад»', () => {
    const kb = settingsKb(DEFAULT_SETTINGS);
    const r = rows(kb);
    expect(r).toHaveLength(10);
    expect(pairs(r[0]!)).toEqual([['⚙️ Мої черги', 'set:queues']]);
    expect(pairs(r[1]!)).toEqual([
      ['⏰ Нагадування', 'set:reminders'],
      ['🌙 Тихий режим', 'set:quiet'],
    ]);
    expect(pairs(r[2]!)).toEqual([
      ['☀️✅ Ранковий графік', 'set:morningBrief'],
      ['📭✅ Спокійні дні', 'set:quietDays'],
    ]);
    expect(pairs(r[3]!)).toEqual([['💡 Світло повернеться: за 10 хв', 'set:return']]);
    expect(pairs(r[4]!)).toEqual([
      ['📊✅ Тижневий підсумок', 'set:weeklySummary'],
      ['📌✅ Статус у закріпі', 'set:pinnedStatus'],
    ]);
    expect(pairs(r[5]!)).toEqual([
      ['🔔 Звук: усі зміни', 'set:sound'],
      ['🧹✅ Старі зміни', 'set:cleanupOldChanges'],
    ]);
    expect(pairs(r[6]!)).toEqual([['👥✅ Питання від сусідів', 'set:neighborQuestions']]);
    expect(pairs(r[7]!)).toEqual([['📤 Кнопки «Попередити сусідів» —', 'set:changeButtons']]);
    expect(pairs(r[8]!)).toEqual([['🎨 Вигляд графіка', 'set:view']]);
    expect(pairs(r[9]!)).toEqual([['🌐 Мова / Язык', 'more:lang']]);
    expect(labels(kb)).not.toContain('⬅️ Назад');
  });

  it('settingsKb — вимкнені опції отримують суфікс « —», значення без ✅', () => {
    const s = withSettings({
      morningBrief: false,
      quietDays: false,
      weeklySummary: false,
      pinnedStatus: false,
      cleanupOldChanges: false,
      neighborQuestions: false,
      changeButtons: true,
      soundMode: 'important',
      returnReminder: false,
    });
    const r = rows(settingsKb(s));
    expect(r[2]!.map((b) => b.text)).toEqual(['☀️ Ранковий графік —', '📭 Спокійні дні —']);
    expect(r[3]![0]!.text).toBe('💡 Світло повернеться: вимкнено');
    expect(r[4]!.map((b) => b.text)).toEqual(['📊 Тижневий підсумок —', '📌 Статус у закріпі —']);
    expect(r[5]![0]!.text).toBe('🔔 Звук: лише важливе');
    expect(r[5]![1]!.text).toBe('🧹 Старі зміни —');
    expect(r[6]![0]!.text).toBe('👥 Питання від сусідів —');
    expect(r[7]![0]!.text).toBe('📤✅ Кнопки «Попередити сусідів»');
    // «Звук: вимкнено» — без ✅ (§6.2).
    expect(rows(settingsKb(withSettings({ soundMode: 'off' })))[5]![0]!.text).toBe(
      '🔔 Звук: вимкнено',
    );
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