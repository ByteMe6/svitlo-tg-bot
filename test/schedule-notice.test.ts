// Сповіщення про графік: єдина сутність ScheduleNotification, HTML-форматування,
// картинки з LRU-кешем та єдиний sender (caption <= 1024 / fallback).
import { describe, it, expect, beforeEach } from 'vitest';
import { InlineKeyboard } from 'grammy';
import {
  CAPTION_LIMIT,
  buildScheduleNotification,
  cardImage,
  dayImage,
  formatGroupMorningHtml,
  formatMorningHtml,
  formatNeighborAlertHtml,
  formatQuietDayHtml,
  formatReminderHtml,
  formatRepairPlannedHtml,
  formatRepairUrgentHtml,
  formatReturnHtml,
  formatWeeklyHtml,
  morningImageSpec,
  sendScheduleNotification,
  visibleHtmlLength,
  type ScheduleNotification,
} from '../src/notify/schedule-notice.js';
import { LruCache } from '../src/notify/image-cache.js';
import type { QueueId, TimeRange } from '../src/model/types.js';

const RANGES: TimeRange[] = [{ start: '14:00', end: '18:00' }];

describe('visibleHtmlLength (ліміт caption 1024)', () => {
  it('не рахує HTML-теги й декодує entity як один символ', () => {
    const html = '<b>Черга &lt;1&gt;</b>\n<blockquote>14:00–18:00 &amp; далі</blockquote>';
    const plain = 'Черга <1>\n14:00–18:00 & далі';
    expect(visibleHtmlLength(html)).toBe(plain.length);
  });

  it('межа 1024 — рівно ліміт влазить, 1025 — ні', () => {
    expect(visibleHtmlLength(`<b>${'a'.repeat(1024)}</b>`)).toBe(CAPTION_LIMIT);
    expect(visibleHtmlLength(`<b>${'a'.repeat(1025)}</b>`)).toBe(CAPTION_LIMIT + 1);
  });
});

describe('HTML-форматування текстів каталогу', () => {
  it('reminder: жирний заголовок + blockquote з деталями, екранування', () => {
    const html = formatReminderHtml('uk', 'Черга <2.2>', '14:00–18:00', 30, false);
    expect(html).toContain('<b>⏰ Через 30 хв відключення</b>');
    expect(html).toContain('<blockquote>Черга &lt;2.2&gt;: 14:00–18:00</blockquote>');
    expect(html).not.toContain('<2.2>');
  });

  it('return: жирний заголовок + blockquote до часу', () => {
    const html = formatReturnHtml('uk', 'Черга 1.1', 10, '18:00', false);
    expect(html).toContain('<b>💡 Черга 1.1: за 10 хв світло має повернутися</b>');
    expect(html).toContain('<blockquote>Відключення за графіком до 18:00.</blockquote>');
  });

  it('morning: заголовок, курсивна дата, рядки графіка у blockquote', () => {
    const html = formatMorningHtml('uk', {
      dateHuman: '15 грудня',
      updatedLabel: '07:30',
      queueLines: ['🔴 Черга 1: 14:00–18:00'],
    });
    expect(html).toContain('<b>☀️ Доброго ранку! Графік на сьогодні</b>');
    expect(html).toContain('<i>15 грудня · оновлено 07:30</i>');
    expect(html).toContain('<blockquote>🔴 Черга 1: 14:00–18:00</blockquote>');
  });

  it('weekly: жирний заголовок і blockquote на кожен блок черги', () => {
    const html = formatWeeklyHtml('uk', {
      rangeHuman: '7 грудня – 13 грудня',
      blocks: ['Черга 1: 12 год без світла', '🟢 Черга 2: відключень не було'],
    });
    expect(html).toContain('<b>📊 Підсумок тижня · 7 грудня – 13 грудня</b>');
    expect(html).toContain('<blockquote>Черга 1: 12 год без світла</blockquote>');
    expect(html).toContain('<blockquote>🟢 Черга 2: відключень не було</blockquote>');
  });

  it('groupMorning: заголовок + blockquote на кожну групу', () => {
    const html = formatGroupMorningHtml('uk', '15 грудня', '08:00', [
      '🔴 Група 1.1: 14:00–18:00',
      '🟢 Група 2.1: без відключень',
    ]);
    expect(html).toContain('<b>☀️ Графік на 15 грудня · оновлено 08:00</b>');
    expect(html).toContain('<blockquote>🔴 Група 1.1: 14:00–18:00</blockquote>');
    expect(html).toContain('<blockquote>🟢 Група 2.1: без відключень</blockquote>');
  });

  it('quietDay: HTML з жирним заголовком', () => {
    const html = formatQuietDayHtml('uk');
    expect(html).toContain('<b>📭 Сьогодні відключень за графіком не передбачено.</b>');
    expect(html).toContain('<blockquote>');
  });

  it('ремонти та сусідські питання екранують HTML-спецсимволи', () => {
    const planned = formatRepairPlannedHtml('uk', {
      label: '<Дім>',
      address: 'вул. A & B, 1',
      dateHuman: '16 грудня',
      fromHhmm: '09:00',
      toHhmm: '16:00',
    });
    expect(planned).toContain('<b>🛠 Завтра планові роботи ДТЕК</b>');
    expect(planned).toContain('&lt;Дім&gt;');
    expect(planned).toContain('A &amp; B');
    expect(planned).not.toContain('<Дім>');

    const urgent = formatRepairUrgentHtml('uk', {
      kind: 'emergency',
      label: 'Дім',
      address: 'вул. Тестова, 5',
      toHhmm: '20:00',
    });
    expect(urgent).toContain('<blockquote>');
    expect(urgent).toContain('аварію');

    const neighbor = formatNeighborAlertHtml('uk', '1.1' as QueueId, 5, 'вул. <X>', null);
    expect(neighbor).toContain('<b>👥 Черга 1.1: сусіди повідомляють, що світла немає</b>');
    expect(neighbor).toContain('вул. &lt;X&gt;');
  });
});

