// Публічні (без Telegram-авторизації) ендпоінти карти Києва з офлайн-снімка.
// Монтуються і в основному HTTP-сервері, і в публічному сайті.
//
// Кешування (щоб не тримати CPU/БД на кожному запиті):
//  - meta       — 60 с у процесі + ETag/304 (If-None-Match);
//  - schedule   — 10 с у процесі (клієнти опитують раз на 20–60 с);
//  - tile/x/y   — кеш за версією снімка: тайл вантажимо з БД один раз і
//                 тримаємо до зміни версії (уся сітка ≤ 24×16 = 384 тайли);
//  - search     — LRU 60 с, до 300 запитів (нормалізований запит).
// Жодних звернень до ДТЕК/Nominatim тут немає.

import express, { type Request, type Response, type Router } from 'express';
import type { Pool } from 'pg';
import { loadDaySchedule } from '../storage/schedules.js';
import { dateKyiv, hhmmKyiv } from '../core/time.js';
import {
  KYIV_TILE_MAX_TX,
  KYIV_TILE_MAX_TY,
  KYIV_TILE_MIN_TX,
  KYIV_TILE_MIN_TY,
  loadKyivMapMeta,
  loadKyivMapTile,
  searchKyivMap,
  type KyivMapMeta,
  type KyivMapTile,
} from '../storage/kyiv-map.js';

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const META_TTL_MS = 60_000;
const TILE_CACHE_MAX = 500;
const SCHEDULE_TTL_MS = 10_000;
const SEARCH_TTL_MS = 60_000;
const SEARCH_CACHE_MAX = 300;
const SEARCH_LIMIT = 20;

/** Чи збігається If-None-Match з нашим ETag (підтримка 304). */
export function isNotModified(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .some((part) => part === etag || part === '*');
}

type Tile = KyivMapTile;
type TimeRange = { start: string; end: string };
type SchedulePayload = {
  date: string | null;
  updatedAt: string | null;
  minute: number;
  ranges: Partial<Record<string, TimeRange[]>>;
  cancelled: Partial<Record<string, TimeRange[]>>;
};

