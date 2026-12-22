// Етап 10 (ТЗ §11.3): «Оголошення для під'їзду» — публічна SSR-сторінка
// GET /poster/ з аркушем A4 та QR-кодом. Уся логика тут чиста (парсинг
// параметрів, QR-payload, рендер HTML) — тестується офлайн; express-роутери
// монтуються в src/server.ts.
//
// QR генерується сервером як SVG (пакет qrcode, корекція помилок M,
// чорний на прозорому) і кешується за payload'ом: унікальних payload'ів
// мало (12 черг + 'poster' + їх комбінації), а SVG дороге генерувати.

import QRCode from 'qrcode';
import { isKyivGroupKey, isQueueId, type QueueId } from './model/types.js';

// Тексти й HTML-шаблон постера vinesteno в окремий модуль (Етап 14 —
// брендування під Київ: Yasno/ДТЕК); тут лишається чиста логика параметрів і QR.
export { escapeHtml, renderPosterPage, type PosterPageOptions } from './poster-texts.js';

/** ТЗ §11.3: адреса в параметрі `a` — до 80 символів. */
export const ADDRESS_MAX = 80;

/** Нормалізовані параметри сторінки постера. */
export type PosterParams = {
  /** Адреса будинку (обрізана до ADDRESS_MAX) або null. */
  address: string | null;
  /** Валідні черги без дублікатів, у порядку згадки. */
  queues: QueueId[];
};

/**
 * ТЗ §11.3: `?a=<адреса>&q=5.2&q=6.1` — `q` повторюваний. Приймає
 * URLSearchParams (express передає те саме в req.query; тут — суто
 * query-рядок, щоб функція була чистою і тестованою).
 *
 * Етап 14 (kyiv): `kyiv=true` — додатково приймаємо ключі Yasno
 * ('1.1'…'60.1'); у ЗОЕ-режимі вони лишаються невалідними.
 */
export function normalizePosterParams(sp: URLSearchParams, kyiv = false): PosterParams {
  const rawA = (sp.get('a') ?? '').trim();
  const address = rawA ? rawA.slice(0, ADDRESS_MAX) : null;

  const seen = new Set<QueueId>();
  const queues: QueueId[] = [];
  for (const value of sp.getAll('q')) {
    // Страхуємося і від масивів у query (?q=5.2&q=6.1 уже розкладено),
    // і від сміття на кшталт ?q=5.2,6.1 — розбиваємо по комі.
    for (const part of value.split(',')) {
      const q = part.trim();
      const valid = isQueueId(q) || (kyiv && isKyivGroupKey(q));
      if (!valid || seen.has(q)) continue;
      seen.add(q);
      queues.push(q);
    }
  }
  return { address, queues };
}

/**
 * ТЗ §11.3 (QR-вміст): черги через дефіс (`start=5.2` або `start=5.2-6.1`);
 * для адреси без черг — `start=poster` (вітання + сітка черг, §5.1).
 */
export function qrStartPayload(queues: QueueId[]): string {
  return queues.length > 0 ? queues.join('-') : 'poster';
}

/** Посилання бота з deep-link payload'ом для QR-кода. */
export function qrDeepLink(botUsername: string, queues: QueueId[]): string {
  return `https://t.me/${botUsername}?start=${qrStartPayload(queues)}`;
}

/**
 * Публічний URL сторінки постера (ТЗ §11.3) для web_app-кнопок бота:
 * `${base}/poster/?a=…&q=5.2&q=6.1`. Черги — повторним `q`.
 */
export function posterPageUrl(base: string, address: string | null, queues: QueueId[]): string {
  const sp = new URLSearchParams();
  if (address) sp.set('a', address);
  for (const q of queues) sp.append('q', q);
  const qs = sp.toString();
  return `${base.replace(/\/$/, '')}/poster/${qs ? `?${qs}` : ''}`;
}

// ---------- кеш SVG ---------------------------------------------------------

const qrCache = new Map<string, string>();
const QR_CACHE_MAX = 500;

/**
 * SVG QR-кода (чорний на прозорому, корекція M — ТЗ §11.3). `margin: 2`
 * — модулі тишини достатньо для сканування; розмір на аркуші ~60×60 мм
 * задає CSS. Кеш обмежений, щоб не рости нескінченно.
 */
export async function getQrSvg(payload: string): Promise<string> {
  const cached = qrCache.get(payload);
  if (cached) return cached;
  const svg = await QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
  });
  if (qrCache.size >= QR_CACHE_MAX) qrCache.clear();
  qrCache.set(payload, svg);
  return svg;
}

