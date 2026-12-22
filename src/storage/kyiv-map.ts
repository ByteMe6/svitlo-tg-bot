// Сховище офлайн-снімка адрес Києва для карти (міграція v9).
//
// Ідея: показувати якомога більше адрес без навантаження на сервер.
//  - адреси й групи — статичний снімок у таблиці kyiv_address (наповнює
//    скрипт scripts/kyiv-map-build.ts поза обслуговуванням запитів);
//  - тайли фіксованої сітки (0.05° × 0.05°) віддаються компактними
//    масивами з довгим Cache-Control (CDN/браузер кешують);
//  - статус (світло/немає) клієнт рахує сам із графіка 60 груп.

import type { Pool } from 'pg';

/** Розмір клітки тайла в градусах (широта × довгота). */
export const KYIV_TILE_CELL_LAT = 0.05;
export const KYIV_TILE_CELL_LNG = 0.05;
/** Початок сітки (південний захід Києва). */
export const KYIV_TILE_ORIGIN_LAT = 50.0;
export const KYIV_TILE_ORIGIN_LNG = 30.0;
/** Межі сітки, всередині яких має сенс запитувати тайли. */
export const KYIV_TILE_MIN_TX = 0;
export const KYIV_TILE_MAX_TX = 23; // 30.00 … 31.20
export const KYIV_TILE_MIN_TY = 0;
export const KYIV_TILE_MAX_TY = 15; // 50.00 … 50.80

export type KyivMapPoint = {
  streetId: number | null;
  houseId: number | null;
  street: string;
  house: string;
  lat: number;
  lng: number;
  groupKey: string;
};

/** Компактний тайл: спільні словники вулиць і груп + кортежі будинків. */
export type KyivMapTile = {
  tx: number;
  ty: number;
  streets: string[];
  groups: string[];
  /** [streetIdx, house, latE5, lngE5, groupIdx] (groupIdx = -1 → група невідома). */
  houses: [number, string, number, number, number][];
};

export type KyivMapMeta = {
  version: string;
  total: number;
  resolved: number;
  grid: {
    cellLat: number;
    cellLng: number;
    minTx: number;
    maxTx: number;
    minTy: number;
    maxTy: number;
  };
  groups: string[];
};

function round5(v: number): number {
  return Math.round(v * 1e5) / 1e5;
}

export function tileOf(lat: number, lng: number): { tx: number; ty: number } {
  return {
    tx: Math.floor((lng - KYIV_TILE_ORIGIN_LNG) / KYIV_TILE_CELL_LNG),
    ty: Math.floor((lat - KYIV_TILE_ORIGIN_LAT) / KYIV_TILE_CELL_LAT),
  };
}

