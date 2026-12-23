// Пости каналу автопостингу (задача 2, рішення замовника; адаптація ТЗ
// §10.15 під Київ). Чисті функції форматування — без доступу до БД/мережі,
// тому покриті юніт-тестами (test/channel-post.test.ts).
//
// Термінологія — «групи» (60 груп Yasno, ключі '1.1'…'60.1'), не «черги».
// Денний пост ЗГРУПОВАНИЙ: групи з однаковим розкладом об'єднані в один
// рядок (інакше було б 60 рядків — вимога замовника).

import type { TimeRange } from '../model/types.js';
import type { HistoryDay } from '../storage/schedules.js';
import {
  fmtRanges,
  rangesMinutes,
  toMinutes,
  fromMinutes,
  formatDateHuman,
} from '../bot/format.js';

/** Графік по групах: ключ 'N.M' → інтервали (сумісний з DaySchedule.ranges). */
export type GroupSchedules = Partial<Record<string, TimeRange[]>>;

/** Запис блоку «Що змінювалось» (§10.15.2): час 'HH:MM' + перелік змін. */
export type ChangeLogEntry = { time: string; text: string };

/** Максимум записів у блоці «Що змінювалось» (§10.15.2). */
export const CHANGE_LOG_MAX = 8;

/** Ліміт Telegram — 4096 символів; тримаємо запас на футер/журнал. */
export const MAX_POST_CHARS = 3900;

const FOOTER_LIVE =
  'Графік у цьому пості завжди актуальний: оновлюємо його, щойно Ясно щось змінює.';
const FOOTER_CLOSED =
  '⤵️ Цей пост більше не оновлюється. Актуальний графік у новішому пості.';

/** Числовий порядок ключів груп: '2.1' < '10.1' < '10.2' < '60.1'. */
export function sortKyivGroups(groups: string[]): string[] {
  return [...groups].sort((a, b) => {
    const [an, am] = a.split('.').map(Number);
    const [bn, bm] = b.split('.').map(Number);
    return (an ?? 0) - (bn ?? 0) || (am ?? 0) - (bm ?? 0);
  });
}

/**
 * Об'єднати перекриття/стикування інтервалів ('00:00–04:30' + '04:00–08:00'
 * → '00:00–08:00'). Для показу та порівняння графіків (діф/фінгерпринт).
 */
export function mergeTimeRanges(ranges: TimeRange[]): TimeRange[] {
  const normalized = ranges
    .map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const r of normalized) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      out.push({ ...r });
    }
  }
  return out.map((r) => ({ start: fromMinutes(r.start), end: fromMinutes(r.end) }));
}

/** Різниця двох графіків по групах: що додано/скасовано в кожній (§10.15.2). */
export interface ScheduleDiffItem {
  group: string;
  added: TimeRange[];
  removed: TimeRange[];
}

const rangeKey = (r: TimeRange): string => `${r.start}-${r.end}`;

export function diffKyivSchedules(
  prev: GroupSchedules,
  next: GroupSchedules,
): ScheduleDiffItem[] {
  const keys = sortKyivGroups([...new Set([...Object.keys(prev), ...Object.keys(next)])]);
  const items: ScheduleDiffItem[] = [];
  for (const k of keys) {
    const p = mergeTimeRanges(prev[k] ?? []);
    const n = mergeTimeRanges(next[k] ?? []);
    const pKeys = new Set(p.map(rangeKey));
    const nKeys = new Set(n.map(rangeKey));
    const added = n.filter((r) => !pKeys.has(rangeKey(r)));
    const removed = p.filter((r) => !nKeys.has(rangeKey(r)));
    if (added.length > 0 || removed.length > 0) {
      items.push({ group: k, added, removed });
    }
  }
  return items;
}

/**
 * Рядок журналу змін: «1.1, 2.2: додано 13:00 – 13:30; 5.2: скасовано
 * 00:30 – 02:00». Кілька груп з однаковими змінами — через кому (§10.15.2).
 */
