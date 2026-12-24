// Єдина сутність сповіщення про графік (§10): тип + builder + єдиний sender.
// Усі сповіщення про графік (зміни в приваті/групах, ранковий/перший
// щоденний, нагадування, повернення світла, тижневий підсумок, тихий день,
// ремонти, сусідські питання) формуються як ScheduleNotification і
// надсилаються через sendScheduleNotification:
//   • без картинки — sendMessage з parse_mode: 'HTML';
//   • з картинкою — photo + caption (HTML), якщо видимий текст <= 1024;
//     інакше photo окремо + HTML-текст окремим повідомленням (клавіатура —
//     під текстом).
// HTML-форматування будуємо з наявних функцій каталогу getT(lang), щоб не
// дублювати локалізацію й не чіпати texts.ts поки його редагує інший агент.

import { InlineKeyboard, InputFile, type Bot } from 'grammy';
import type { DaySchedule, QueueId, TimeRange } from '../model/types.js';
import { escHtml, formatDateHuman } from '../bot/format.js';
import { getT, type Lang } from '../bot/locale.js';
import {
  renderKyivDayImage,
  renderKyivStatusCard,
} from './channel-image.js';
import { cachedScheduleImage } from './image-cache.js';

// --- Сутність сповіщення -------------------------------------------------------

export type ScheduleNoticeKind =
  | 'schedule_change'
  | 'group_morning'
  | 'morning'
  | 'reminder'
  | 'return'
  | 'weekly'
  | 'quiet_day'
  | 'repair_planned'
  | 'repair_emergency'
  | 'repair_urgent'
  | 'neighbor_alert';

/** Режим картинки: картка однієї черги або денна діаграма груп. */
export type ScheduleNoticeImageMode = 'card' | 'day';

/** Опис картинки до рендерингу (ключ кешу рахується зі вмісту). */
export type ScheduleNoticeImageSpec =
  | {
      mode: 'card';
      title: string;
      subtitle: string;
      queue: string;
      label: string | null;
      ranges: TimeRange[];
      lang: Lang;
    }
  | {
      mode: 'day';
      title: string;
      subtitle: string;
      ranges: Partial<Record<string, TimeRange[]>>;
      nowHhmm?: string;
    };

/** Готове сповіщення: HTML-текст + (опційно) PNG-картинка, клавіатура, звук. */
export type ScheduleNotification = {
  chatId: number;
  kind: ScheduleNoticeKind;
  /** HTML-текст (parse_mode: 'HTML'). */
  html: string;
  /** Готова PNG-картинка (вже з кешу/рендера). */
  image?: Buffer;
  imageFilename?: string;
  imageMode?: ScheduleNoticeImageMode;
  keyboard?: InlineKeyboard;
  /** true — disable_notification (тихий режим / soundMode=off). */
  silent?: boolean;
};

export type BuildScheduleNoticeInput = {
  chatId: number;
  kind: ScheduleNoticeKind;
  html: string;
  image?: ScheduleNoticeImageSpec | null;
  keyboard?: InlineKeyboard;
  silent?: boolean;
};

/** Telegram-ліміт підпису до фото. */
export const CAPTION_LIMIT = 1024;

/** Лічильник видимих символів HTML-тексту (без тегів, entity → 1 символ). */
export function visibleHtmlLength(html: string): number {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').length;
}

function rangeKey(ranges: TimeRange[] | undefined): string {
  return (ranges ?? []).map((r) => `${r.start}-${r.end}`).join(',');
}

/** Ключ кешу: усе, що впливає на вміст PNG. */
export function scheduleImageCacheKey(spec: ScheduleNoticeImageSpec): string {
  if (spec.mode === 'card') {
    return [
      'card',
      'v1',
      spec.lang,
      spec.queue,
      spec.label ?? '',
      spec.title,
      spec.subtitle,
      rangeKey(spec.ranges),
    ].join('|');
  }
  const groups = Object.keys(spec.ranges)
    .sort()
    .map((g) => `${g}=${rangeKey(spec.ranges[g])}`)
    .join(';');
  return ['day', 'v1', spec.title, spec.subtitle, spec.nowHhmm ?? '', groups].join('|');
}

/** Зрендерити картинку (через LRU-кеш за ключем вмісту). */
export function renderScheduleNoticeImage(spec: ScheduleNoticeImageSpec): Buffer {
  const key = scheduleImageCacheKey(spec);
  return cachedScheduleImage(key, () =>
    spec.mode === 'card'
      ? renderKyivStatusCard({
          title: spec.title,
          subtitle: spec.subtitle,
          queue: spec.queue,
          label: spec.label,
          ranges: spec.ranges,
          lang: spec.lang,
        })
      : renderKyivDayImage({
          title: spec.title,
          subtitle: spec.subtitle,
          ranges: spec.ranges,
          ...(spec.nowHhmm ? { nowHhmm: spec.nowHhmm } : {}),
        }),
  );
}

