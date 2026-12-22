// Форматування графіка та статусу (ТЗ §7.2, §7.3, §4.2.6). Чисті функції —
// без доступу до БД/мережі, тому покриті юніт-тестами.

import type { QueueId, TimeRange } from '../model/types.js';

const MONTHS_GEN = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
];

const MONTHS_GEN_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

/** 'YYYY-MM-DD' → «14 грудня» / «14 декабря» (ТЗ §4.2.6: дати без року). */
export function formatDateHuman(isoDate: string, lang: 'uk' | 'ru' = 'uk'): string {
  // exec повертає [повний збіг, рік, місяць, день] — пропускаємо перші два.
  const [, , m, d] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate) ?? [];
  const months = lang === 'ru' ? MONTHS_GEN_RU : MONTHS_GEN;
  const month = months[Number(m) - 1] ?? '';
  return `${Number(d)} ${month}`;
}

/** 'HH:MM' → хвилини від початку доби; '24:00' → 1440. */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Хвилини → 'HH:MM' ('1440' → '24:00'). */
export function fromMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Інтервал: «00:00 – 00:30» (списки) або «00:00–00:30» (нагадування) — §4.2.6. */
export function fmtRange(r: TimeRange, spaced = true): string {
  const dash = spaced ? ' – ' : '–';
  return `${r.start}${dash}${r.end}`;
}

/** Список інтервалів через ', '. */
export function fmtRanges(ranges: TimeRange[], spaced = true): string {
  return ranges.map((r) => fmtRange(r, spaced)).join(', ');
}

/** Тривалість інтервалів у хвилинах ('24:00' рахуємо як кінець доби). */
export function rangesMinutes(ranges: TimeRange[]): number {
  return ranges.reduce((sum, r) => sum + (toMinutes(r.end) - toMinutes(r.start)), 0);
}

/**
 * Поточний стан за інтервалами дня (inline §6.7, задача №3.3):
 * now всередині інтервалу → світла немає до `until` (кінець інтервалу);
 * між інтервалами → світло є до `until` (початок наступного) або весь
 * залишок доби (until = null, якщо відключень більше немає).
 */
export function currentOutageStatus(
  ranges: TimeRange[],
  nowHhmm: string,
): { on: boolean; until: string | null } {
  const now = toMinutes(nowHhmm);
  for (const r of ranges) {
    const start = toMinutes(r.start);
    const end = toMinutes(r.end);
    if (now >= start && now < end) return { on: false, until: r.end };
    if (now < start) return { on: true, until: r.start };
  }
  return { on: true, until: null };
}

/** «10 год 30 хв» / «10 ч 30 мин» / «5 год» / «5 ч» / «45 хв» / «45 мин» (ТЗ §7.2, §12). */
export function fmtDuration(mins: number, lang: 'uk' | 'ru' = 'uk'): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (lang === 'ru') {
    if (h > 0 && m > 0) return `${h} ч ${m} мин`;
    if (h > 0) return `${h} ч`;
    return `${m} мин`;
  }
  if (h > 0 && m > 0) return `${h} год ${m} хв`;
  if (h > 0) return `${h} год`;
  return `${m} хв`;
}

/** Частини доби БЕЗ відключень (доповнення до 00:00–24:00) — вигляд 2. */
export function complementRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = [...ranges]
    .map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }))
    .sort((a, b) => a.start - b.start);
  const out: TimeRange[] = [];
  let cursor = 0;
  for (const r of sorted) {
    if (r.start > cursor) {
      out.push({ start: fromMinutes(cursor), end: fromMinutes(r.start) });
    }
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < 1440) out.push({ start: fromMinutes(cursor), end: '24:00' });
  return out;
}

export type ScheduleView = 1 | 2 | 3;

/**
 * Рядок черги для «сьогодні» (ТЗ §7.2). `queueTitle` — «Черга 5.2» або
 * «Черга 5.2 (🏠 Дім)» (§4.2.7). Повертає null, якщо відключень немає
 * (тоді викликач формулює «🟢 … відключень за графіком немає.»).
 */