export function formatChangeLogText(items: ScheduleDiffItem[]): string {
  if (items.length === 0) return '';
  const bySig = new Map<string, string[]>();
  for (const it of items) {
    const parts: string[] = [];
    if (it.added.length > 0) parts.push(`додано ${fmtRanges(it.added)}`);
    if (it.removed.length > 0) parts.push(`скасовано ${fmtRanges(it.removed)}`);
    const sig = parts.join('; ');
    const groups = bySig.get(sig);
    if (groups) groups.push(it.group);
    else bySig.set(sig, [it.group]);
  }
  return [...bySig.entries()]
    .map(([sig, groups]) => `${groups.join(', ')}: ${sig}`)
    .join('; ');
}

/** Додати запис на початок журналу; зберігаємо не більше CHANGE_LOG_MAX. */
export function pushChangeLog(
  log: ChangeLogEntry[],
  time: string,
  text: string,
): ChangeLogEntry[] {
  if (!text) return log;
  return [{ time, text }, ...log].slice(0, CHANGE_LOG_MAX);
}

/**
 * Групи з однаковим (злитим) розкладом → один блок. Порядок — за першим
 * входженням ключа (числовий порядок груп).
 */
export function groupIdenticalSchedules(
  ranges: GroupSchedules,
): { groups: string[]; ranges: TimeRange[] }[] {
  const keys = sortKyivGroups(Object.keys(ranges));
  const out: { groups: string[]; ranges: TimeRange[] }[] = [];
  const bySig = new Map<string, { groups: string[]; ranges: TimeRange[] }>();
  for (const k of keys) {
    const merged = mergeTimeRanges(ranges[k] ?? []);
    if (merged.length === 0) continue; // без відключень — окремий рядок 🟢
    const sig = merged.map(rangeKey).join(',');
    const existing = bySig.get(sig);
    if (existing) {
      existing.groups.push(k);
    } else {
      const block = { groups: [k], ranges: merged };
      bySig.set(sig, block);
      out.push(block);
    }
  }
  return out;
}

export interface DayPostInput {
  dateIso: string;
  /** 'today' — живий пост на сьогодні; 'tomorrow' — вечірній пост на завтра. */
  kind: 'today' | 'tomorrow';
  /** 'HH:MM' з позначки джерела або час публікації; null — без «оновлено». */
  updatedAtHhmm: string | null;
  ranges: GroupSchedules;
  /** Групи, що змінились в останньому оновленні — позначка ✏️ (§10.15.1). */
  changedGroups?: string[];
  /** Журнал «Що змінювалось» — останні записи спершу (§10.15.2). */
  changeLog?: ChangeLogEntry[];
  /** Пост закрито (день завершився/з'явився новіший) — рядок закриття (§10.15.3). */
  closed?: boolean;
  /** Ім'я бота — для вказівника, якщо пост занадто довгий. */
  botUsername?: string;
  /** true — HTML-розмітка для Telegram (parse_mode: 'HTML'). */
  html?: boolean;
}

/** Екранування тексту для Telegram HTML. */
export function escPostHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function assemblePost(
  title: string,
  summaryLines: string[],
  scheduleLines: string[],
  changeLog: ChangeLogEntry[],
  footer: string,
  pointer: string,
): string {
  const out: string[] = [title, ''];
  out.push(...summaryLines, ...scheduleLines, '');
  if (pointer) out.push(pointer, '');
  if (changeLog.length > 0) {
    out.push('✏️ Що змінювалось');
    for (const e of changeLog) out.push(`${e.time}  ${e.text}`);
    out.push('');
  }
  out.push(footer);
  return out.join('\n');
}



/** Видима довжина HTML-рядка (без тегів) — як для ліміту caption 1024. */
function visibleTextLen(s: string): number {
  return s.replace(/<[^>]*>/g, '').length;
}

/**
 * Компактний підпис до картинки-графіка (Photo+caption, ліміт Telegram 1024).
 * Повний графік завжди є на самій картинці; у підписі — ті самі згруповані
 * рядки в один рядок кожен, короткий футер і, якщо місце лишається, останні
 * зміни. Гарантовано повертає видимий текст ≤ 1024 символів.
 */
