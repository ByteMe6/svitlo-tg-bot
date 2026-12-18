// HTTP API мінізастосунка (ТЗ §13). Роутери монжуються в src/server.ts після
// auth-міделвеара; тут — лише бізнес-логіка ендпоінтів. Помилки завжди
// у форматі {error:{code,message}} (ТЗ §13).

import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { QueueId, TimeRange, DaySchedule } from '../model/types.js';
import { isQueueId } from '../model/types.js';
import type { ScheduleService } from '../bot/schedule-service.js';
import { loadSettings, mergedQueues } from '../bot/settings.js';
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
import { parseAddressQuery, buildAddressIndex } from '../core/addresses.js';
import type { AddressIndex } from '../protocol/index.js';
import { hhmmKyiv } from '../core/time.js';

/** Користувач, вкладений auth-міделвеаром (ТЗ §13). */
export type AuthedRequest = Request & { user?: { id: number; languageCode?: string } };

export type ApiDeps = {
  pool: Pool;
  schedules: ScheduleService;
  /** Username бота без @ — для посилання «Чому немає світла?» у TMA. */
  botUsername?: string;
  /** Посилання «Підтримати проєкт» у футері. */
  supportUrl?: string;
};

/** Ліміт збережених адрес (ТЗ §8.3: не більше 10). */
export const ADDRESS_LIMIT = 10;
/** Максимальна довжина підпису адреси (ТЗ §13). */
export const LABEL_MAX = 32;

/** Дані застаріли, якщо оновлення графіка було більше години тому (§14.2). */
const STALE_AFTER_MS = 60 * 60 * 1000;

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

// ---------- фабриця роутера ----------

export function createApiRouter(deps: ApiDeps): Router {
  const { pool, schedules } = deps;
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
  router.get('/schedule/:queue', async (req: AuthedRequest, res: Response) => {
    const q = String(req.params.queue);
    if (!isQueueId(q)) {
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

  // GET /api/address/search?q= — пошук адреси (ТЗ §3.5, §13).
  router.get('/address/search', async (req: AuthedRequest, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json(apiError('bad_request', 'Параметр q обовʼязковий').body);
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

  // POST /api/subscription {queue, enabled} — підписка на чергу (ТЗ §13,
  // синхронізовано з налаштуваннями бота).
  router.post('/subscription', async (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const body = (req.body ?? {}) as { queue?: unknown; enabled?: unknown };
    const q = body.queue;
    if (typeof q !== 'string' || !isQueueId(q)) {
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


