// Етап 14 (PLAN.md): Київ — ДТЕК «Київські електричні мережі» через публічний
// JSON-API сервісу Yasno (https://app.yasno.ua, бекенд blackout-service).
//
// ВАЖЛИВО: це НОВЕ джерело, паралельне до зоешних (zoe-site/zoe-channel).
// Парсери ЗОЕ не чіпаємо — вони лишаються в коді «як пам'ять», але в
// київському контурі не використовуються.
//
// Особливість Києва: черг у звичному для ЗОЕ розумінні (1.1…6.2, вибір
// руками) тут немає — користувач працює виключно з АДРЕСОЮ. API всередині
// має 60 груп (1.1…60.1), але група визначається автоматично за адресою
// (/addresses/v2/group), тож вибору черг користувачеві пропонувати не
// треба (рішення замовника, зафіксовано в PLAN.md).
//
// Ендпоінти (без автентифікації, перевірено live 21.12.2026):
//   GET  /addresses/v2/regions                              → регіони+ДСО
//   GET  /addresses/v2/streets?regionId&dsoId&query        → вулиці
//   GET  /addresses/v2/houses?regionId&dsoId&streetId&query→ будинки
//   GET  /addresses/v2/group?regionId&dsoId&streetId&houseId → {group, subgroup}
//   GET  /regions/{regionId}/dsos/{dsoId}/planned-outages  → графіки по групах
//   GET  /probable-outages?regionId&dsoId&streetId&houseId → ймовірні відключення
//
// Уся логика парсингу — чиста (тестується офлайн на фікстурах); HTTP-обгортки
// тонкі. Слоти графіка: minutes від півночі, type 'Definite' = відключення,
// 'NotPlanned' = світло; status дня: 'ScheduleApplies' | 'WaitingForSchedule'.

import { fetch as undiciFetch, Socks5ProxyAgent } from 'undici';
import type { DaySchedule, TimeRange } from '../model/types.js';
import { logger } from '../logger.js';
import { BROWSER_USER_AGENT } from './http.js';
import type { Source, SourceFetchOpts } from './types.js';

/** База API (zod-сумісний базовий URL із бандла Yasno: n7.API). */
export const KYIV_API_BASE =
  'https://app.yasno.ua/api/blackout-service/public/shutdowns';

/** Регіон «Київ» та ДСО «ТОВ ДТЕК КИЇВСЬКІ ЕЛЕКТРОМЕРЕЖІ» (з /regions). */
export const KYIV_REGION_ID = 25;
export const KYIV_DSO_ID = 902;

/** Вулиця/будинок у довіднику API: {id, value}. */
export type KyivAddressItem = { id: number; value: string };

/** Група адреси (ключ у графіках — `${group}.${subgroup}`, напр. '1.1'). */
export type KyivGroupRef = { group: number; subgroup: number };

/** Стан дня: графік опубліковано або ще очікується. */
export type KyivDayStatus = 'applies' | 'waiting';

/** Відключення групи на день: порожній `outages` = світло весь день. */
export type KyivDayOutages = {
  /** 'YYYY-MM-DD' (з поля date у відповіді API) */
  date: string;
  status: KyivDayStatus;
  /** Інтервали відключень (тільки 'Definite'), сортовані за початком. */
  outages: TimeRange[];
};

/** Повний графік: today/tomorrow по кожній з 60 груп + час оновлення. */
export type KyivSchedule = {
  /** 'HH:MM' у Europe/Kyiv з поля updatedOn; null якщо немає/невалідне */
  updatedAt: string | null;
  /** ключі — ключі груп ('1.1' … '60.1') */
  groups: Record<string, { today: KyivDayOutages; tomorrow: KyivDayOutages }>;
};

/**
 * Ймовірні (тижневі) відключення для конкретної адреси:
 * група → день тижня (0…6, як у ключах slots у відповіді API) → інтервали.
 */
export type KyivWeekForecast = Record<string, Record<number, TimeRange[]>>;

/** хвилини від півночі → 'HH:MM' (1440 → '24:00', як TimeRange у ТЗ §2.2). */
export function minutesToHhmm(minutes: number): string {
  const m = Math.max(0, Math.min(1440, Math.round(minutes)));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Ключ групи для графіків: {group:1, subgroup:1} → '1.1'. */
export function kyivGroupKey(ref: KyivGroupRef): string {
  return `${ref.group}.${ref.subgroup}`;
}

/** Збірка URL API з query-параметрами (чиста, тестується офлайн). */
export function kyivApiUrl(path: string, params: Record<string, string | number>): string {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)] as [string, string]),
  ).toString();
  return `${KYIV_API_BASE}/${path}?${qs}`;
}

