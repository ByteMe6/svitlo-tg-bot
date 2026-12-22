// Геокодування вулиць київського довідника ДТЕК для інтерактивної мапи.
// Nominatim (OpenStreetMap): не більше 1 запиту/сек, User-Agent обовʼязковий.
// Позитивні відповіді кешуємо назавжди в таблиці kyiv_geo (migration v8),
// негативні — у памʼяті на 1 годину, щоб не бити Nominatim повторно.

import type { Pool } from 'pg';
import { logger } from '../logger.js';

export type GeoPoint = { lat: number; lng: number };

/** Межі Києва — захист від геокодингу «вул. Леніна» в іншому місті. */
const KYIV_BOX = { south: 50.15, north: 50.65, west: 30.15, east: 30.95 };

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'svitlo-kyiv-site/1.0 (https://light.samedy.xyz)';
const MIN_GAP_MS = 1100;

/** HTTP-функція (підставляється в тестах). */
export type GeocodeFetcher = (url: string, opts: { timeoutMs: number }) => Promise<unknown>;

type NominatimItem = {
  lat?: string;
  lon?: string;
  display_name?: string;
  boundingbox?: string[];
};

const defaultFetcher: GeocodeFetcher = async (url, opts) => {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Language': 'uk',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  return res.json();
};

/** Альтернативні запити: спершу як є, потім без типових скорочень вулиць. */
export function geocodeQueries(streetName: string): string[] {
  const clean = streetName
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[()]/g, ' ');
  const out = [`${clean}, Київ`];
  const stripped = clean
    .replace(/^(вул\.?|вулиця|просп\.?|проспект|бульв\.?|бульвар|пров\.?|провулок|пл\.?|площа|наб\.?|набережна|шосе)\s*/i, '')
    .trim();
  if (stripped && stripped.toLowerCase() !== clean.toLowerCase()) {
    out.push(`${stripped}, Київ`);
  }
  return out;
}

export function pickKyivPoint(
  data: unknown,
): (GeoPoint & { bbox?: { south: number; north: number; west: number; east: number } }) | null {
  if (!Array.isArray(data)) return null;
  for (const raw of data) {
    const item = raw as NominatimItem;
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < KYIV_BOX.south || lat > KYIV_BOX.north) continue;
    if (lng < KYIV_BOX.west || lng > KYIV_BOX.east) continue;
    const bb = item.boundingbox;
    let bbox: { south: number; north: number; west: number; east: number } | undefined;
    if (Array.isArray(bb) && bb.length === 4) {
      const [s, n, w, e] = bb.map(Number);
      if ([s, n, w, e].every((x) => Number.isFinite(x)) && s! < n! && w! < e!) {
        bbox = { south: s!, north: n!, west: w!, east: e! };
      }
    }
    return bbox ? { lat, lng, bbox } : { lat, lng };
  }
  return null;
}

function nomUrl(query: string): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'ua',
    viewbox: `${KYIV_BOX.west},${KYIV_BOX.north},${KYIV_BOX.east},${KYIV_BOX.south}`,
    bounded: '1',
    q: query,
  });
  return `${NOMINATIM_URL}?${params.toString()}`;
}

export class KyivGeo {
  private readonly mem = new Map<number, { point: GeoPoint | null; at: number }>();
  private readonly negTtlMs: number;
  private chain: Promise<unknown> = Promise.resolve();
  private lastCallAt = 0;
  private readonly now: () => number;
  private readonly fetcher: GeocodeFetcher;
  private readonly minGapMs: number;

  constructor(
    private readonly pool: Pool,
    private readonly opts: {
      timeoutMs: number;
      now?: () => number;
      fetcher?: GeocodeFetcher;
      minGapMs?: number;
      negTtlMs?: number;
    },
  ) {
    this.now = opts.now ?? Date.now;
    this.fetcher = opts.fetcher ?? defaultFetcher;
    this.minGapMs = opts.minGapMs ?? MIN_GAP_MS;
    this.negTtlMs = opts.negTtlMs ?? 60 * 60_000;
  }

  /** Координати вулиці з кешу (БД + памʼять) або через Nominatim. */
  async geocodeStreet(streetId: number, streetName: string): Promise<GeoPoint | null> {
    if (!Number.isInteger(streetId) || streetId <= 0 || !streetName.trim()) return null;

    const hit = this.mem.get(streetId);
    if (hit && (hit.point || this.now() - hit.at < this.negTtlMs)) return hit.point;

    try {
      const { rows } = await this.pool.query(
        `SELECT lat, lng FROM kyiv_geo WHERE street_id = $1`,
        [streetId],
      );
      const row = rows[0] as { lat: number | string; lng: number | string } | undefined;
      if (row) {
        const point = { lat: Number(row.lat), lng: Number(row.lng) };
        this.mem.set(streetId, { point, at: this.now() });
        return point;
      }
    } catch (err) {
      logger.warn({ err: String(err), streetId }, 'kyiv geo: помилка читання кешу');
    }

    // Мережа — послідовно з паузою ≥1.1 с (політика Nominatim).
    const task = this.chain.then(async () => {
      const wait = this.lastCallAt + this.minGapMs - this.now();
      if (wait > 0 && this.minGapMs > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCallAt = this.now();

      for (const query of geocodeQueries(streetName)) {
        try {
          const data = await this.fetcher(nomUrl(query), { timeoutMs: this.opts.timeoutMs });
          const point = pickKyivPoint(data);
          if (point) {
            await this.pool
              .query(
                `INSERT INTO kyiv_geo (street_id, street_name, lat, lng, bbox)
                 VALUES ($1, $2, $3, $4, $5::jsonb)
                 ON CONFLICT (street_id) DO UPDATE
                   SET street_name = EXCLUDED.street_name,
                       lat = EXCLUDED.lat,
                       lng = EXCLUDED.lng,
                       bbox = EXCLUDED.bbox,
                       geocoded_at = now()`,
                [
                  streetId,
                  streetName,
                  point.lat,
                  point.lng,
                  point.bbox ? JSON.stringify(point.bbox) : null,
                ],
              )
              .catch((err) =>
                logger.warn({ err: String(err), streetId }, 'kyiv geo: не збережено в БД'),
              );
            const res = { lat: point.lat, lng: point.lng };
            this.mem.set(streetId, { point: res, at: this.now() });
            return res;
          }
        } catch (err) {
          logger.warn({ err: String(err), streetId, query }, 'kyiv geo: помилка Nominatim');
        }
      }
      this.mem.set(streetId, { point: null, at: this.now() });
      return null;
    });

    this.chain = task.catch(() => undefined);
    return task;
  }
}