/** Мета снімка для клієнта: версія (для immutable-URL), лічильники, сітка. */
export async function loadKyivMapMeta(pool: Pool): Promise<KyivMapMeta> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE group_key <> '')::int AS resolved,
            COALESCE(to_char(max(updated_at) AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS'), '0') AS version
       FROM kyiv_address`,
  );
  const row = rows[0] as { total: number; resolved: number; version: string };
  const g = await pool.query(
    `SELECT DISTINCT group_key FROM kyiv_address WHERE group_key <> '' ORDER BY group_key`,
  );
  return {
    version: `${row.version}-${row.total}`,
    total: Number(row.total),
    resolved: Number(row.resolved),
    grid: {
      cellLat: KYIV_TILE_CELL_LAT,
      cellLng: KYIV_TILE_CELL_LNG,
      minTx: KYIV_TILE_MIN_TX,
      maxTx: KYIV_TILE_MAX_TX,
      minTy: KYIV_TILE_MIN_TY,
      maxTy: KYIV_TILE_MAX_TY,
    },
    groups: (g.rows as { group_key: string }[]).map((r) => r.group_key),
  };
}

/** Один тайл сітки: усі адреси в його bbox, компактними кортежами. */
export async function loadKyivMapTile(
  pool: Pool,
  tx: number,
  ty: number,
): Promise<KyivMapTile> {
  const minLng = KYIV_TILE_ORIGIN_LNG + tx * KYIV_TILE_CELL_LNG;
  const minLat = KYIV_TILE_ORIGIN_LAT + ty * KYIV_TILE_CELL_LAT;
  const maxLng = minLng + KYIV_TILE_CELL_LNG;
  const maxLat = minLat + KYIV_TILE_CELL_LAT;
  const { rows } = await pool.query(
    `SELECT street, house, lat, lng, group_key
       FROM kyiv_address
      WHERE lat >= $1 AND lat < $2
        AND lng >= $3 AND lng < $4
      ORDER BY street, house`,
    [minLat, maxLat, minLng, maxLng],
  );
  const streetIdx = new Map<string, number>();
  const streets: string[] = [];
  const groupIdx = new Map<string, number>();
  const groups: string[] = [];
  const houses: KyivMapTile['houses'] = [];
  for (const r of rows as {
    street: string;
    house: string;
    lat: number | string;
    lng: number | string;
    group_key: string;
  }[]) {
    let si = streetIdx.get(r.street);
    if (si === undefined) {
      si = streets.length;
      streetIdx.set(r.street, si);
      streets.push(r.street);
    }
    let gi = -1;
    if (r.group_key) {
      gi = groupIdx.get(r.group_key) ?? -1;
      if (gi < 0) {
        gi = groups.length;
        groupIdx.set(r.group_key, gi);
        groups.push(r.group_key);
      }
    }
    houses.push([si, r.house, round5(Number(r.lat)), round5(Number(r.lng)), gi]);
  }
  return { tx, ty, streets, groups, houses };
}

export type KyivMapSearchItem = {
  streetId: number | null;
  houseId: number | null;
  street: string;
  house: string;
  lat: number;
  lng: number;
  groupKey: string;
};

/** Локальний пошук адрес у снімку (без звернень до ДТЕК). */
export async function searchKyivMap(
  pool: Pool,
  query: string,
  limit = 20,
): Promise<KyivMapSearchItem[]> {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const { rows } = await pool.query(
    `SELECT street_id, house_id, street, house, lat, lng, group_key
       FROM kyiv_address
      WHERE lower(street || ' ' || house) LIKE $1
      ORDER BY
        (lower(street || ' ' || house) = $2) DESC,
        (lower(street || ' ' || house) LIKE $3) DESC,
        street, house
      LIMIT $4`,
    [`%${q}%`, q, `${q}%`, limit],
  );
  return (rows as {
    street_id: number | null;
    house_id: number | null;
    street: string;
    house: string;
    lat: number | string;
    lng: number | string;
    group_key: string;
  }[]).map((r) => ({
    streetId: r.street_id,
    houseId: r.house_id,
    street: r.street,
    house: r.house,
    lat: Number(r.lat),
    lng: Number(r.lng),
    groupKey: r.group_key,
  }));
}

/** Пакетний upsert адрес (OSM-інгest та резолвер груп). */
export async function upsertKyivMapAddresses(
  pool: Pool,
  points: KyivMapPoint[],
  osmKeys?: (string | null)[],
): Promise<number> {
  if (points.length === 0) return 0;
  const CHUNK = 200;
  let affected = 0;
  for (let i = 0; i < points.length; i += CHUNK) {
    const chunk = points.slice(i, i + CHUNK);
    const keys = osmKeys?.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = chunk.map((p, j) => {
      const key = keys?.[j] ?? `dtek:${p.streetId}:${p.houseId}`;
      values.push(key, p.street, p.house, p.lat, p.lng, p.streetId, p.houseId, p.groupKey);
      const b = values.length - 8;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},'exact',CASE WHEN $${b + 8} <> '' THEN now() ELSE NULL END)`;
    });
    const res = await pool.query(
      `INSERT INTO kyiv_address
         (osm_key, street, house, lat, lng, street_id, house_id, group_key, precision, resolved_at)
       VALUES ${tuples.join(',')}
       ON CONFLICT (osm_key) DO UPDATE
         SET street = EXCLUDED.street,
             house = EXCLUDED.house,
             lat = EXCLUDED.lat,
             lng = EXCLUDED.lng,
             street_id = COALESCE(EXCLUDED.street_id, kyiv_address.street_id),
             house_id = COALESCE(EXCLUDED.house_id, kyiv_address.house_id),
             group_key = CASE WHEN EXCLUDED.group_key <> '' THEN EXCLUDED.group_key ELSE kyiv_address.group_key END,
             precision = EXCLUDED.precision,
             resolved_at = CASE WHEN EXCLUDED.group_key <> '' THEN now() ELSE kyiv_address.resolved_at END,
             updated_at = now()`,
      values,
    );
    affected += res.rowCount ?? 0;
  }
  return affected;
}