/** 'HH:MM' у Europe/Kyiv з ISO-датчасу; null якщо не парситься. */
export function isoToKyivHhmm(iso: unknown): string | null {
  if (typeof iso !== 'string') return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const h = parts.find((p) => p.type === 'hour')?.value;
  const m = parts.find((p) => p.type === 'minute')?.value;
  if (!h || !m) return null;
  return `${h}:${m}`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Слот API → TimeRange або null (невалідний/не-відключення). */
function slotToRange(v: unknown): TimeRange | null {
  if (!isPlainObject(v)) return null;
  if (v.type === 'NotPlanned') return null; // планово світло
  if (!isNum(v.start) || !isNum(v.end)) return null;
  if (v.start < 0 || v.end > 1440 || v.start > v.end) return null;
  return { start: minutesToHhmm(v.start), end: minutesToHhmm(v.end) };
}

/** today/tomorrow-блок API → KyivDayOutages (порожній = світло/очікування). */
export function parseKyivDay(raw: unknown): KyivDayOutages {
  if (!isPlainObject(raw)) return { date: '', status: 'waiting', outages: [] };
  const date = typeof raw.date === 'string' ? raw.date.slice(0, 10) : '';
  const status: KyivDayStatus = raw.status === 'ScheduleApplies' ? 'applies' : 'waiting';
  const slots = Array.isArray(raw.slots) ? raw.slots : [];
  const outages = slots
    .map(slotToRange)
    .filter((r): r is TimeRange => r !== null)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { date, status, outages };
}

/**
 * Відповідь /regions/{r}/dsos/{d}/planned-outages → KyivSchedule.
 * Кидє помилку, якщо відповідь не містить жодної групи (джерело «бита»).
 */
export function parseKyivPlannedOutages(json: unknown): KyivSchedule {
  if (!isPlainObject(json)) throw new Error('kyiv: unexpected planned-outages payload');
  const groups: KyivSchedule['groups'] = {};
  let updatedAt: string | null = null;
  for (const [key, raw] of Object.entries(json)) {
    if (!isPlainObject(raw)) continue;
    const today = parseKyivDay(raw.today);
    const tomorrow = parseKyivDay(raw.tomorrow);
    if (!today.date && !tomorrow.date) continue;
    groups[key] = { today, tomorrow };
    if (!updatedAt && typeof raw.updatedOn === 'string') {
      updatedAt = isoToKyivHhmm(raw.updatedOn);
    }
  }
  if (Object.keys(groups).length === 0) {
    throw new Error('kyiv: planned-outages без жодної групи');
  }
  return { updatedAt, groups };
}

/** Відповідь /addresses/v2/group → посилання на групу або null (404-подібне). */
export function parseKyivGroup(json: unknown): KyivGroupRef | null {
  if (!isPlainObject(json)) return null;
  const { group, subgroup } = json;
  if (!isNum(group) || !Number.isInteger(group) || group < 1) return null;
  const sub = isNum(subgroup) && Number.isInteger(subgroup) ? subgroup : 0;
  if (sub < 0) return null;
  return { group, subgroup: sub };
}

/** Відповідь streets/houses ([{id, value}]) → список адресних позицій. */
export function parseKyivAddressList(json: unknown): KyivAddressItem[] {
  if (!Array.isArray(json)) return [];
  const out: KyivAddressItem[] = [];
  for (const v of json) {
    if (!isPlainObject(v)) continue;
    if (!isNum(v.id) || typeof v.value !== 'string') continue;
    out.push({ id: v.id, value: v.value });
  }
  return out;
}

/**
 * Відповідь /probable-outages → KyivWeekForecast.
 * Структура: {<regionId>: {dsos: {<dsoId>: {groups: {<key>: {slots: {<день>: […]}}}}}}}.
 * Беремо перший регіон/ДСО (для Києва він один); невалідні слоти пропускаємо.
 */
export function parseKyivWeekForecast(json: unknown): KyivWeekForecast {
  if (!isPlainObject(json)) return {};
  const firstRegion = Object.values(json)[0];
  if (!isPlainObject(firstRegion)) return {};
  const dsos = firstRegion.dsos;
  if (!isPlainObject(dsos)) return {};
  const firstDso = Object.values(dsos)[0];
  if (!isPlainObject(firstDso)) return {};
  const groups = firstDso.groups;
  if (!isPlainObject(groups)) return {};

  const out: KyivWeekForecast = {};
  for (const [key, raw] of Object.entries(groups)) {
    if (!isPlainObject(raw) || !isPlainObject(raw.slots)) continue;
    const days: Record<number, TimeRange[]> = {};
    for (const [dayKey, slots] of Object.entries(raw.slots)) {
      const day = Number(dayKey);
      if (!Number.isInteger(day) || day < 0 || day > 6 || !Array.isArray(slots)) continue;
      const ranges = slots
        .map(slotToRange)
        .filter((r): r is TimeRange => r !== null)
        .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
      days[day] = ranges;
    }
    out[key] = days;
  }
  return out;
}

// --- HTTP-обгортки (тонкі; тести — на чистих парсерах вище) -----------------

export type KyivFetchOpts = { timeoutMs: number };

/** Скільки часу не турбуємо прямий app.yasno.ua після блокування (мс). */
const DIRECT_COOLDOWN_MS = 5 * 60 * 1000;
let directBlockedUntil = 0;

/** SOCKS5-проксі через WireGuard (env KYIV_PROXY_URL), один агент на процес. */
let proxyAgent: Socks5ProxyAgent | null = null;
let proxyAgentUrl = '';
function getProxyAgent(url: string): Socks5ProxyAgent {
  if (!proxyAgent || proxyAgentUrl !== url) {
    proxyAgent = new Socks5ProxyAgent(url);
    proxyAgentUrl = url;
  }
  return proxyAgent;
}

/** Запит JSON через SOCKS5 (map/адреси йдуть лише через VPN, без прямого IP). */
async function getJsonViaProxy(url: string, proxyUrl: string, timeoutMs: number): Promise<unknown> {
  const res = await undiciFetch(url, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
    dispatcher: getProxyAgent(proxyUrl),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} для ${url}`);
  return await res.json();
}

/** JSON через публічний reader r.jina.ai: інший вихідний IP, обхід IP-бану Incapsula. */
async function getJsonViaReader(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Accept: 'text/plain',
    },
    signal: AbortSignal.timeout(Math.max(timeoutMs, 15_000)),
  });
  if (!res.ok) throw new Error(`reader HTTP ${res.status} ${res.statusText}`);
  const text = await res.text();
  const marker = 'Markdown Content:';
  let body = text;
  const idx = text.indexOf(marker);
  if (idx >= 0) body = text.slice(idx + marker.length);
  body = body.trim();
  if (body.startsWith('```')) {
    body = body.replace(/^```[^\n]*\n?/, '').replace(/```\s*$/, '').trim();
  }
  return JSON.parse(body) as unknown;
}

