// Закріплений статус (§9.15) + налаштування груп («👥 Групи»):
// картинка в статусі, окремі налаштування груп, довідка про розробника.

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GROUP_SETTINGS,
  DEFAULT_SETTINGS,
  isGroupChatId,
  loadGroupSettings,
  loadSettings,
} from '../src/bot/settings.js';
import {
  groupListKb,
  groupSettingsKb,
  moreKb,
  parseGroupCallback,
  settingsKb,
} from '../src/bot/keyboards.js';
import * as T from '../src/bot/texts.js';
import * as RU from '../src/bot/texts-ru.js';

type KbBtn = { text: string; callback_data?: string; url?: string };
type KbShape = { inline_keyboard: KbBtn[][] };

const rows = (kb: unknown): KbBtn[][] => (kb as KbShape).inline_keyboard;
const pairs = (row: KbBtn[]): [string, string | undefined][] =>
  row.map((b) => [b.text, b.callback_data]);

describe('налаштування «Картинка в закріпленому статусі»', () => {
  it('pinnedImage у дефолтах — увімкнено', () => {
    expect(DEFAULT_SETTINGS.pinnedImage).toBe(true);
    expect(loadSettings({}).pinnedImage).toBe(true);
    expect(loadSettings({ pinnedImage: false }).pinnedImage).toBe(false);
    expect(loadSettings({ pinnedImage: 'yes' }).pinnedImage).toBe(true);
  });

  it('кнопка в розділі «Сповіщення» поруч зі статусом у закріпі', () => {
    const r = rows(settingsKb(DEFAULT_SETTINGS, 'uk', 'notify'));
    const flat = r.flat();
    const pinned = flat.find((b) => b.callback_data === 'set:pinnedStatus');
    const image = flat.find((b) => b.callback_data === 'set:pinnedImage');
    expect(pinned?.text).toBe('📌✅ Статус у закріпі');
    expect(image?.text).toBe('🖼✅ Картинка в закріпленому статусі');
  });
});

describe('налаштування групи (chat_state)', () => {
  it('дефолти групи: статус і картинка увімкнені', () => {
    expect(DEFAULT_GROUP_SETTINGS).toEqual({
      pinnedStatus: true,
      pinnedImage: true,
      lang: null,
      firstNotifyTime: '08:00',
      notifyChanges: true,
    });
    expect(loadGroupSettings(null)).toEqual(DEFAULT_GROUP_SETTINGS);
    expect(loadGroupSettings({})).toEqual(DEFAULT_GROUP_SETTINGS);
  });

  it('розбір JSON: лише булеві поля й мова', () => {
    expect(loadGroupSettings({ pinnedStatus: false })).toEqual({
      ...DEFAULT_GROUP_SETTINGS,
      pinnedStatus: false,
    });
    expect(loadGroupSettings({ pinnedImage: false, lang: 'ru' })).toEqual({
      ...DEFAULT_GROUP_SETTINGS,
      pinnedImage: false,
      lang: 'ru',
    });
    expect(loadGroupSettings({ pinnedImage: 'no', lang: 'pl' })).toEqual(DEFAULT_GROUP_SETTINGS);
    // Час першого оповіщення й окремі повідомлення про зміни.
    expect(loadGroupSettings({ firstNotifyTime: null, notifyChanges: false })).toEqual({
      ...DEFAULT_GROUP_SETTINGS,
      firstNotifyTime: null,
      notifyChanges: false,
    });
    expect(loadGroupSettings({ firstNotifyTime: '07:30' }).firstNotifyTime).toBe('07:30');
    expect(loadGroupSettings({ firstNotifyTime: '25:99' }).firstNotifyTime).toBe('08:00');
  });

  it('isGroupChatId: групи — від’ємні id, приватні — додатні', () => {
    expect(isGroupChatId(-1001234567890)).toBe(true);
    expect(isGroupChatId(42)).toBe(false);
  });
});

describe('callback-и налаштувань груп', () => {
  it('parseGroupCallback — усі дії', () => {
    expect(parseGroupCallback('gset:list')).toEqual({ action: 'list' });
    expect(parseGroupCallback('gset:back')).toEqual({ action: 'back' });
    expect(parseGroupCallback('gset:open:-100123')).toEqual({ action: 'open', chatId: -100123 });
    expect(parseGroupCallback('gset:toggle:-100123:pinnedStatus')).toEqual({
      action: 'toggle',
      chatId: -100123,
      field: 'pinnedStatus',
    });
    expect(parseGroupCallback('gset:toggle:-100123:pinnedImage')).toEqual({
      action: 'toggle',
      chatId: -100123,
      field: 'pinnedImage',
    });
    expect(parseGroupCallback('gset:toggle:-100123:notifyChanges')).toEqual({
      action: 'toggle',
      chatId: -100123,
      field: 'notifyChanges',
    });
    expect(parseGroupCallback('gset:time:-100123')).toEqual({
      action: 'time',
      chatId: -100123,
    });
  });

  it('parseGroupCallback — некоректні дані', () => {
    expect(parseGroupCallback('set:pinnedStatus')).toBeNull();
    expect(parseGroupCallback('gset:toggle:abc:pinnedStatus')).toBeNull();
    expect(parseGroupCallback('gset:toggle:123:unknown')).toBeNull();
    expect(parseGroupCallback('gset:open:123:extra')).toBeNull();
  });

  it('callback-и коротші за 64 байти', () => {
    const data = 'gset:toggle:-1001234567890:pinnedStatus';
    expect(Buffer.byteLength(data, 'utf8')).toBeLessThan(64);
  });
});