describe('LruCache для картинок', () => {
  it('витісняє найстаріший запис і освіжає використаний', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // 'a' стає свіжим, найстаріший тепер 'b'
    cache.set('c', 3); // витісняє 'b'
    expect(cache.has('b')).toBe(false);
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('ключ залежить від вмісту картинки', () => {
    const a = cardImage({
      lang: 'uk',
      which: 'today',
      date: '2026-12-24',
      updated: '18:05',
      queue: '1.1' as QueueId,
      label: null,
      ranges: RANGES,
    });
    const b = cardImage({
      lang: 'uk',
      which: 'today',
      date: '2026-12-24',
      updated: '18:05',
      queue: '1.1' as QueueId,
      label: null,
      ranges: [{ start: '14:00', end: '19:00' }],
    });
    const n1 = buildScheduleNotification({ chatId: 1, kind: 'schedule_change', html: 'x', image: a });
    const n2 = buildScheduleNotification({ chatId: 2, kind: 'schedule_change', html: 'y', image: a });
    const n3 = buildScheduleNotification({ chatId: 3, kind: 'schedule_change', html: 'z', image: b });
    // Однаковий вміст → той самий Buffer із кешу (без повторного рендера).
    expect(n1.image).toBeDefined();
    expect(n1.image).toBe(n2.image);
    expect(n1.imageMode).toBe('card');
    expect(n3.image).not.toBe(n1.image);
    // PNG-сигнатура.
    expect(n1.image!.subarray(0, 4).toString('hex')).toBe('89504e47');
  });
});

describe('morningImageSpec', () => {
  const day = {
    date: '2026-12-24',
    updatedAt: '08:00',
    ranges: { '1.1': RANGES, '2.1': [] },
    source: 'yasno',
    fetchedAt: new Date('2026-12-24T08:00:00Z'),
  } as const;

  it('одна черга — картка; кілька — денна діаграма', () => {
    const one = morningImageSpec({
      lang: 'uk',
      date: '2026-12-24',
      day: { ...day, ranges: { '1.1': RANGES } },
      updated: '08:00',
      queues: ['1.1' as QueueId],
      labelFor: () => '🏠 Дім',
    });
    expect(one?.mode).toBe('card');
    const many = morningImageSpec({
      lang: 'uk',
      date: '2026-12-24',
      day: { ...day, ranges: { '1.1': RANGES, '2.1': [] } },
      updated: '08:00',
      queues: ['1.1' as QueueId, '2.1' as QueueId],
      labelFor: () => null,
      nowHhmm: '08:05',
    });
    expect(many?.mode).toBe('day');
  });

  it('без графіка або без черг — null', () => {
    expect(
      morningImageSpec({
        lang: 'uk',
        date: '2026-12-24',
        day: null,
        updated: null,
        queues: ['1.1' as QueueId],
        labelFor: () => null,
      }),
    ).toBeNull();
    expect(
      morningImageSpec({
        lang: 'uk',
        date: '2026-12-24',
        day: { ...day, ranges: {} },
        updated: null,
        queues: [],
        labelFor: () => null,
      }),
    ).toBeNull();
  });
});

describe('sendScheduleNotification — єдиний sender', () => {
  type Call = { method: string; args: unknown[] };
  let calls: Call[];
  let api: Parameters<typeof sendScheduleNotification>[0];

  beforeEach(() => {
    calls = [];
    let seq = 0;
    const record = (method: string) => async (...args: unknown[]) => {
      calls.push({ method, args });
      seq += 1;
      return { message_id: seq };
    };
    api = {
      sendMessage: record('sendMessage'),
      sendPhoto: record('sendPhoto'),
    } as unknown as Parameters<typeof sendScheduleNotification>[0];
  });

  it('без картинки — sendMessage з parse_mode HTML, silent і клавіатурою', async () => {
    const kb = new InlineKeyboard().text('X', 'x');
    const notice: ScheduleNotification = {
      chatId: 42,
      kind: 'reminder',
      html: '<b>Привіт</b>',
      keyboard: kb,
      silent: true,
    };
    const res = await sendScheduleNotification(api, notice);
    expect(res).toEqual({ messageId: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('sendMessage');
    expect(calls[0]!.args[0]).toBe(42);
    expect(calls[0]!.args[1]).toBe('<b>Привіт</b>');
    expect(calls[0]!.args[2]).toMatchObject({
      parse_mode: 'HTML',
      disable_notification: true,
      reply_markup: kb,
    });
  });

  it('картинка + короткий текст — photo з caption HTML', async () => {
    const notice = buildScheduleNotification({
      chatId: 42,
      kind: 'schedule_change',
      html: '<b>Зміна</b>',
      image: dayImage({
        lang: 'uk',
        which: 'today',
        date: '2026-12-24',
        updated: '18:05',
        ranges: { '1.1': RANGES },
      }),
      silent: true,
    });
    const res = await sendScheduleNotification(api, notice);
    expect(res).toEqual({ messageId: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('sendPhoto');
    expect(calls[0]!.args[2]).toMatchObject({
      caption: '<b>Зміна</b>',
      parse_mode: 'HTML',
      disable_notification: true,
    });
  });

  it('довгий текст (>1024) — фото окремо, потім HTML-текст з клавіатурою', async () => {
    const kb = new InlineKeyboard().text('X', 'x');
    const longHtml = `<b>${'а'.repeat(1100)}</b>`;
    const notice = buildScheduleNotification({
      chatId: 42,
      kind: 'group_morning',
      html: longHtml,
      keyboard: kb,
      image: dayImage({
        lang: 'uk',
        which: 'today',
        date: '2026-12-24',
        updated: null,
        ranges: { '1.1': RANGES },
      }),
    });
    const res = await sendScheduleNotification(api, notice);
    expect(res).toEqual({ messageId: 2, photoMessageId: 1 });
    expect(calls.map((c) => c.method)).toEqual(['sendPhoto', 'sendMessage']);
    expect((calls[0]!.args[2] as Record<string, unknown>).caption).toBeUndefined();
    expect(calls[1]!.args[2]).toMatchObject({
      parse_mode: 'HTML',
      reply_markup: kb,
    });
  });
});