export function formatKyivDayCaption(input: DayPostInput): string {
  const {
    dateIso,
    kind,
    updatedAtHhmm,
    ranges,
    changedGroups = [],
    changeLog = [],
    closed = false,
  } = input;
  const dateHuman = formatDateHuman(dateIso);
  const head =
    kind === 'today'
      ? `⚡ <b>Графік на сьогодні, ${escPostHtml(dateHuman)}</b>`
      : `☀️ <b>Графік на ${escPostHtml(dateHuman)}</b>`;
  const title = updatedAtHhmm
    ? `${head}\n<i>оновлено ${escPostHtml(updatedAtHhmm)}</i>`
    : head;
  const changed = new Set(changedGroups);
  const blocks = groupIdenticalSchedules(ranges);
  const scheduleLines = blocks.map((b) => {
    const mark = b.groups.some((g) => changed.has(g)) ? ' ✏️' : '';
    return `<blockquote>🔴 <b>${escPostHtml(b.groups.join(', '))}</b> · ${escPostHtml(
      fmtRanges(b.ranges, false),
    )}${mark}</blockquote>`;
  });
  const noPower = sortKyivGroups(
    Object.keys(ranges).filter((k) => (ranges[k] ?? []).length === 0),
  );
  if (noPower.length > 0) {
    scheduleLines.push(`🟢 <b>Без відключень:</b> ${escPostHtml(noPower.join(', '))}`);
  }
  if (blocks.length === 0 && noPower.length === 0) {
    scheduleLines.push(`✅ <b>${escPostHtml(dateHuman)}:</b> відключень за графіком немає`);
  }
  const footer = closed
    ? `<i>${escPostHtml(FOOTER_CLOSED)}</i>`
    : '<i>Графік у цьому пості завжди актуальний.</i>';
  const build = (lines: string[]): string => [title, '', ...lines, '', footer].join('\n');

  // 1) Графік: якщо всі групи не влізають у 1024 — лишаємо скільки вміщається,
  //    решта є на картинці (вона завжди прикріплена до поста).
  const kept = [...scheduleLines];
  let truncated = false;
  while (kept.length > 1 && visibleTextLen(build(kept)) > 1024) {
    kept.pop();
    truncated = true;
  }
  while (kept.length === 1 && visibleTextLen(build(kept)) > 1024) {
    // Екстремальний випадок (один рядок довший за весь caption) — не буває
    // на практиці з 60 групами, але не даємо зламати ліміт.
    break;
  }
  const body: string[] = [...kept];
  if (truncated) body.push('<i>…решта груп — на картинці</i>');

  // 2) Журнал змін — лише якщо лишилось місце.
  if (!truncated && changeLog.length > 0) {
    const header = '✏️ <b>Що змінювалось</b>';
    const withHeader = [...body, '', header];
    let used = visibleTextLen(build(withHeader));
    if (used + 40 <= 1024) {
      const logLines: string[] = [header];
      for (const e of changeLog) {
        const prefix = `<i>${escPostHtml(e.time)}</i> `;
        const room = 1024 - used - visibleTextLen(prefix) - 1;
        if (room < 10) break;
        let raw = e.text;
        if (raw.length > room) raw = raw.slice(0, Math.max(1, room - 1)) + '…';
        const line = `${prefix}${escPostHtml(raw)}`;
        const lineVisible = visibleTextLen(line);
        if (used + lineVisible + 1 > 1024) break;
        logLines.push(line);
        used += lineVisible + 1;
      }
      if (logLines.length > 1) body.push('', ...logLines);
    }
  }

  const text = build(body);
  if (visibleTextLen(text) <= 1024) return text;
  // Останній запобіжник: без журналу й без обрізаних рядків.
  return build(kept).slice(0, 1024);
}

/**
 * Живий пост на день / вечірній пост на завтра (ТЗ §10.15.1, §10.15.5,
 * київська адаптація). Рядки: згруповані однакові розклади, ✏️ на змінах,
 * 🟢 окремим рядком групи без відключень; порожній день — один рядок ✅.
 * html=true — для Telegram parse_mode HTML (blockquote/жирний/курсив).
 */