describe('сітки налаштувань груп', () => {
  it('groupListKb — кнопка на групу + «⬅️ Назад»', () => {
    const r = rows(groupListKb([{ chatId: '-1001', title: 'Будинок 5' }], 'uk'));
    expect(pairs(r[0]!)).toEqual([['Будинок 5', 'gset:open:-1001']]);
    expect(r[r.length - 1]).toEqual([{ text: T.BACK_BTN, callback_data: 'set:back' }]);
  });

  it('groupListKb — фолбек-назва, коли заголовка немає', () => {
    const r = rows(groupListKb([{ chatId: '-1001', title: '' }], 'uk'));
    expect(r[0]![0]!.text).toBe('Група -1001');
  });

  it('groupSettingsKb — два перемикачі й «⬅️ Назад»', () => {
    const r = rows(
      groupSettingsKb(
        -1001,
        { ...DEFAULT_GROUP_SETTINGS, pinnedImage: false, firstNotifyTime: null, notifyChanges: false },
        'uk',
      ),
    );
    expect(pairs(r[0]!)).toEqual([
      ['📌✅ Статус у закріпленому повідомленні', 'gset:toggle:-1001:pinnedStatus'],
    ]);
    expect(pairs(r[1]!)).toEqual([
      ['🖼 Картинка в закріпленому статусі —', 'gset:toggle:-1001:pinnedImage'],
    ]);
    expect(pairs(r[2]!)).toEqual([['⏰ Перше оповіщення: вимкнено', 'gset:time:-1001']]);
    expect(pairs(r[3]!)).toEqual([
      ['📣 Оповіщати про зміни графіка —', 'gset:toggle:-1001:notifyChanges'],
    ]);
    expect(r[r.length - 1]).toEqual([{ text: T.BACK_BTN, callback_data: 'gset:list' }]);
  });
});

describe('тексти екранів груп', () => {
  it('groupSettingsText — назва, id і перемикачі', () => {
    const text = T.groupSettingsText('Будинок 5', -1001, {
      pinnedStatus: false,
      pinnedImage: true,
      lang: null,
      firstNotifyTime: '09:00',
      notifyChanges: true,
    });
    expect(text).toContain('👥 Будинок 5');
    expect(text).toContain('ID чату: -1001');
    expect(text).toContain('📌 Статус у закріпленому повідомленні: вимкнено');
    expect(text).toContain('🖼 Картинка в закріпленому статусі: увімкнено');
    expect(text).toContain('⏰ Перше оповіщення щодня: 09:00');
    expect(text).toContain('📣 Оповіщати про зміни графіка окремими повідомленнями: увімкнено');
  });

  it('GROUPS_SCREEN / GROUPS_EMPTY — ключові рядки', () => {
    expect(T.GROUPS_SCREEN).toContain('👥 Групи');
    expect(T.GROUPS_EMPTY).toContain('👥 Групи');
    expect(T.GROUP_FALLBACK_TITLE('-1001')).toBe('Група -1001');
  });
});

describe('«☰ Ще» → розробник', () => {
  it('кнопка — callback, а не URL', () => {
    const r = rows(moreKb('', 'uk'));
    const btn = r.flat().find((b) => b.callback_data === 'more:developer');
    expect(btn?.text).toBe(T.MORE_DEVELOPER);
    expect(btn?.url).toBeUndefined();
  });

  it('довідка містить розробника, GitHub і сайт', () => {
    expect(T.MORE_DEVELOPER_TEXT).toContain('https://t.me/Samedy_y');
    expect(T.MORE_DEVELOPER_TEXT).toContain('https://github.com/ByteMe6');
    expect(T.MORE_DEVELOPER_TEXT).not.toContain('https://github.com/ByteMe6/svitlo-tg-bot');
    expect(T.MORE_DEVELOPER_TEXT).toContain('https://samedy.xyz/');
  });

  it('HTML-текст не містить необроблених «<» поза тегами', () => {
    const withoutTags = T.MORE_DEVELOPER_TEXT.replace(/<\/?[a-z]+(\s[^>]*)?>/g, '');
    expect(withoutTags).not.toContain('<');
    expect(withoutTags).not.toContain('>');
  });

  it('український і російський екрани містять посилання на графік Запоріжжя', () => {
    for (const text of [T.MORE_DEVELOPER_TEXT, RU.MORE_DEVELOPER_TEXT]) {
      expect(text).toContain('href="https://t.me/CheckEnergyZPBot"');
      expect(text).toContain('href="https://checkenergy.zp.ua"');
    }
  });
});

