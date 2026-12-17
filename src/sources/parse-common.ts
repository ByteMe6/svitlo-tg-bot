// Спільна логіка парсингу графіка (ТЗ §3.1, §3.2):
// - черги: «1.1» / «Черга 1.1»;
// - інтервали: «05:30 – 10:30», «05:30–10:30», «05:30-10:30»,
//   «з 05:30 до 10:30» (дефіс/тире `–—-` або «до», пробіли довільні);
// - кілька інтервалів через кому;
// - дати: «13.12.2026», «13 грудня», «ГПВ НА 13 ГРУДНЯ», «завтра, 13 грудня».
// ГОП (обмеження потужності для бізнесу) ігнорується повністю — лише ГПВ для
// населення (ТЗ §3.1, §3.2).

import type { CheerioAPI, Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { isQueueId, type QueueId, type TimeRange } from '../model/types.js';
import { diffDays } from '../core/time.js';

/**
 * Текст елементу з перетворенням <br> і кінців блочних елементів на розрив
 * рядка — щоб кожна черга/інтервал був окремим рядком незалежно від верстки
 * (`<br/>` в одному `<p>` або окремі `<p>`/`<li>` на кожен рядок).
 */
export function blockText($: CheerioAPI, $el: Cheerio<AnyNode>): string {
  $el.find('br').replaceWith('\n');
  $el.find('p, div, li, tr, h1, h2, h3, h4, ul, ol, table, section, blockquote').each(
    (_i, node) => {
      $(node).append('\n');
    },
  );
  return $el.text();
}

const MONTHS: Record<string, number> = {
  січня: 1,
  лютого: 2,
  березня: 3,
  квітня: 4,
  травня: 5,
  червня: 6,
  липня: 7,
  серпня: 8,
  вересня: 9,
  жовтня: 10,
  листопада: 11,
  грудня: 12,
};

const MONTH_RE = new RegExp(`(${Object.keys(MONTHS).join('|')})`, 'i');

const TIME = '(\\d{1,2}):(\\d{2})';
// «05:30 – 10:30» / «05:30–10:30» / «05:30-10:30» / «05:30 — 10:30»
const DASH_RANGE = new RegExp(`${TIME}\\s*[–—-]\\s*${TIME}`);
// «з 05:30 до 10:30» / «05:30 до 10:30»
const DO_RANGE = new RegExp(`${TIME}\\s*до\\s*${TIME}`);

function normTime(h: string, m: string): string | null {
  const hh = Number(h);
  const mm = Number(m);
  if (mm > 59) return null;
  if (hh > 24 || (hh === 24 && mm !== 0)) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function rangeFrom(match: RegExpExecArray): TimeRange | null {
  const start = normTime(match[1] as string, match[2] as string);
  const end = normTime(match[3] as string, match[4] as string);
  if (!start || !end || end <= start) return null; // «10:30 – 05:30» — такого не буває
  return { start, end };
}

/** Перший інтервал у рядку; null якщо немає. */
export function firstRange(text: string): TimeRange | null {
  const m = DASH_RANGE.exec(text) ?? DO_RANGE.exec(text);
  return m ? rangeFrom(m) : null;
}

/** Усі інтервали з рядка (через кому), унікальні, відсортовані. */
export function allRanges(text: string): TimeRange[] {
  const out: TimeRange[] = [];
  // зрізаємо префікс черги («Черга 1.1:», «1.1:»), щоб номер черги не збив парсинг
  const body = text.replace(/^\s*(?:[^0-9\n]*?)?(черга\s*)?\d\.\d\s*:\s*/i, '');
  let rest = body;
  for (;;) {
    const m = DASH_RANGE.exec(rest) ?? DO_RANGE.exec(rest);
    if (!m) break;
    const r = rangeFrom(m);
    rest = rest.slice(m.index + m[0].length);
    if (r && !out.some((x) => x.start === r.start && x.end === r.end)) out.push(r);
  }
  out.sort((a, b) => (a.start < b.start ? -1 : 1));
  return out;
}

/**
 * Розпарсити «рядки графіка» у ranges. Підтримка форматів ТЗ §3.2:
 *  1) «1.1: 05:30–10:30, 14:30–19:30» (кожен рядок — черга);
 *  2) «Черга 1.1» на рядку + «з 05:30 до 10:30» / «05:30 – 10:30» нижче.
 * Рядки без інтервалів ігноруються; невідомі черги — теж.
 */
export function parseQueueLines(lines: string[]): Partial<Record<QueueId, TimeRange[]>> {
  const ranges: Partial<Record<QueueId, TimeRange[]>> = {};
  let currentQueue: QueueId | null = null;

  const add = (q: QueueId, r: TimeRange): void => {
    const list = ranges[q] ?? [];
    if (!list.some((x) => x.start === r.start && x.end === r.end)) list.push(r);
    ranges[q] = list;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // «Черга 1.1» (± емодзі/двокрапка/інтервали в тому ж рядку)
    const header = /черга\s*(\d\.\d)\s*:?\s*(.*)$/i.exec(line);
    if (header && isQueueId(header[1] as string)) {
      currentQueue = header[1] as QueueId;
      for (const r of allRanges(header[2] ?? '')) add(currentQueue, r);
      continue;
    }

    // «1.1: 05:30–10:30, …» (формат 1)
    const inline = /^\s*(\d\.\d)\s*:\s*(.*)$/.exec(line);
    if (inline && isQueueId(inline[1] as string)) {
      currentQueue = inline[1] as QueueId;
      for (const r of allRanges(inline[2] ?? '')) add(currentQueue, r);
      continue;
    }

    // рядок без номера черги — інтервали поточної черги (формат 2);
    // у рядку може бути кілька інтервалів через кому
    if (currentQueue) {
      for (const r of allRanges(line)) add(currentQueue, r);
    }
  }

  for (const q of Object.keys(ranges) as QueueId[]) {
    ranges[q]?.sort((a, b) => (a.start < b.start ? -1 : 1));
  }
  return ranges;
}

/** Згадка ГОП / обмежень потужності (ТЗ §3.1: ігнорувати повністю). */
export function mentionsGop(text: string): boolean {
  return /\bгоп\b|обмеження\s+потужності/i.test(text);
}

/**
 * Відфільтрувати рядки: прибираємо пусті, ГОП-рядки та «прогноз для
 * промисловості/бізнесу» (це не ГПВ населення).
 */
export function scheduleLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((t) => {
      if (!t) return false;
      if (mentionsGop(t)) return false;
      if (/прогноз|промисловост|бізнесу|бізнес/i.test(t)) return false;
      return true;
    });
}

/**
 * Знайти дату в тексті: «13.12.2026», «13.12», «13 грудня»,
 * «ГПВ НА 13 ГРУДНЯ», «завтра, 13 грудня». Повертає 'YYYY-MM-DD' або null.
 * `todayIso` — сьогоднішня дата (Europe/Kyiv); рік беремо з неї і підстроюємо,
 * якщо дата «занадто далеко» (грудневий пост про 1 січня тощо).
 */
export function findDate(text: string, todayIso: string): string | null {
  // Маскуємо згадки черг («Черга 1.1», «1.1:»), щоб «1.1» не стало датою 1.01
  const masked = text
    .replace(/черга\s*\d\.\d\s*:?/gi, ' ')
    .replace(/\b\d\.\d\s*:/g, ' ');

  // «13 грудня» (регістр довільний)
  const named = new RegExp(`(\\d{1,2})\\s*${MONTH_RE.source}`, 'iu');
  const nm = named.exec(masked);
  if (nm) {
    const day = Number(nm[1]);
    const month = MONTHS[(nm[2] as string).toLowerCase()];
    if (month && day >= 1 && day <= 31) {
      return withYearAdjustment(month, day, todayIso);
    }
  }

  // «13.12.2026» або «13.12»
  const numeric = /(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?!\d)/.exec(masked);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let year = Number(todayIso.slice(0, 4));
      if (numeric[3]) {
        const y = Number(numeric[3]);
        year = y < 100 ? 2000 + y : y;
      }
      const iso = makeIso(year, month, day);
      return iso ? adjustByDistance(iso, todayIso) : null;
    }
  }

  return null;
}

