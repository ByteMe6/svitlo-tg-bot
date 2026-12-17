// Джерело `zoe_site` (ТЗ §3.1): https://www.zoe.com.ua/outage/
// - браузерний User-Agent (без нього 403/заглушка);
// - ETag/Last-Modified немає → завжди повна сторінка, порівнюємо нормалізовані
//   інтервали (фінгерпринт робить watcher, етап 5);
// - ГОП ігноруємо повністю, беремо лише ГПВ для населення;
// - валідація: ≥1 черга і ≥1 інтервал, інакше джерело невдале;
// - увесь парсинг — у цьому файлі (+ parse-common.ts), тести на фікстурах.

import * as cheerio from 'cheerio';
import type { DaySchedule, QueueId } from '../model/types.js';
import { isQueueId } from '../model/types.js';
import { fetchText } from './http.js';
import { blockText, findDate, findUpdatedAt, parseQueueLines, scheduleLines } from './parse-common.js';
import type { Source, SourceFetchOpts } from './types.js';

const SITE_URL = 'https://www.zoe.com.ua/outage/';

/**
 * Розпарсити HTML сторінки. Повертає графіки за [today, today+1] (макс. 2:
 * сьогодні і, якщо ЗОЕ вже опублікувала, завтра — ТЗ §2.2). Стаття без
 * жодної валідної черги/інтервалу ігнорується; на одну дату — найновіша
 * (стрінка віддає статті згори вниз, від новіших до старіших).
 *
 * Чиста функція — тести на фікстурах без мережі.
 */
export function parseSiteHtml(
  html: string,
  today: string,
  fetchedAt: Date = new Date(),
): DaySchedule[] {
  const $ = cheerio.load(html);
  const byDate = new Map<string, DaySchedule>();

  $('article').each((_i, el) => {
    const $article = $(el);
    const text = blockText($, $article);
    const heading = $article.find('h1, h2').first().text();

    const lines = scheduleLines(text);
    const ranges = parseQueueLines(lines);
    const queues = Object.keys(ranges).filter((q) => isQueueId(q) && (ranges[q as QueueId] ?? []).length > 0);
    if (queues.length === 0) return; // ТЗ §3.1: <1 черги → стаття не графік

    // дата: спершу з заголовка («ГПВ НА 14 ГРУДНЯ»), потім з усього тексту
    const date = findDate(heading, today) ?? findDate(text, today) ?? today;
    // інтервал, який нас цікавить: сьогодні або завтра
    if (date !== today && date !== tomorrowOf(today)) return;
    if (byDate.has(date)) return; // уже є новіша для цієї дати

    byDate.set(date, {
      date,
      updatedAt: findUpdatedAt(heading) ?? findUpdatedAt(text),
      ranges,
      source: 'zoe_site',
      fetchedAt,
    });
  });

  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** today+1 день (UTC-арифметика, без ДСТ). */
function tomorrowOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const zoeSiteSource: Source = {
  name: 'zoe_site',

  async fetch(opts: SourceFetchOpts): Promise<DaySchedule[]> {
    const html = await fetchText(SITE_URL, { timeoutMs: opts.timeoutMs });
    const schedules = parseSiteHtml(html, opts.today);
    if (schedules.length === 0) {
      throw new Error('zoe_site: на сторінці немає валідного ГПВ (за замовчуванням — заглушка/старий графік)');
    }
    return schedules;
  },
};
