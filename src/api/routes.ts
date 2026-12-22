// HTTP API мінізастосунка (ТЗ §13). Роутери монжуються в src/server.ts після
// auth-міделвеара; тут — лише бізнес-логіка ендпоінтів. Помилки завжди
// у форматі {error:{code,message}} (ТЗ §13).

import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { QueueId, TimeRange, DaySchedule } from '../model/types.js';
import { isKyivGroupKey, isQueueId, QUEUE_IDS } from '../model/types.js';
import { kyivGroupKey } from '../sources/kyiv-yasno.js';
import { KyivDirectory } from '../sources/kyiv-directory.js';
import { KyivGeo } from '../sources/kyiv-geo.js';
import type { ScheduleService } from '../bot/schedule-service.js';
import { loadSettings, mergedQueues } from '../bot/settings.js';
import { currentStatus } from '../bot/format.js';
import { getUser, ensureUser, patchSettings } from '../storage/users.js';
import {
  listUserAddresses,
  saveUserAddress,
  deleteUserAddress,
  renameUserAddress,
  nextAddressNumber,
  loadIndexRows,
  type SavedAddress,
} from '../storage/addresses.js';
import { loadStreetGeoMap, houseCoords } from '../storage/street-geo.js';
import { parseAddressQuery, buildAddressIndex } from '../core/addresses.js';
import type { AddressIndex } from '../protocol/index.js';
import { hhmmKyiv } from '../core/time.js';
import { BOT_USERNAME_DEFAULT } from '../config.js';
import { logger } from '../logger.js';
import { qrDeepLink, qrStartPayload } from '../poster.js';

/** Користувач, вкладений auth-міделвеаром (ТЗ §13). */
export type AuthedRequest = Request & { user?: { id: number; languageCode?: string } };

export type ApiDeps = {
  pool: Pool;
  schedules: ScheduleService;
  /** Username бота без @ — для посилання «Чому немає світла?» у TMA. */
  botUsername?: string;
  /** Посилання «Підтримати проєкт» у футері. */
  supportUrl?: string;
  /** URL стилю тайлів для «Карти» (ТЗ §11.2, MAP_STYLE_URL). */
  mapStyleUrl?: string;
  /** Етап 14: київський режим — адреси/черги через API Yasno/ДТЕК. */
  kyivMode?: boolean;
  /** Задача №3.3: спільний кешований довідник ДТЕК (з index.ts). */
  kyivDirectory?: KyivDirectory;
};

/** Ліміт збережених адрес (ТЗ §8.3: не більше 10). */
export const ADDRESS_LIMIT = 10;
/** Максимальна довжина підпису адреси (ТЗ §13). */
export const LABEL_MAX = 32;

/** Дані застаріли, якщо оновлення графіка було більше години тому (§14.2). */
const STALE_AFTER_MS = 60 * 60 * 1000;

/** Етап 14: таймаут запитів до довідника ДТЕК «Київські електромережі». */
const KYIV_TIMEOUT_MS = 10_000;

export function apiError(code: string, message: string, status = 400) {
  return { status, body: { error: { code, message } } };
}

// ---------- кеш індексу адрес (як у handlers.ts: 5 хв) ----------

const INDEX_TTL_MS = 5 * 60 * 1000;

export function createIndexCache(pool: Pool) {
  let cache: { index: AddressIndex; at: number } | null = null;
  return async function getIndex(): Promise<AddressIndex> {
    if (cache && Date.now() - cache.at < INDEX_TTL_MS) return cache.index;
    const rows = await loadIndexRows(pool);
    const index = buildAddressIndex(rows);
    cache = { index, at: Date.now() };
    return index;
  };
}

// ---------- серіалізація графіка ----------