export function createPublicMapRouter(pool: Pool): Router {
  const router = express.Router();

  // --- Кеші процесу -------------------------------------------------------------
  let metaCache: { meta: KyivMapMeta; at: number } | null = null;
  let metaInflight: Promise<KyivMapMeta> | null = null;
  let tileVersion = '';
  const tileCache = new Map<string, Tile>();

  let scheduleCache: { data: SchedulePayload; at: number } | null = null;
  let scheduleInflight: Promise<SchedulePayload> | null = null;

  const searchCache = new Map<string, { items: Awaited<ReturnType<typeof searchKyivMap>>; at: number }>();
  let searchInflight = new Map<string, Promise<Awaited<ReturnType<typeof searchKyivMap>>>>();

  async function getMeta(): Promise<KyivMapMeta> {
    const now = Date.now();
    if (metaCache && now - metaCache.at < META_TTL_MS) return metaCache.meta;
    // Одночасні запити (перший екран карти просить meta + тайли) — один
    // похід у БД, решта чекають ту саму обіцянку.
    if (!metaInflight) {
      metaInflight = loadKyivMapMeta(pool)
        .then((meta) => {
          metaCache = { meta, at: Date.now() };
          if (tileVersion !== meta.version) {
            tileVersion = meta.version;
            tileCache.clear();
          }
          return meta;
        })
        .finally(() => {
          metaInflight = null;
        });
    }
    return metaInflight;
  }

  async function getTile(tx: number, ty: number, version: string): Promise<Tile> {
    const key = `${tx}:${ty}`;
    const hit = tileCache.get(key);
    if (hit) {
      // Оновлюємо LRU-позицію, щоб активні тайли не вилітали.
      tileCache.delete(key);
      tileCache.set(key, hit);
      return hit;
    }
    const tile = await loadKyivMapTile(pool, tx, ty);
    if (tileVersion === '' || tileVersion === version) {
      tileCache.set(key, tile);
      if (tileCache.size > TILE_CACHE_MAX) {
        const oldest = tileCache.keys().next().value;
        if (oldest !== undefined) tileCache.delete(oldest);
      }
    }
    return tile;
  }

  async function getSchedule(): Promise<SchedulePayload> {
    const now = Date.now();
    if (scheduleCache && now - scheduleCache.at < SCHEDULE_TTL_MS) return scheduleCache.data;
    if (!scheduleInflight) {
      scheduleInflight = loadDaySchedule(pool, dateKyiv())
        .then((day) => {
          const data: SchedulePayload = {
            date: day?.date ?? null,
            updatedAt: day?.updatedAt ?? null,
            minute: minutesOf(hhmmKyiv()),
            ranges: day?.ranges ?? {},
            cancelled: day?.cancelled ?? {},
          };
          scheduleCache = { data, at: Date.now() };
          return data;
        })
        .finally(() => {
          scheduleInflight = null;
        });
    }
    return scheduleInflight;
  }

  async function getSearch(rawQ: string) {
    const key = rawQ.trim().toLowerCase().replace(/\s+/g, ' ');
    const now = Date.now();
    const hit = searchCache.get(key);
    if (hit && now - hit.at < SEARCH_TTL_MS) {
      searchCache.delete(key);
      searchCache.set(key, hit);
      return hit.items;
    }
    let pending = searchInflight.get(key);
    if (!pending) {
      pending = searchKyivMap(pool, key, SEARCH_LIMIT)
        .then((items) => {
          searchCache.set(key, { items, at: Date.now() });
          if (searchCache.size > SEARCH_CACHE_MAX) {
            const oldest = searchCache.keys().next().value;
            if (oldest !== undefined) searchCache.delete(oldest);
          }
          return items;
        })
        .finally(() => {
          searchInflight.delete(key);
        });
      searchInflight.set(key, pending);
    }
    return pending;
  }

  router.get('/map/meta', async (req: Request, res: Response) => {
    try {
      const meta = await getMeta();
      const etag = `"${meta.version}"`;
      res.set('Cache-Control', 'public, max-age=300');
      res.set('ETag', etag);
      if (isNotModified(req.headers['if-none-match'], etag)) {
        res.status(304).end();
        return;
      }
      res.json(meta);
    } catch {
      res.set('Cache-Control', 'no-store').json({ error: 'map_meta_failed' });
    }
  });

  router.get('/map/schedule', async (_req: Request, res: Response) => {
    try {
      const data = await getSchedule();
      res.set('Cache-Control', 'public, max-age=20');
      res.json(data);
    } catch {
      res.set('Cache-Control', 'no-store').json({ error: 'map_schedule_failed' });
    }
  });

  router.get('/map/tile/:tx/:ty', async (req: Request, res: Response) => {
    const tx = Number(req.params.tx);
    const ty = Number(req.params.ty);
    if (
      !Number.isInteger(tx) ||
      !Number.isInteger(ty) ||
      tx < KYIV_TILE_MIN_TX ||
      tx > KYIV_TILE_MAX_TX ||
      ty < KYIV_TILE_MIN_TY ||
      ty > KYIV_TILE_MAX_TY
    ) {
      res.status(400).json({ error: 'bad_tile' });
      return;
    }
    try {
      const meta = await getMeta();
      const tile = await getTile(tx, ty, meta.version);
      res.set(
        'Cache-Control',
        req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      );
      res.set('ETag', `"t${tx}-${ty}-${tile.houses.length}-${meta.version}"`);
      res.json(tile);
    } catch {
      res.set('Cache-Control', 'no-store').json({ error: 'map_tile_failed' });
    }
  });

  router.get('/map/search', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ items: [] });
      return;
    }
    try {
      const items = await getSearch(q);
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ items });
    } catch {
      res.set('Cache-Control', 'no-store').json({ items: [], error: 'map_search_failed' });
    }
  });

  return router;
}