function makeIso(year: number, month: number, day: number): string | null {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  // валідація реальної календарної дати (напр. «31 лютого» — не існує)
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return iso;
}

/** Якщо дата >200 діб у майбутньому — минулий рік; <-200 діб — наступний. */
function adjustByDistance(iso: string, todayIso: string): string {
  const year = Number(iso.slice(0, 4));
  const forward = diffDays(todayIso, iso);
  if (forward > 200) return makeIso(year - 1, Number(iso.slice(5, 7)), Number(iso.slice(8, 10))) ?? iso;
  if (forward < -200) return makeIso(year + 1, Number(iso.slice(5, 7)), Number(iso.slice(8, 10))) ?? iso;
  return iso;
}

/** Рік для дати без року (напр. «13 грудня»): порівняно із сьогоднішнім. */
function withYearAdjustment(month: number, day: number, todayIso: string): string | null {
  const iso = makeIso(Number(todayIso.slice(0, 4)), month, day);
  return iso ? adjustByDistance(iso, todayIso) : null;
}

/** Витягнути «оновлено HH:MM» із заголовка/тексту (ТЗ §3.1). */
export function findUpdatedAt(text: string): string | null {
  const m = /оновлено\s+(\d{1,2}):(\d{2})/i.exec(text);
  return m ? normTime(m[1] as string, m[2] as string) : null;
}