export function formatKyivDayPost(input: DayPostInput): string {
  const {
    dateIso,
    kind,
    updatedAtHhmm,
    ranges,
    changedGroups = [],
    changeLog = [],
    closed = false,
    botUsername,
  } = input;
  const html = input.html === true;
  const changed = new Set(changedGroups);
  const dateHuman = formatDateHuman(dateIso);
  const headPlain =
    kind === 'today' ? `⚡ Графік на сьогодні, ${dateHuman}` : `☀️ Графік на ${dateHuman}`;
  const headHtml =
    kind === 'today'
      ? `⚡ <b>Графік на сьогодні, ${escPostHtml(dateHuman)}</b>`
      : `☀️ <b>Графік на ${escPostHtml(dateHuman)}</b>`;
  const title = html
    ? updatedAtHhmm
      ? `${headHtml}\n<i>оновлено ${escPostHtml(updatedAtHhmm)}</i>`
      : headHtml
    : updatedAtHhmm
      ? `${headPlain} · оновлено ${updatedAtHhmm}`
      : headPlain;

  const blocks = groupIdenticalSchedules(ranges);
  const noPower = sortKyivGroups(
    Object.keys(ranges).filter((k) => (ranges[k] ?? []).length === 0),
  );
  const withOutages = blocks.reduce((n, b) => n + b.groups.length, 0);
  const plainSummary =
    blocks.length > 0
      ? `Груп з відключеннями: ${withOutages} · без відключень: ${noPower.length}`
      : '';
  const summary = html && plainSummary
    ? `📊 Груп з відключеннями: <b>${withOutages}</b> · 🟢 без відключень: <b>${noPower.length}</b>`
    : plainSummary;

  const scheduleLines: string[] = blocks.map((b) => {
    const mark = b.groups.some((g) => changed.has(g)) ? ' ✏️' : '';
    const groups = b.groups.join(', ');
    const times = fmtRanges(b.ranges, false);
    if (html) {
      return `<blockquote>🔴 <b>${escPostHtml(groups)}</b>\n${escPostHtml(times)}${mark}</blockquote>`;
    }
    return `🔴 ${groups}: ${times}${mark}`;
  });
  if (noPower.length > 0) {
    scheduleLines.push(
      html
        ? `🟢 <b>Без відключень:</b> ${escPostHtml(noPower.join(', '))}`
        : `🟢 Без відключень: ${noPower.join(', ')}`,
    );
  }
  if (blocks.length === 0 && noPower.length === 0) {
    scheduleLines.length = 0;
    scheduleLines.push(
      html
        ? `✅ <b>${escPostHtml(dateHuman)}:</b> відключень за графіком немає`
        : `✅ ${dateHuman}: відключень за графіком немає`,
    );
  }

  const footerPlain = closed ? FOOTER_CLOSED : FOOTER_LIVE;
  const footer = html ? `<i>${escPostHtml(footerPlain)}</i>` : footerPlain;

  if (html) {
    const parts: string[] = [title];
    if (summary) parts.push('', summary);
    if (scheduleLines.length > 0) parts.push('', scheduleLines.join('\n\n'));
    if (changeLog.length > 0) {
      parts.push('', '✏️ <b>Що змінювалось</b>');
      for (const e of changeLog) {
        parts.push(`<i>${escPostHtml(e.time)}</i>  ${escPostHtml(e.text)}`);
      }
    }
    parts.push('', footer);
    return parts.join('\n');
  }

  let text = assemblePost(
    title,
    summary ? [summary, ''] : [],
    scheduleLines,
    changeLog,
    footer,
    '',
  );
  if (botUsername && text.length > MAX_POST_CHARS) {
    const pointer = `…\nПовний графік усіх груп — у боті: https://t.me/${botUsername}`;
    while (scheduleLines.length > 1) {
      scheduleLines.pop();
      text = assemblePost(
        title,
        summary ? [summary, ''] : [],
        scheduleLines,
        changeLog,
        footer,
        pointer,
      );
      if (text.length <= MAX_POST_CHARS) break;
    }
    if (text.length > MAX_POST_CHARS) {
      text = assemblePost(
        title,
        summary ? [summary, ''] : [],
        scheduleLines.slice(0, 1),
        [],
        footer,
        pointer,
      );
    }
  }
  return text;
}

// --- Тижневий підсумок (§10.15.6, київська адаптація) -------------------------------

