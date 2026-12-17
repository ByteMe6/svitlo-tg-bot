// Джерело `zoe_channel` (ТЗ §3.2): РЕЗЕРВ — https://t.me/s/Zaporizhzhyaoblenergo_news
// (канал ЗОЕ, лише читаємо; наш @checkenergy_zp ніколи не парсимо).
// - GET HTML-прев'ю, беремо повідомлення, що містять графік ГПВ;
// - обидва формати: «1.1: 05:30–10:30, …» та «Черга 1.1» + «з 05:30 до 10:30»;
// - дата з тексту (13.12.2026 / 13 грудня / ГПВ НА 13 ГРУДНЯ / завтра, 13 грудня),
//   якщо немає — сьогодні (Europe/Kyiv);
// - повідомлення про ГОП ігноруємо; без жодного інтервалу — теж;
// - не частіше одного запиту на 60 с і лише поки сайт лежить (етап 5, §10.12.3).

import * as cheerio from 'cheerio';
import type { DaySchedule } from '../model/types.js';
import { isQueueId } from '../model/types.js';
import { fetchText } from './http.js';
import { blockText, findDate, parseQueueLines, scheduleLines } from './parse-common.js';
import type { Source, SourceFetchOpts } from './types.js';

const CHANNEL_URL = 'https://t.me/s/Zaporizhzhyaoblenergo_news';

/** Ознака «це повідомлення — графік ГПВ», а не анонс/новина/ГОП. */
function looksLikeGpv(text: string): boolean {
  if (/обмеження\s+потужності|\bгоп\b/i.test(text) && !/гпв|відключенн/i.test(text)) {
    return false; // лише ГОП — ігноруємо
  }
  return /гпв|графік\s+відключен|відключення\s+електропостачання/i.test(text);
}

/**
 * Розпарсити HTML-прев'ю каналу. Повертає графіки за [today, today+1];
 * на одну дату — найновіше повідомлення (в прев'ю згори старіші).
 * Чиста функція — тести на фікстурах без мережі.
 */
export function parseChannelHtml(
  html: string,
  today: string,
  fetchedAt: Date = new Date(),
): DaySchedule[] {
  const $ = cheerio.load(html);
  const byDate = new Map<string, DaySchedule>();

  const messages: string[] = [];
  $('.tgme_widget_message').each((_i, el) => {
    const $msg = $(el);
    const $text = $msg.find('.tgme_widget_message_text').first();
    if ($text.length === 0) return;
    const text = blockText($, $text);
    if (text.trim()) messages.push(text);
  });

  // ідемо з кінця — від найновіших
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = messages[i] as string;
    if (!looksLikeGpv(text)) continue;

    const lines = scheduleLines(text);
    const ranges = parseQueueLines(lines);
    const valid = Object.keys(ranges).filter(
      (q) => isQueueId(q) && (ranges[q] ?? []).length > 0,
    );
    if (valid.length === 0) continue; // ТЗ §3.2: без інтервалів — ігнорувати

    const date = findDate(text, today) ?? today; // ТЗ §3.2: немає дати — сьогодні
    const tomorrow = addDaysUtc(today, 1);
    if (date !== today && date !== tomorrow) continue;
    if (byDate.has(date)) continue; // уже є новіше для цієї дати

    byDate.set(date, {
      date,
      updatedAt: null, // у каналі позначки «оновлено HH:MM» немає
      ranges,
      source: 'zoe_channel',
      fetchedAt,
    });
  }

  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

function addDaysUtc(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const zoeChannelSource: Source = {
  name: 'zoe_channel',

  async fetch(opts: SourceFetchOpts): Promise<DaySchedule[]> {
    const html = await fetchText(CHANNEL_URL, { timeoutMs: opts.timeoutMs });
    const schedules = parseChannelHtml(html, opts.today);
    if (schedules.length === 0) {
      throw new Error('zoe_channel: в каналі немає валідного ГПВ на сьогодні/завтра');
    }
    return schedules;
  },
};