/** Екранування для Telegram HTML у текстах графіків. */
export function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * HTML-варіант рядка черги для екрана графіка: цитата (blockquote),
 * назва черги жирним, інтервали — жирним, тривалість курсивом.
 */
export function formatOutageLineHtml(
  queueTitle: string,
  ranges: TimeRange[],
  view: ScheduleView = 1,
  lang: 'uk' | 'ru' = 'uk',
): string {
  if (ranges.length === 0) return formatNoOutageLineHtml(queueTitle, lang);
  const dur = fmtDuration(rangesMinutes(ranges), lang);
  const noPower = lang === 'ru' ? 'без света' : 'без світла';
  const hasPower = lang === 'ru' ? 'свет есть' : 'світло є';
  const total = lang === 'ru' ? 'всего' : 'разом';
  let body = `🔴 <b>${escHtml(queueTitle)}</b>: ${noPower} <b>${escHtml(fmtRanges(ranges))}</b> (<i>${total} ${dur}</i>)`;
  if (view === 2) {
    const light = complementRanges(ranges);
    if (light.length > 0) {
      body += `\n🟢 ${hasPower}: <b>${escHtml(fmtRanges(light))}</b>`;
    }
  }
  return `<blockquote>${body}</blockquote>`;
}

/** HTML-рядок «відключень немає». */
export function formatNoOutageLineHtml(queueTitle: string, lang: 'uk' | 'ru' = 'uk'): string {
  const tail = lang === 'ru' ? 'отключений по графику нет.' : 'відключень за графіком немає.';
  return `🟢 <b>${escHtml(queueTitle)}</b>: ${tail}`;
}

export function formatOutageLine(
  queueTitle: string,
  ranges: TimeRange[],
  view: ScheduleView = 1,
  lang: 'uk' | 'ru' = 'uk',
): string | null {
  if (ranges.length === 0) return null;
  const dur = fmtDuration(rangesMinutes(ranges), lang);
  const noPower = lang === 'ru' ? 'без света' : 'без світла';
  const hasPower = lang === 'ru' ? 'свет есть' : 'світло є';
  const total = lang === 'ru' ? 'всего' : 'разом';
  const base = `🔴 ${queueTitle}: ${noPower} ${fmtRanges(ranges)} (${total} ${dur})`;
  if (view === 2) {
    const light = complementRanges(ranges);
    if (light.length > 0) {
      return `${base}\n🟢 ${hasPower}: ${fmtRanges(light)}`;
    }
  }
  return base;
}

/** «🟢 Черга 5.2: відключень за графіком немає.» (ТЗ §7.2; RU — §12). */
export function formatNoOutageLine(queueTitle: string, lang: 'uk' | 'ru' = 'uk'): string {
  const tail = lang === 'ru' ? 'отключений по графику нет.' : 'відключень за графіком немає.';
  return `🟢 ${queueTitle}: ${tail}`;
}

// ---------------------------------------------------------------------------
// «Перевірити зараз» (ТЗ §7.3, §9.5)
// ---------------------------------------------------------------------------

export type NowStatus =
  | {
      kind: 'outage';
      /** Кінець поточного відключення, хв від 00:00. */
      untilMin: number;
      /** Кінець наступного «світлого» шматка сьогодні, або null. */
      lightUntilMin: number | null;
      /** Чи є ще відключення сьогодні після поточного. */
      moreOutagesToday: boolean;
    }
  | {
      kind: 'power';
      /** Наступше відключення сьогодні; null = більше не вимикатимуть. */
      next: { startMin: number; endMin: number } | null;
    };

/** Стан черги для заразності: `nowMin` — поточні хвилини доби. */
export function currentStatus(nowMin: number, today: TimeRange[]): NowStatus {
  const rs = today
    .map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }))
    .sort((a, b) => a.start - b.start);

  const current = rs.find((r) => nowMin >= r.start && nowMin < r.end);
  if (current) {
    const light = complementRanges(today).find((l) => toMinutes(l.end) > current.end);
    const moreOutagesToday = rs.some((r) => r.start >= current.end);
    return {
      kind: 'outage',
      untilMin: current.end,
      lightUntilMin: light ? toMinutes(light.end) : null,
      moreOutagesToday,
    };
  }
  const next = rs.find((r) => r.start > nowMin);
  return { kind: 'power', next: next ? { startMin: next.start, endMin: next.end } : null };
}

