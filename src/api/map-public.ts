// Публічні (без Telegram-авторизації) ендпоінти карти Києва з офлайн-снімка.
// Монтуються і в основному HTTP-сервері, і в публічному сайті.
//
// Кешування:
//  - /api/map/meta      — версія снімка, сітка, лічильники (5 хв);
//  - /api/map/schedule  — графік 60 груп на сьогодні, ~3 КБ (20 с);
//  - /api/map/tile/x/y  — компактний тайл адрес; з ?v=… можна immutable;
//  - /api/map/search    — локальний пошук адрес у снімку.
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
} from '../storage/kyiv-map.js';

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Невеликий процесний кеш тайлів: однакові запити не йдуть у БД повторно. */
const TILE_CACHE_TTL_MS = 60_000;
const TILE_CACHE_MAX = 300;
const tileCache = new Map<string, { at: number; tile: Awaited<ReturnType<typeof loadKyivMapTile>> }>();

async function cachedTile(pool: Pool, tx: number, ty: number) {
  const key = `${tx}:${ty}`;
  const hit = tileCache.get(key);
  if (hit && Date.now() - hit.at < TILE_CACHE_TTL_MS) return hit.tile;
  const tile = await loadKyivMapTile(pool, tx, ty);
  tileCache.set(key, { at: Date.now(), tile });
  if (tileCache.size > TILE_CACHE_MAX) {
    const oldest = tileCache.keys().next().value;
    if (oldest !== undefined) tileCache.delete(oldest);
  }
  return tile;
}

export function createPublicMapRouter(pool: Pool): Router {
  const router = express.Router();

  router.get('/map/meta', async (_req: Request, res: Response) => {
    try {
      const meta = await loadKyivMapMeta(pool);
      res.set('Cache-Control', 'public, max-age=300');
      res.set('ETag', `"${meta.version}"`);
      res.json(meta);
    } catch {
      res.set('Cache-Control', 'no-store').json({ error: 'map_meta_failed' });
    }
  });

  router.get('/map/schedule', async (_req: Request, res: Response) => {
    try {
      const day = await loadDaySchedule(pool, dateKyiv());
      res.set('Cache-Control', 'public, max-age=20');
      res.json({
        date: day?.date ?? null,
        updatedAt: day?.updatedAt ?? null,
        minute: minutesOf(hhmmKyiv()),
        ranges: day?.ranges ?? {},
        cancelled: day?.cancelled ?? {},
      });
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
      const tile = await cachedTile(pool, tx, ty);
      res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
      res.set('ETag', `"t${tx}-${ty}-${tile.houses.length}"`);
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
      const items = await searchKyivMap(pool, q, 20);
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ items });
    } catch {
      res.set('Cache-Control', 'no-store').json({ items: [], error: 'map_search_failed' });
    }
  });

  return router;
}
