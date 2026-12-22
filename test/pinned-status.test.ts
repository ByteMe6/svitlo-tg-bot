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
    });
    expect(loadGroupSettings(null)).toEqual(DEFAULT_GROUP_SETTINGS);
    expect(loadGroupSettings({})).toEqual(DEFAULT_GROUP_SETTINGS);
  });

  it('розбір JSON: лише булеві поля й мова', () => {
    expect(loadGroupSettings({ pinnedStatus: false })).toEqual({
      pinnedStatus: false,
      pinnedImage: true,
      lang: null,
    });
    expect(loadGroupSettings({ pinnedImage: false, lang: 'ru' })).toEqual({
      pinnedStatus: true,
      pinnedImage: false,
      lang: 'ru',
    });
    expect(loadGroupSettings({ pinnedImage: 'no', lang: 'pl' })).toEqual(DEFAULT_GROUP_SETTINGS);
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
    const r = rows(groupSettingsKb(-1001, { pinnedStatus: true, pinnedImage: false, lang: null }, 'uk'));
    expect(pairs(r[0]!)).toEqual([
      ['📌✅ Статус у закріпленому повідомленні', 'gset:toggle:-1001:pinnedStatus'],
    ]);
    expect(pairs(r[1]!)).toEqual([
      ['🖼 Картинка в закріпленому статусі —', 'gset:toggle:-1001:pinnedImage'],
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
    });
    expect(text).toContain('👥 Будинок 5');
    expect(text).toContain('ID чату: -1001');
    expect(text).toContain('📌 Статус у закріпленому повідомленні: вимкнено');
    expect(text).toContain('🖼 Картинка в закріпленому статусі: увімкнено');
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
    expect(T.MORE_DEVELOPER_TEXT).toContain('https://github.com/ByteMe6/svitlo-tg-bot');
    expect(T.MORE_DEVELOPER_TEXT).toContain('https://samedy.xyz/');
  });

  it('HTML-текст не містить необроблених «<» поза тегами', () => {
    const withoutTags = T.MORE_DEVELOPER_TEXT.replace(/<\/?[a-z]+(\s[^>]*)?>/g, '');
    expect(withoutTags).not.toContain('<');
    expect(withoutTags).not.toContain('>');
  });
});