/** До нагадування «до пів години» лишилось ≤30 хв (ТЗ §7.3.5). */
export function isWithin30Min(nowMin: number, targetMin: number): boolean {
  const delta = targetMin - nowMin;
  return delta > 0 && delta <= 30;
}

// ---------------------------------------------------------------------------
// Перехід через північ (ТЗ §7.2)
// ---------------------------------------------------------------------------

/**
 * Якщо сьогоднішній інтервал закінчується о 24:00, а завтрашній починається
 * о 00:00 — це безперервне відключення. Повертає об'єднаний кінець
 * (хвилини доби завтра) або null.
 */
export function overnightEndMin(
  today: TimeRange[],
  tomorrow: TimeRange[],
): { endMin: number } | null {
  const todayEnds = today.some((r) => toMinutes(r.end) >= 1440);
  if (!todayEnds) return null;
  // Безперервним є ранок завтра, що починається рівно о 00:00.
  const cont = tomorrow.find((r) => toMinutes(r.start) === 0);
  if (!cont) return null;
  return { endMin: toMinutes(cont.end) };
}

// ---------------------------------------------------------------------------
// Статистика за історію (ТЗ §7.4: «N з 10», модальні години)
// ---------------------------------------------------------------------------

export type OutageStats = {
  /** Днів з відключеннями / всього днів із даними. */
  daysWithOutage: number;
  totalDays: number;
  /** «N з 10» — частка, округлена до цілого (×10). */
  per10: number;
  /** Модальні години початку/кінця відключень ('HH:00'). */
  modalStart: string | null;
  modalEnd: string | null;
};

/**
 * §9.11.1: сумарні години відключень обраних черг за набір днів історії.
 * Приймає hours у дробовому значенні — округлення робить текст (§9.11.1:
 * 1 знак після коми).
 */
export function outageHoursForQueues(
  days: { ranges: Partial<Record<QueueId, TimeRange[]>> }[],
  queues: QueueId[],
): number {
  let mins = 0;
  for (const day of days) {
    for (const q of queues) {
      const ranges = day.ranges[q];
      if (ranges) mins += rangesMinutes(ranges);
    }
  }
  return mins / 60;
}

export function computeOutageStats(
  days: { ranges: Partial<Record<QueueId, TimeRange[]>> }[],
): OutageStats | null {
  if (days.length === 0) return null;
  let daysWithOutage = 0;
  const startHours = new Map<number, number>();
  const endHours = new Map<number, number>();
  for (const day of days) {
    // Partial<Record<…>> → Object.values може дати undefined (string-ключі)
    const all = Object.values(day.ranges).flat().filter((r): r is TimeRange => r !== undefined);
    if (all.length > 0) daysWithOutage += 1;
    for (const r of all) {
      const sh = Math.floor(toMinutes(r.start) / 60);
      const eh = Math.floor((toMinutes(r.end) - 1) / 60); // кінцева година інтервалу
      startHours.set(sh, (startHours.get(sh) ?? 0) + 1);
      endHours.set(eh, (endHours.get(eh) ?? 0) + 1);
    }
  }
  const mode = (m: Map<number, number>): number | null => {
    let best: number | null = null;
    let bestCount = 0;
    for (const [k, v] of m) {
      if (v > bestCount) {
        best = k;
        bestCount = v;
      }
    }
    return best;
  };
  const ms = mode(startHours);
  const me = mode(endHours);
  return {
    daysWithOutage,
    totalDays: days.length,
    per10: Math.round((daysWithOutage / days.length) * 10),
    modalStart: ms === null ? null : `${String(ms).padStart(2, '0')}:00`,
    modalEnd: me === null ? null : `${String(me).padStart(2, '0')}:00`,
  };
}