describe('dedupeKnownGroups (група не дублюється після підвищення бота до адміна)', () => {
  it('лишає свіжіший запис із тим самим заголовком', async () => {
    const { dedupeKnownGroups } = await import('../src/bot/handlers.js');
    const out = dedupeKnownGroups({
      '-111': { title: 'Будинок 5', at: '2026-12-22T10:00:00Z' },
      '-100222': { title: 'Будинок 5', at: '2026-12-22T10:05:00Z' },
      '-333': { title: 'Будинок 6', at: '2026-12-22T09:00:00Z' },
    });
    expect(Object.keys(out).sort()).toEqual(['-100222', '-333']);
    expect(out['-100222']!.title).toBe('Будинок 5');
  });

  it('при однаковому часі віддає перевагу супергрупі (-100…)', async () => {
    const { dedupeKnownGroups } = await import('../src/bot/handlers.js');
    const out = dedupeKnownGroups({
      '-111': { title: 'Дім', at: '2026-12-22T10:00:00Z' },
      '-100222': { title: 'Дім', at: '2026-12-22T10:00:00Z' },
    });
    expect(Object.keys(out)).toEqual(['-100222']);
  });
});


describe('HTML-форматування закріпленого статусу', () => {
  const base = {
    queue: '4.1' as const,
    label: 'Дім',
    todayRanges: [
      { start: '08:00', end: '10:30' },
      { start: '16:00', end: '17:00' },
    ],
    updated: '21:30',
  };

  it('UK: статус жирним, адреса без подвійного 🏠, сьогодні й завтра в цитатах', () => {
    const text = T.statusTextHtml({
      ...base,
      status: { kind: 'outage', untilMin: 1020, lightUntilMin: 960, moreOutagesToday: false },
      tomorrowRanges: [{ start: '08:00', end: '10:00' }],
    });
    expect(text).toContain('<b>Немає світла</b> · до 17:00');
    expect(text).toContain('🏠 Дім · Черга 4.1');
    expect(text).not.toContain('🏠 🏠');
    expect(text).toContain('📅 <b>Сьогодні</b>');
    expect(text).toContain('<blockquote>🔴 без світла <b>08:00 – 10:30, 16:00 – 17:00</b></blockquote>');
    expect(text).toContain('📅 <b>Завтра</b>');
    expect(text).toContain('<blockquote>🔴 без світла <b>08:00 – 10:00</b></blockquote>');
    expect(text).toContain('<i>Оновлено 21:30 · Yasno</i>');
  });

  it('RU: той самий паритет форматів', async () => {
    const TR = await import('../src/bot/texts-ru.js');
    const text = TR.statusTextHtml({
      ...base,
      status: {
        kind: 'power',
        next: { startMin: 960, endMin: 1020 },
      },
      tomorrowRanges: [],
    } as never);
    expect(text).toContain('<b>Свет есть</b> · отключат в 16:00');
    expect(text).toContain('🏠 Дом · Очередь 4.1');
    expect(text).toContain('<blockquote>🔴 без света <b>08:00 – 10:30, 16:00 – 17:00</b></blockquote>');
    expect(text).toContain('📅 <b>Завтра:</b> 🟢 отключений нет');
  });

  it('порожній графік сьогодні — зелена цитата без «Світло є» двічі', () => {
    const text = T.statusTextHtml({
      ...base,
      todayRanges: [],
      status: { kind: 'power', next: null },
      tomorrowRanges: null,
    });
    expect(text).toContain('🟢 <b>Світло є</b> · до кінця дня відключень немає');
    expect(text).not.toContain('Світло є. Наступне');
    expect(text).toContain('📅 <b>Завтра:</b> графіка ще немає');
  });
});

describe('картка-графік однієї черги', () => {
  it('портретна й читабельна (висота > половини ширини)', async () => {
    const { renderKyivStatusCard } = await import('../src/notify/channel-image.js');
    const png = renderKyivStatusCard({
      title: 'Графік відключень на сьогодні',
      subtitle: '23 грудня · оновлено 21:30',
      queue: '4.1',
      label: '🏠 Дім',
      ranges: [{ start: '08:00', end: '10:30' }],
      lang: 'uk',
    });
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    expect(w).toBe(1080);
    expect(h).toBeGreaterThan(w * 0.55);
  });
});