/** Builder: опис сповіщення → ScheduleNotification (з готовим PNG у кеші). */
export function buildScheduleNotification(
  input: BuildScheduleNoticeInput,
): ScheduleNotification {
  const image = input.image ? renderScheduleNoticeImage(input.image) : undefined;
  return {
    chatId: input.chatId,
    kind: input.kind,
    html: input.html,
    ...(image
      ? {
          image,
          imageFilename: `schedule-${input.kind}.png`,
          imageMode: input.image!.mode,
        }
      : {}),
    ...(input.keyboard ? { keyboard: input.keyboard } : {}),
    ...(input.silent ? { silent: true } : {}),
  };
}

export type SendScheduleNoticeResult = {
  /** id основного повідомлення (з текстом/caption). */
  messageId: number;
  /** id окремого фото, коли текст не вліз у caption. */
  photoMessageId?: number;
};

/** Єдиний відправник усіх сповіщень про графік. */
export async function sendScheduleNotification(
  api: Bot['api'],
  notice: ScheduleNotification,
): Promise<SendScheduleNoticeResult> {
  const base = {
    ...(notice.silent ? { disable_notification: true } : {}),
  };
  const withKeyboard = {
    ...base,
    ...(notice.keyboard ? { reply_markup: notice.keyboard } : {}),
  };

  if (!notice.image) {
    const msg = await api.sendMessage(notice.chatId, notice.html, {
      parse_mode: 'HTML',
      ...withKeyboard,
    });
    return { messageId: msg.message_id };
  }

  const file = new InputFile(notice.image, notice.imageFilename ?? 'schedule.png');
  if (visibleHtmlLength(notice.html) <= CAPTION_LIMIT) {
    const msg = await api.sendPhoto(notice.chatId, file, {
      caption: notice.html,
      parse_mode: 'HTML',
      ...withKeyboard,
    });
    return { messageId: msg.message_id };
  }

  // Текст довший за ліміт caption — фото без підпису + повний HTML окремо.
  const photo = await api.sendPhoto(notice.chatId, file, base);
  const msg = await api.sendMessage(notice.chatId, notice.html, {
    parse_mode: 'HTML',
    ...withKeyboard,
  });
  return { messageId: msg.message_id, photoMessageId: photo.message_id };
}

// --- HTML-форматування текстів каталогу ---------------------------------------
// Тексти лишаються в texts.ts/texts-ru.ts; тут додаємо лише розмітку й
// екранування через escHtml (щоб не ламати паритет і не чіпати каталог).

function formatTitleAndQuoteRest(plain: string): string {
  const [head, ...rest] = plain.split('\n');
  const body = rest.join('\n').trim();
  const title = `<b>${escHtml(head ?? '')}</b>`;
  return body ? `${title}\n<blockquote>${escHtml(body)}</blockquote>` : title;
}

export function formatReminderHtml(
  lang: Lang,
  title: string,
  ranges: string,
  offset: number,
  tomorrow: boolean,
): string {
  const plain = getT(lang).reminderText(title, ranges, offset, tomorrow);
  const [head, ...rest] = plain.split('\n');
  const detail = rest.join('\n').trim();
  const heading = `<b>${escHtml(head ?? '')}</b>`;
  return detail ? `${heading}\n<blockquote>${escHtml(detail)}</blockquote>` : heading;
}

export function formatReturnHtml(
  lang: Lang,
  title: string,
  offset: number,
  endHhmm: string,
  immediately: boolean,
): string {
  const plain = getT(lang).returnText(title, offset, endHhmm, immediately);
  const [head, ...rest] = plain.split('\n');
  const detail = rest.join('\n').trim();
  const heading = `<b>${escHtml(head ?? '')}</b>`;
  return detail ? `${heading}\n<blockquote>${escHtml(detail)}</blockquote>` : heading;
}

export function formatMorningHtml(
  lang: Lang,
  opts: { dateHuman: string; updatedLabel: string | null; queueLines: string[] },
): string {
  const plain = getT(lang).morningText(opts);
  const lines = plain.split('\n');
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (i === 0) {
      out.push(`<b>${escHtml(line)}</b>`);
      return;
    }
    if (!line.trim()) {
      out.push('');
      return;
    }
    if (i === 1) {
      out.push(`<i>${escHtml(line)}</i>`);
      return;
    }
    if (/^[🔴🟢]/u.test(line.trim())) {
      out.push(`<blockquote>${escHtml(line)}</blockquote>`);
    } else {
      out.push(escHtml(line));
    }
  });
  return out.join('\n');
}

export function formatWeeklyHtml(
  lang: Lang,
  opts: { rangeHuman: string; blocks: string[] },
): string {
  const plain = getT(lang).weeklyText(opts);
  const [head] = plain.split('\n');
  const out: string[] = [`<b>${escHtml(head ?? '')}</b>`];
  if (opts.blocks.length > 0) {
    out.push('');
    for (const block of opts.blocks) out.push(`<blockquote>${escHtml(block)}</blockquote>`);
  }
  return out.join('\n');
}