/** Маршрут запиту: 'map' — лише VPN (без фолбеку), 'fallback' — direct→VPN→Jina. */
type KyivRoute = 'map' | 'fallback';

/** Прямий запит (без проксі); 403/429/мережева помилка включає cooldown. */
async function getJsonDirect(url: string, timeoutMs: number): Promise<unknown> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} для ${url}`);
    return await res.json();
  } catch (err) {
    directBlockedUntil = Date.now() + DIRECT_COOLDOWN_MS;
    throw err;
  }
}

async function getJson(
  url: string,
  opts: KyivFetchOpts,
  route: KyivRoute = 'fallback',
): Promise<unknown> {
  const proxyUrl = process.env.KYIV_PROXY_URL?.trim();

  // Карта/адреси — ЗАВЖДИ лише через WireGuard. Жодного фолбеку (ні прямого
  // запиту, ні reader): якщо VPN ліг або вперся в ліміт — чесна помилка.
  if (route === 'map') {
    if (!proxyUrl) {
      throw new Error('карта: KYIV_PROXY_URL не задано (лише через WireGuard)');
    }
    return await getJsonViaProxy(url, proxyUrl, opts.timeoutMs);
  }

  // Решта (графік тощо): фолбек-ланцюг БЕЗ проксі → WireGuard → reader.
  if (Date.now() >= directBlockedUntil) {
    try {
      return await getJsonDirect(url, opts.timeoutMs);
    } catch (err) {
      logger.warn({ err: String(err), url }, 'Yasno напряму недоступний — фолбек');
    }
  }
  if (proxyUrl) {
    try {
      return await getJsonViaProxy(url, proxyUrl, opts.timeoutMs);
    } catch (err) {
      logger.warn({ err: String(err), url }, 'Yasno через VPN недоступний — reader');
    }
  }
  return await getJsonViaReader(url, opts.timeoutMs);
}

/** Пошук вулиць у Києві (query — частина назви, кирилицею). */
export async function fetchKyivStreets(
  query: string,
  opts: KyivFetchOpts,
): Promise<KyivAddressItem[]> {
  const url = kyivApiUrl('addresses/v2/streets', {
    regionId: KYIV_REGION_ID,
    dsoId: KYIV_DSO_ID,
    query,
  });
  return parseKyivAddressList(await getJson(url, opts, 'map'));
}

/** Пошук будинків на вулиці (streetId з fetchKyivStreets). */
export async function fetchKyivHouses(
  streetId: number,
  query: string,
  opts: KyivFetchOpts,
): Promise<KyivAddressItem[]> {
  const url = kyivApiUrl('addresses/v2/houses', {
    regionId: KYIV_REGION_ID,
    dsoId: KYIV_DSO_ID,
    streetId,
    query,
  });
  return parseKyivAddressList(await getJson(url, opts, 'map'));
}

/**
 * Група для адреси. null — адреса не знайдена в довіднику ДТЕК
 * (API повертає 404 EntryNotFound); інші помилки — кидок.
 */
export async function fetchKyivGroup(
  streetId: number,
  houseId: number,
  opts: KyivFetchOpts,
): Promise<KyivGroupRef | null> {
  const url = kyivApiUrl('addresses/v2/group', {
    regionId: KYIV_REGION_ID,
    dsoId: KYIV_DSO_ID,
    streetId,
    houseId,
  });
  try {
    return parseKyivGroup(await getJson(url, opts, 'map'));
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('HTTP 404')) return null;
    throw e;
  }
}

/** Планові відключення по всіх 60 групах на сьогодні/завтра. */
export async function fetchKyivSchedule(opts: KyivFetchOpts): Promise<KyivSchedule> {
  const url = `${KYIV_API_BASE}/regions/${KYIV_REGION_ID}/dsos/${KYIV_DSO_ID}/planned-outages`;
  return parseKyivPlannedOutages(await getJson(url, opts));
}

/** Ймовірні (тижневі) відключення для конкретної адреси. */
export async function fetchKyivWeekForecast(
  streetId: number,
  houseId: number,
  opts: KyivFetchOpts,
): Promise<KyivWeekForecast> {
  const url = kyivApiUrl('probable-outages', {
    regionId: KYIV_REGION_ID,
    dsoId: KYIV_DSO_ID,
    streetId,
    houseId,
  });
  return parseKyivWeekForecast(await getJson(url, opts));
}

// --- Адаптер під загальний контракт Source (ланцюг core/chain.ts) ------------

/**
 * Джерело 'kyiv_yasno': один запит planned-outages → графіки [сьогодні,
 * завтра] по всіх 60 групах. Правила відбору днів:
 *  - день потрапляє в DaySchedule, лише якщо його status === 'applies'
 *    (графік опубліковано); 'waiting' (ще очікуємо) — день пропускаємо;
 *  - якщо обидва дні 'waiting' → []: ланцюг лишає попередній стан у БД
 *    замість «світло весь день» для всіх 60 груп одразу.
 * Ключі ranges — ключі груп Yasno ('1.1'…'60.1'); порожній масив =
 * відключень немає (світло весь день для групи).
 */
export const kyivYasnoSource: Source = {
  name: 'kyiv_yasno',
  async fetch(opts: SourceFetchOpts): Promise<DaySchedule[]> {
    const sched = await fetchKyivSchedule({ timeoutMs: opts.timeoutMs });
    const out: DaySchedule[] = [];
    for (const dayKey of ['today', 'tomorrow'] as const) {
      const ranges: Partial<Record<string, TimeRange[]>> = {};
      let date = '';
      let anyPublished = false;
      for (const [key, days] of Object.entries(sched.groups)) {
        const day = days[dayKey];
        if (day.status !== 'applies') continue;
        anyPublished = true;
        if (day.date && !date) date = day.date;
        ranges[key] = day.outages;
      }
      if (!anyPublished || !date) continue;
      out.push({
        date,
        updatedAt: sched.updatedAt,
        ranges,
        source: kyivYasnoSource.name,
        fetchedAt: new Date(),
      });
    }
    return out;
  },
};