export interface WeeklyStatsInput {
  weekFrom: string;
  weekTo: string;
  daysTotal: number;
  daysWithData: number;
  daysWithOutages: number;
  /** Середні години відключень на групу за тиждень. */
  avgHoursPerGroup: number;
  perDayHours: number;
  maxGroup: { group: string; hours: number } | null;
  minGroup: { group: string; hours: number } | null;
  prevAvgHoursPerGroup: number | null;
  /** % до попереднього тижня (+ більше, − менше); null — немає даних. */
  deltaPct: number | null;
  hardestDay: { date: string; avgHours: number } | null;
  easiestDay: { date: string; avgHours: number } | null;
  changesTotal: number | null;
  changesMaxDay: { date: string; count: number } | null;
}

/** «81» / «11.5» — години з одним знаком після коми (без «.0»). */
export function fmtHours(hours: number): string {
  const r = Math.round(hours * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** «7–13 грудня 2026» (той самий місяць) або «28 грудня – 3 січня 2027». */
export function formatWeekRange(from: string, to: string): string {
  const [, fm, fd] = from.split('-').map(Number);
  const [, tm, td] = to.split('-').map(Number);
  const year = to.slice(0, 4);
  if (fm !== undefined && fm === tm) {
    const month = formatDateHuman(`2000-${String(fm).padStart(2, '0')}-01`).split(' ')[1] ?? '';
    return `${fd}–${td} ${month} ${year}`;
  }
  return `${formatDateHuman(from)} – ${formatDateHuman(to)} ${year}`;
}

/**
 * Статистика тижня з історії графіків (§10.15.6): середнє на групу, max/min,
 * різниця, найважчий/найлегший день, % до попереднього тижня, зміни.
 * Чиста функція — рахує за останньою версією графіка на кожен день.
 */
export function computeWeeklyStats(
  days: HistoryDay[],
  prevDays: HistoryDay[],
  changesByDate: Record<string, number> | null,
): WeeklyStatsInput {
  const perGroup = new Map<string, number>(); // група → години за тиждень
  const dayAvg = new Map<string, number>(); // дата → серед. год на групу за день
  let daysWithData = 0;
  let daysWithOutages = 0;
  for (const day of days) {
    daysWithData++;
    const groups = Object.keys(day.ranges);
    let totalMin = 0;
    let hasOutage = false;
    for (const g of groups) {
      const mins = rangesMinutes(day.ranges[g] ?? []);
      if (mins > 0) {
        hasOutage = true;
        totalMin += mins;
      }
      perGroup.set(g, (perGroup.get(g) ?? 0) + mins / 60);
    }
    if (hasOutage) daysWithOutages++;
    if (groups.length > 0) dayAvg.set(day.date, totalMin / 60 / groups.length);
  }

  let maxGroup: { group: string; hours: number } | null = null;
  let minGroup: { group: string; hours: number } | null = null;
  let totalHours = 0;
  let groupCount = 0;
  for (const [group, hours] of perGroup) {
    totalHours += hours;
    groupCount++;
    if (!maxGroup || hours > maxGroup.hours) maxGroup = { group, hours };
    if (!minGroup || hours < minGroup.hours) minGroup = { group, hours };
  }
  const daysTotal = 7;
  const avgHoursPerGroup = groupCount > 0 ? totalHours / groupCount : 0;

  // Попередній тиждень — для % порівняння.
  let prevAvgHoursPerGroup: number | null = null;
  if (prevDays.length > 0) {
    const prevPerGroup = new Map<string, number>();
    for (const day of prevDays) {
      for (const [g, rs] of Object.entries(day.ranges)) {
        prevPerGroup.set(g, (prevPerGroup.get(g) ?? 0) + rangesMinutes(rs ?? []) / 60);
      }
    }
    let prevTotal = 0;
    for (const hours of prevPerGroup.values()) prevTotal += hours;
    if (prevPerGroup.size > 0) prevAvgHoursPerGroup = prevTotal / prevPerGroup.size;
  }
  const deltaPct =
    prevAvgHoursPerGroup !== null && prevAvgHoursPerGroup > 0
      ? Math.round(((avgHoursPerGroup - prevAvgHoursPerGroup) / prevAvgHoursPerGroup) * 100)
      : null;

  let hardestDay: { date: string; avgHours: number } | null = null;
  let easiestDay: { date: string; avgHours: number } | null = null;
  for (const [date, avgHours] of dayAvg) {
    if (avgHours > 0 && (!hardestDay || avgHours > hardestDay.avgHours)) {
      hardestDay = { date, avgHours };
    }
    if (avgHours > 0 && (!easiestDay || avgHours < easiestDay.avgHours)) {
      easiestDay = { date, avgHours };
    }
  }

  let changesTotal: number | null = null;
  let changesMaxDay: { date: string; count: number } | null = null;
  if (changesByDate !== null) {
    let total = 0;
    for (const [date, n] of Object.entries(changesByDate)) {
      if (n <= 0) continue;
      total += n;
      if (!changesMaxDay || n > changesMaxDay.count) changesMaxDay = { date, count: n };
    }
    changesTotal = total;
  }

  return {
    weekFrom: days.at(0)?.date ?? '',
    weekTo: days.at(-1)?.date ?? '',
    daysTotal,
    daysWithData,
    daysWithOutages,
    avgHoursPerGroup,
    perDayHours: avgHoursPerGroup / daysTotal,
    maxGroup,
    minGroup,
    prevAvgHoursPerGroup,
    deltaPct,
    hardestDay,
    easiestDay,
    changesTotal,
    changesMaxDay,
  };
}

/** Текст тижневого підсумку (§10.15.6); пусти — без блоків, про які немає даних. */
export function formatWeeklySummary(s: WeeklyStatsInput): string {
  const range = formatWeekRange(s.weekFrom, s.weekTo);
  const lines: string[] = [`📊 Підсумки тижня ${range}`, ''];

  const main: string[] = [
    `За тиждень ${range} графіки погодинних відключень у Києві діяли ` +
      `${s.daysWithOutages} з ${s.daysTotal} днів.`,
    `За графіками Ясно кожній групі заплановано в середньому ` +
      `${fmtHours(s.avgHoursPerGroup)} год відключень: це ${fmtHours(s.perDayHours)} год на добу.`,
  ];
  const haveMaxMin =
    s.maxGroup !== null && s.minGroup !== null && s.maxGroup.group !== s.minGroup.group;
  if (haveMaxMin && s.maxGroup && s.minGroup) {
    main.push(
      `Найбільше в групи ${s.maxGroup.group}: ${fmtHours(s.maxGroup.hours)} год, ` +
        `найменше в групи ${s.minGroup.group}: ${fmtHours(s.minGroup.hours)} год.`,
    );
  }
  if (s.deltaPct !== null && s.prevAvgHoursPerGroup !== null) {
    const cmp = s.deltaPct >= 0 ? 'більше' : 'менше';
    main.push(
      `Це на ${Math.abs(s.deltaPct)}% ${cmp}, ніж тижнем раніше ` +
        `(${fmtHours(s.prevAvgHoursPerGroup)} год на групу).`,
    );
  }
  lines.push(main.join(' '), '');

  const bullets: string[] = [];
  if (haveMaxMin && s.maxGroup && s.minGroup) {
    bullets.push(
      `• Різниця між групами за тиждень: ${fmtHours(s.maxGroup.hours - s.minGroup.hours)} год.`,
    );
  }
  if (s.hardestDay) {
    bullets.push(
      `• Найважчий день: ${formatDateHuman(s.hardestDay.date)}, у середньому ` +
        `${fmtHours(s.hardestDay.avgHours)} год відключень на групу.`,
    );
  }
  if (s.easiestDay) {
    bullets.push(
      `• Найлегший день з відключеннями: ${formatDateHuman(s.easiestDay.date)}, ` +
        `у середньому ${fmtHours(s.easiestDay.avgHours)} год на групу.`,
    );
  }
  if (s.changesTotal !== null && s.changesTotal > 0) {
    bullets.push(
      s.changesMaxDay
        ? `• Змін уже опублікованих графіків за тиждень: ${s.changesTotal}. ` +
          `Найбільше, ${s.changesMaxDay.count}, у графіку на ${formatDateHuman(s.changesMaxDay.date)}.`
        : `• Змін уже опублікованих графіків за тиждень: ${s.changesTotal}.`,
    );
  }
  if (bullets.length > 0) lines.push(bullets.join('\n'), '');

  lines.push(
    'Рахуємо за останньою версією графіка Ясно на кожен день. Аварії та ремонти ' +
      'в графік не входять, тож фактично світла могло не бути довше.',
  );
  return lines.join('\n');
}