export function formatGroupMorningHtml(
  lang: Lang,
  dateHuman: string,
  updated: string | null,
  lines: string[],
): string {
  const plain = getT(lang).groupMorningText(dateHuman, updated, lines);
  const [head, ...rest] = plain.split('\n');
  const out: string[] = [`<b>${escHtml(head ?? '')}</b>`];
  for (const line of rest) {
    if (!line.trim()) continue;
    out.push(`<blockquote>${escHtml(line)}</blockquote>`);
  }
  return out.join('\n');
}

export function formatQuietDayHtml(lang: Lang): string {
  const [head, ...rest] = getT(lang).QUIET_DAY_TEXT.split('\n');
  const detail = rest.join('\n').trim();
  const title = `<b>${escHtml(head ?? '')}</b>`;
  return detail ? `${title}\n<blockquote>${escHtml(detail)}</blockquote>` : title;
}

export function formatRepairPlannedHtml(
  lang: Lang,
  opts: {
    label: string;
    address: string;
    dateHuman: string;
    fromHhmm: string;
    toHhmm: string;
  },
): string {
  return formatTitleAndQuoteRest(getT(lang).repairPlannedText(opts));
}

export function formatRepairUrgentHtml(
  lang: Lang,
  opts: {
    kind: 'urgent' | 'emergency';
    label: string;
    address: string;
    toHhmm: string;
  },
): string {
  return formatTitleAndQuoteRest(getT(lang).repairUrgentText(opts));
}

export function formatNeighborAlertHtml(
  lang: Lang,
  queue: QueueId,
  count: number,
  street: string | null,
  otherQueues: QueueId[] | null,
): string {
  const plain = getT(lang).neighborAlert(queue, count, street, otherQueues);
  const [head, ...rest] = plain.split('\n');
  const body = rest.join('\n').trim();
  const title = `<b>${escHtml(head ?? '')}</b>`;
  return body ? `${title}\n\n${escHtml(body)}` : title;
}

// --- Картинки сповіщень -------------------------------------------------------

export type ScheduleImageDay = 'today' | 'tomorrow';

export function scheduleImageTitle(lang: Lang, which: ScheduleImageDay): string {
  const t = getT(lang);
  return which === 'today' ? t.IMG_TITLE_TODAY : t.IMG_TITLE_TOMORROW;
}

export function scheduleImageSubtitle(
  lang: Lang,
  dateIso: string,
  updated: string | null,
): string {
  const date = formatDateHuman(dateIso, lang);
  return updated ? `${date} · ${getT(lang).UPDATED_WORD} ${updated}` : date;
}

/** Картка однієї черги/групи (портретна) для змін та однокергового ранку. */
export function cardImage(input: {
  lang: Lang;
  which: ScheduleImageDay;
  date: string;
  updated: string | null;
  queue: string;
  label?: string | null;
  ranges: TimeRange[];
}): ScheduleNoticeImageSpec {
  return {
    mode: 'card',
    title: scheduleImageTitle(input.lang, input.which),
    subtitle: scheduleImageSubtitle(input.lang, input.date, input.updated),
    queue: input.queue,
    label: input.label ?? null,
    ranges: input.ranges,
    lang: input.lang,
  };
}

/** Денна діаграма груп (timeline 00–24) для кількох черг/груп. */
export function dayImage(input: {
  lang: Lang;
  which: ScheduleImageDay;
  date: string;
  updated: string | null;
  ranges: Partial<Record<string, TimeRange[]>>;
  nowHhmm?: string;
}): ScheduleNoticeImageSpec {
  return {
    mode: 'day',
    title: scheduleImageTitle(input.lang, input.which),
    subtitle: scheduleImageSubtitle(input.lang, input.date, input.updated),
    ranges: input.ranges,
    ...(input.nowHhmm ? { nowHhmm: input.nowHhmm } : {}),
  };
}

/** Картинка для ранкового графіка приватного чату: одна черга — картка,
 *  кілька — денна діаграма. null — немає графіка/черг. */
export function morningImageSpec(input: {
  lang: Lang;
  date: string;
  day: DaySchedule | null;
  updated: string | null;
  queues: QueueId[];
  labelFor: (queue: QueueId) => string | null;
  nowHhmm?: string;
}): ScheduleNoticeImageSpec | null {
  if (!input.day || input.queues.length === 0) return null;
  if (input.queues.length === 1) {
    const q = input.queues[0]!;
    return cardImage({
      lang: input.lang,
      which: 'today',
      date: input.date,
      updated: input.updated,
      queue: q,
      label: input.labelFor(q),
      ranges: input.day.ranges[q] ?? [],
    });
  }
  const ranges: Partial<Record<string, TimeRange[]>> = {};
  for (const q of input.queues) ranges[q] = input.day.ranges[q] ?? [];
  return dayImage({
    lang: input.lang,
    which: 'today',
    date: input.date,
    updated: input.updated,
    ranges,
    ...(input.nowHhmm ? { nowHhmm: input.nowHhmm } : {}),
  });
}