function schedulePayload(day: DaySchedule | null) {
  if (!day) {
    // §14.3: порожній графік — не помилка; джерело ще не надало цього дня.
    return {
      date: null,
      updatedAt: null,
      source: null,
      stale: false,
      queues: {} as Record<QueueId, TimeRange[]>,
      cancelled: {} as Record<QueueId, TimeRange[]>,
    };
  }
  const updatedAt = day.updatedAt ?? hhmmKyiv(day.fetchedAt);
  const stale = Date.now() - day.fetchedAt.getTime() > STALE_AFTER_MS;
  return {
    date: day.date,
    updatedAt,
    source: day.source,
    stale,
    queues: day.ranges,
    cancelled: day.cancelled ?? {},
  };
}

function addressPayload(a: SavedAddress) {
  return {
    id: a.id,
    label: a.label,
    city: a.city,
    street: a.street,
    house: a.house,
    queue: a.queue,
    exact: a.exact,
    // «черга X» підпис для картки (фронтенд додає 🏠 сам, ТЗ §11.1).
    queueTitle: a.queue ? `Черга ${a.queue}` : null,
  };
}

// ---------- «Карта»: лічильники та час (Етап 9, ТЗ §11.2) -------------------

/** Поточна хвилина доби в Europe/Kyiv (§14.13). */
function nowKyivMinute(): number {
  const [h, m] = hhmmKyiv(new Date()).split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Множина валідних черг — для відсіювання сміття в індексі. */
const queueIdxSet = new Set<string>(QUEUE_IDS);

/**
 * Лічильники 🔴/🟡 для екрана «Карта»: будинки групуємо по чергах,
 * стан черги — currentStatus (він уже враховує '24:00' та порожній графік,
 * ТЗ §14.3/§14.4). 🟠 «частково» не рахуємо: джерела масових ремонтів
 * ЗОЕ немає (див. HANDOFF, відхилення від ТЗ §11.2).
 */
function countByQueueStatus(
  housesByQueue: Map<QueueId, number>,
  minute: number,
  day: DaySchedule | null,
): { out: number; power: number } {
  let out = 0;
  let power = 0;
  for (const q of QUEUE_IDS) {
    const n = housesByQueue.get(q) ?? 0;
    if (n === 0) continue;
    const status = currentStatus(minute, day?.ranges[q] ?? []);
    if (status.kind === 'outage') out += n;
    else power += n;
  }
  return { out, power };
}

// ---------- фабриця роутера ----------

export function createApiRouter(deps: ApiDeps): Router {
  const { pool, schedules } = deps;
  /** Етап 14: київський режим — пошук адрес через API Yasno/ДТЕК. */
  const kyivMode = deps.kyivMode === true;
  // Задача 4.7: один кешований довідник ДТЕК на процес (TTL 5 хв) — ним
  // користуються і пошук адрес, і нові «мапні» ендпоінти за адресами.
  const kyivDir = kyivMode
    ? deps.kyivDirectory ?? new KyivDirectory({ timeoutMs: KYIV_TIMEOUT_MS })
    : null;
  // Публічна карта: координати вулиць ДТЕК (Nominatim, кеш kyiv_geo).
  const kyivGeo = kyivMode ? new KyivGeo(pool, { timeoutMs: KYIV_TIMEOUT_MS }) : null;
  const getIndex = createIndexCache(pool);
  const router = Router();

  // Усі /api/* вимагають валідну ініда́ту — міделвеар ставиться в server.ts,
  // але тут додатково страхуємось від пропущення req.user.
  router.use((req: AuthedRequest, res: Response, next) => {
    if (!req.user) {
      res.status(401).json(apiError('unauthorized', 'Потрібна авторизація').body);
      return;
    }
    next();
  });

  // GET /api/me — профіль, мова, черги, адреси, налаштування (ТЗ §13).
  router.get('/me', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    await ensureUser(pool, userId);
    const row = await getUser(pool, userId);
    const settings = loadSettings(row?.settings);
    const addresses = await listUserAddresses(pool, userId);
    const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
    const lang = settings.lang ?? 'uk';
    res.set('Cache-Control', 'no-store');
    res.json({
      user: { id: userId },
      lang,
      languageCode: req.user!.languageCode ?? null,
      settings,
      queues,
      addresses: addresses.map((a) => addressPayload(a)),
      botUsername: deps.botUsername ?? null,
      supportUrl: deps.supportUrl || null,
    });
  });

  // GET /api/schedule?date=today|tomorrow — усі черги дня (ТЗ §13, §14.3).
  router.get('/schedule', async (req: AuthedRequest, res: Response) => {
    const which = String(req.query.date ?? 'today');
    if (which !== 'today' && which !== 'tomorrow') {
      res.status(400).json(apiError('bad_request', 'date=today|tomorrow').body);
      return;
    }
    const day = which === 'today' ? await schedules.today() : await schedules.tomorrow();
    res.set('Cache-Control', 'public, max-age=20');
    res.json({ requested: which, ...schedulePayload(day) });
  });

  // GET /api/schedule/:queue — одна черга (ТЗ §13).
  // Етап 14 (kyiv): окрім ЗОЕ-черг приймаємо ключі Yasno ('1.1'…'60.1').
  router.get('/schedule/:queue', async (req: AuthedRequest, res: Response) => {
    const q = String(req.params.queue);
    if (!isQueueId(q) && !(kyivMode && isKyivGroupKey(q))) {
      res.status(404).json(apiError('not_found', `Черга ${q} не існує`).body);
      return;
    }
    const which = String(req.query.date ?? 'today');
    const day = which === 'tomorrow' ? await schedules.tomorrow() : await schedules.today();
    const payload = schedulePayload(day);
    res.set('Cache-Control', 'public, max-age=20');
    res.json({
      queue: q,
      date: payload.date,
      updatedAt: payload.updatedAt,
      stale: payload.stale,
      ranges: day?.ranges[q] ?? [],
    });
  });

  // GET /api/poster?queue=&address= — дані для аркуша A4 (ТЗ §13).
  // Сама сторінка публічна (GET /poster/, SSR); цей ендпоінт — JSON-представлення
  // для клієнтів, які будують власний друк.
  router.get('/poster', (req: AuthedRequest, res: Response) => {
    const rawQ = req.query.queue;
    const queuesRaw = Array.isArray(rawQ) ? rawQ : rawQ === undefined ? [] : [rawQ];
    const queues: QueueId[] = [];
    for (const v of queuesRaw) {
      for (const part of String(v).split(',')) {
        const q = part.trim();
        // Етап 14 (kyiv): додатково приймаємо ключі Yasno ('20.1' і т.п.).
        if ((isQueueId(q) || (kyivMode && isKyivGroupKey(q))) && !queues.includes(q)) {
          queues.push(q);
        }
      }
    }
    const address = String(req.query.address ?? '').trim().slice(0, 80) || null;
    const sp = new URLSearchParams();
    if (address) sp.set('a', address);
    for (const q of queues) sp.append('q', q);
    const qs = sp.toString();
    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      address,
      queues,
      qrPayload: qrStartPayload(queues),
      deepLink: qrDeepLink(deps.botUsername ?? BOT_USERNAME_DEFAULT, queues),
      pageUrl: `/poster/${qs ? `?${qs}` : ''}`,
    });
  });

  // GET /api/address/search?q= — пошук адреси (ТЗ §3.5, §13).
  router.get('/address/search', async (req: AuthedRequest, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json(apiError('bad_request', 'Параметр q обовʼязковий').body);
      return;
    }
    // Етап 14 (kyiv): довідник ДТЕК — «вулиця [номер]» → група адреси.
    if (kyivMode && kyivDir) {
      // Ділимо на назву вулиці та (можливий) номер будинку: «Хрещатик 22»,
      // «Хрещатик, 22а». Без номера вулицю уточнювати не будемо — даємо
      // перші будинки кращого збігу, користувач уточнить сам.
      const m = /^(.*?)[\s,]+(\d[\w/.-]*)$/.exec(q);
      const streetPart = (m?.[1] ?? q).trim();
      const housePart = (m?.[2] ?? '').trim();
      try {
        const streets = await kyivDir.streets(streetPart);
        const results: {
          queue: QueueId;
          exact: boolean;
          street: string;
          house: string;
          city: string;
        }[] = [];
        // З номером — до 3 збігів вулиць; без номера — лише кращий збіг.
        const streetLimit = housePart ? 3 : 1;
        for (const s of streets.slice(0, streetLimit)) {
          const houses = (await kyivDir.houses(s.id, housePart)).slice(0, 10);
          // Група для кожного будинку — паралельно; індивідуальні помилки
          // (404/тайм-аут) просто пропускаємо.
          const refs = await Promise.all(
            houses.map((h) => kyivDir.group(s.id, h.id).catch(() => null)),
          );
          for (let i = 0; i < houses.length; i++) {
            const ref = refs[i];
            if (!ref) continue;
            results.push({
              queue: kyivGroupKey(ref),
              exact: true,
              street: s.value,
              house: houses[i]!.value,
              city: 'Київ',
            });
          }
        }
        res.set('Cache-Control', 'no-store');
        res.json({ results: results.slice(0, 10) });
      } catch (err) {
        logger.warn({ err: String(err), q }, 'kyiv address search API error');
        res.status(502).json(apiError('upstream', 'Довідник ДТЕК тимчасово недоступний').body);
      }
      return;
    }
    const parsed = parseAddressQuery(q);
    if (!parsed) {
      res.json({ results: [] });
      return;
    }
    const index = await getIndex();
    const matches = index.lookup(parsed);
    res.set('Cache-Control', 'no-store');
    res.json({
      results: matches.slice(0, 10).map((m) => ({
        queue: m.queue,
        exact: m.exact,
        street: m.street,
        house: m.house,
        city: m.city,
      })),
    });
  });

  // ---------- «Карта» за адресами (задача 4.7, рішення №3 задача 4) ----------
  // Київська модель: НЕ 20 тис. маркерів, а пошук вулиці → список будинків
  // із групою та станом на сьогодні. Оптимізації: кеш довідника ДТЕК (TTL
  // 5 хв, екземпляр вище), Cache-Control 60 с, жорсткі ліміти відповідей.

  // GET /api/map/streets?q= — пошук вулиць через довідник ДТЕК (макс. 10).
  router.get('/map/streets', async (req: AuthedRequest, res: Response) => {
    if (!kyivMode || !kyivDir) {
      res.status(404).json(apiError('not_found', 'Мапа доступна лише в київському режимі').body);
      return;
    }
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json(apiError('bad_request', 'Параметр q обовʼязковий').body);
      return;
    }
    // Менше 2 символів у ДТЕК не запитуємо — шум замість результату.
    if (q.length < 2) {
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ streets: [] });
      return;
    }
    try {
      const streets = await kyivDir.streets(q);
      res.set('Cache-Control', 'public, max-age=60');
      res.json({
        streets: streets.slice(0, 10).map((s) => ({ id: s.id, name: s.value })),
      });
    } catch (err) {
      logger.warn({ err: String(err), q }, 'kyiv map streets API error');
      res.status(502).json(apiError('upstream', 'Довідник ДТЕК тимчасово недоступний').body);
    }
  });

  // GET /api/map/houses?streetId=&q= — будинки на вулиці (макс. 20) + група
  // кожного будинку (довідник ДТЕК) + інтервали групи на сьогодні з БД
  // (schedules.today()). Стан «зараз» фронтенд рахує сам із ranges.
  router.get('/map/houses', async (req: AuthedRequest, res: Response) => {
    if (!kyivMode || !kyivDir) {
      res.status(404).json(apiError('not_found', 'Мапа доступна лише в київському режимі').body);
      return;
    }
    const streetId = Number(req.query.streetId);
    if (!Number.isInteger(streetId) || streetId <= 0) {
      res.status(400).json(apiError('bad_request', 'Потрібен валідний streetId').body);
      return;
    }
    const q = String(req.query.q ?? '').trim();
    // Назва вулиці для геокодування (фронтенд передає вибрану вулицю).
    const streetName = String(req.query.street ?? '').trim().slice(0, 120);
    const day = await schedules.today();
    const dayRanges = day?.ranges ?? {};
    try {
      const houses = (await kyivDir.houses(streetId, q)).slice(0, 20);
      // Групи — паралельно; індивідуальні помилки (404/тайм-аут) пропускаємо:
      // будинок без групи на мапі не показуємо.
      const refs = await Promise.all(
        houses.map((h) => kyivDir.group(streetId, h.id).catch(() => null)),
      );
      // Координати: одна геокодована точка вулиці + стабільний джитер будинку.
      const point =
        streetName && kyivGeo
          ? await kyivGeo.geocodeStreet(streetId, streetName).catch(() => null)
          : null;
      const list: {
        id: number;
        house: string;
        group: QueueId;
        ranges: TimeRange[];
        lat: number | null;
        lng: number | null;
      }[] = [];
      for (let i = 0; i < houses.length; i++) {
        const ref = refs[i];
        if (!ref) continue;
        const group = kyivGroupKey(ref);
        const coords = point
          ? houseCoords(`kyiv:${streetId}`, `kyiv:${houses[i]!.value}`, point)
          : null;
        list.push({
          id: houses[i]!.id,
          house: houses[i]!.value,
          group,
          ranges: dayRanges[group] ?? [],
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
        });
      }
      res.set('Cache-Control', 'public, max-age=60');
      res.json({
        streetId,
        date: day?.date ?? null,
        updatedAt: day ? schedules.updatedLabel(day) : null,
        houses: list,
      });
    } catch (err) {
      logger.warn({ err: String(err), streetId, q }, 'kyiv map houses API error');
      res.status(502).json(apiError('upstream', 'Довідник ДТЕК тимчасово недоступний').body);
    }
  });

  // POST /api/address {street, house, label?} — зберегти адресу (ТЗ §8.3).
  router.post('/address', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const body = (req.body ?? {}) as { street?: unknown; house?: unknown; label?: unknown; queue?: unknown };
    const street = typeof body.street === 'string' ? body.street.trim() : '';
    const house = typeof body.house === 'string' ? body.house.trim() : '';
    if (!street || !house) {
      res.status(400).json(apiError('bad_request', 'Потрібні street і house').body);
      return;
    }
    const labelRaw = typeof body.label === 'string' ? body.label.trim() : '';
    if (labelRaw.length > LABEL_MAX) {
      res.status(400).json(apiError('bad_request', `Підпис до ${LABEL_MAX} символів`).body);
      return;
    }
    const existing = await listUserAddresses(pool, userId);
    if (existing.length >= ADDRESS_LIMIT) {
      res.status(400).json(apiError('limit_10', `Максимум ${ADDRESS_LIMIT} адрес`).body);
      return;
    }
    // Етап 14 (kyiv): черга — ключ Yasno з результатів пошуку; якщо її немає
    // (застарілий клієнт), резолвимо групу через довідник ДТЕК.
    if (kyivMode && kyivDir) {
      let queue: QueueId | null =
        typeof body.queue === 'string' && isKyivGroupKey(body.queue) ? body.queue : null;
      if (!queue) {
        try {
          const streets = await kyivDir.streets(street);
          const best = streets[0];
          if (best) {
            const houses = await kyivDir.houses(best.id, house);
            const ref = houses[0] ? await kyivDir.group(best.id, houses[0].id) : null;
            if (ref) queue = kyivGroupKey(ref);
          }
        } catch (err) {
          logger.warn({ err: String(err), street, house }, 'kyiv address resolve API error');
        }
      }
      if (!queue) {
        res.status(404).json(apiError('not_found', 'Адресу не знайдено').body);
        return;
      }
      const n = await nextAddressNumber(pool, userId);
      const label = labelRaw || `📍 Адреса ${n}`;
      const id = await saveUserAddress(pool, {
        userId,
        label,
        city: 'Київ',
        street,
        house,
        queue,
        exact: true,
      });
      const saved = (await listUserAddresses(pool, userId)).find((a) => a.id === id);
      res.set('Cache-Control', 'no-store');
      res.status(201).json({ address: saved ? addressPayload(saved) : { id } });
      return;
    }
    const parsed = parseAddressQuery(`${street} ${house}`);
    if (!parsed) {
      res.status(400).json(apiError('bad_request', 'Не вдалося розпізнати адресу').body);
      return;
    }
    const index = await getIndex();
    let matches = index.lookup(parsed);
    // Явний вибір черги з фронтенду, якщо matches кілька (ТЗ §8.2).
    if (
      typeof body.queue === 'string' &&
      isQueueId(body.queue)
    ) {
      const picked = matches.find((m) => m.queue === body.queue);
      if (picked) matches = [picked];
    }
    const first = matches[0];
    if (!first) {
      res.status(404).json(apiError('not_found', 'Адресу не знайдено').body);
      return;
    }
    const n = await nextAddressNumber(pool, userId);
    const label = labelRaw || `📍 Адреса ${n}`;
    const id = await saveUserAddress(pool, {
      userId,
      label,
      city: first.city,
      street: first.street,
      house: first.house,
      queue: first.queue,
      exact: first.exact,
    });
    const saved = (await listUserAddresses(pool, userId)).find((a) => a.id === id);
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ address: saved ? addressPayload(saved) : { id } });
  });

  // PATCH /api/address/:id {label} — перейменувати (ТЗ §13).
  router.patch('/address/:id', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json(apiError('bad_request', 'Невалідний id').body);
      return;
    }
    const body = (req.body ?? {}) as { label?: unknown };
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    if (!label) {
      res.status(400).json(apiError('bad_request', 'Підпис порожній').body);
      return;
    }
    if (label.length > LABEL_MAX) {
      res.status(400).json(apiError('bad_request', `Підпис до ${LABEL_MAX} символів`).body);
      return;
    }
    const own = (await listUserAddresses(pool, userId)).some((a) => a.id === id);
    if (!own) {
      res.status(404).json(apiError('not_found', 'Адресу не знайдено').body);
      return;
    }
    const ok = await renameUserAddress(pool, id, label);
    if (!ok) {
      res.status(404).json(apiError('not_found', 'Адресу не знайдено').body);
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, id, label });
  });

  // DELETE /api/address/:id — видалити (ТЗ §13).
  router.delete('/address/:id', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json(apiError('bad_request', 'Невалідний id').body);
      return;
    }
    const own = (await listUserAddresses(pool, userId)).some((a) => a.id === id);
    if (!own) {
      res.status(404).json(apiError('not_found', 'Адресу не знайдено').body);
      return;
    }
    await deleteUserAddress(pool, id);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, id });
  });

  // ---------- «Карта» (Етап 9, ТЗ §11.2) ------------------------------------

  // GET /api/map/data — усе для екрана «Карта» одним запитом: будинки
  // (компактні масиви), інтервали відключень по чергах, лічильники «зараз»,
  // URL стилю тайлів. Координати — JOIN із street_geo (адресний індекс
  // повністю перебудовується вранці/ввечері, тож колони lat/lng там не живуть).
  router.get('/map/data', async (_req: AuthedRequest, res: Response) => {
    const [rows, geo, day] = await Promise.all([
      loadIndexRows(pool),
      loadStreetGeoMap(pool),
      schedules.today(),
    ]);

    // Вулиці дедуплікуємо (список імен), будинки — компактними кортежами
    // [streetIdx, houseNorm, lat, lng, queueIdx]: ~20 тис. записів інакше
    // розмнули б payload у кілька мегабайт.
    const streetIdx = new Map<string, number>();
    const streets: string[] = [];
    const queueIdx = new Map<string, number>(QUEUE_IDS.map((q, i) => [q, i]));
    const houses: [number, string, number, number, number][] = [];
    const housesByQueue = new Map<QueueId, number>();

    for (const r of rows) {
      const qIdx = queueIdx.get(r.queue);
      if (qIdx === undefined) continue;
      const coords = houseCoords(r.streetNorm, r.houseNorm, geo.get(r.streetNorm));
      if (!coords) continue; // вулицю ще не загеокодовано (npm run geocode)
      let sIdx = streetIdx.get(r.streetRaw);
      if (sIdx === undefined) {
        sIdx = streets.length;
        streetIdx.set(r.streetRaw, sIdx);
        streets.push(r.streetRaw);
      }
      houses.push([sIdx, r.houseNorm, coords.lat, coords.lng, qIdx]);
      housesByQueue.set(r.queue, (housesByQueue.get(r.queue) ?? 0) + 1);
    }

    // Лічильники «зараз» рахує сервер (§11.2: 🔴/🟡); для таймлайна
    // фронтенд перераховує сам із queues, цей запит — для початкового стану.
    const minute = nowKyivMinute();
    const counters = countByQueueStatus(housesByQueue, minute, day);

    const payload = schedulePayload(day);
    res.set('Cache-Control', 'public, max-age=20');
    res.json({
      ...payload,
      minute,
      mapStyleUrl: deps.mapStyleUrl ?? null,
      counters,
      streets,
      houses,
      housesTotal: rows.length,
      geocoded: houses.length,
    });
  });

  // GET /api/map/status?minute=420 — лише лічильники для довільної хвилини
  // доби (0…1439, за замовчуванням — зараз). Дешевший за /map/data: без
  // координат, щоб оновлювати 🔴/🟡 на екрані без перевантаження мапи.
  router.get('/map/status', async (req: AuthedRequest, res: Response) => {
    let minute = nowKyivMinute();
    if (req.query.minute !== undefined) {
      const m = Number(req.query.minute);
      if (!Number.isInteger(m) || m < 0 || m > 1439) {
        res.status(400).json(apiError('bad_request', 'minute — ціле 0…1439').body);
        return;
      }
      minute = m;
    }
    const [rows, day] = await Promise.all([loadIndexRows(pool), schedules.today()]);
    const housesByQueue = new Map<QueueId, number>();
    for (const r of rows) {
      if (!queueIdxSet.has(r.queue)) continue;
      housesByQueue.set(r.queue, (housesByQueue.get(r.queue) ?? 0) + 1);
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      minute,
      date: day?.date ?? null,
      counters: countByQueueStatus(housesByQueue, minute, day),
    });
  });

  // POST /api/subscription {queue, enabled} — підписка на чергу (ТЗ §13,
  // синхронізовано з налаштуваннями бота).
  router.post('/subscription', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const body = (req.body ?? {}) as { queue?: unknown; enabled?: unknown };
    const q = body.queue;
    // Етап 14 (kyiv): підписка на ключі Yasno ('1.1'…'60.1') теж валідна.
    if (typeof q !== 'string' || (!isQueueId(q) && !(kyivMode && isKyivGroupKey(q)))) {
      res.status(400).json(apiError('bad_request', 'Невалідна черга').body);
      return;
    }
    const enabled = body.enabled !== false;
    await ensureUser(pool, userId);
    const row = await getUser(pool, userId);
    const settings = loadSettings(row?.settings);
    const next = enabled
      ? mergedQueues([...settings.queues, q], [])
      : settings.queues.filter((x) => x !== q);
    await patchSettings(pool, userId, { queues: next });
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, queue: q, enabled, queues: next });
  });

  return router;
}


