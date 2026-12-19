// Сховище мапи (Етап 9, ТЗ §11.2): координати вулиць (street_geo) та будинки
// OSM, яких немає у списках ЗОЕ (osm_building, сірий шар).
//
// Точка будинку = точка його вулиці + детерміновані «дрібниці» від
// (street_norm, house_norm). Дрібниці стабільні: той самий вхід → той самий
// вихід, тому координати не «стрибають» між перезавантаженнями бота та
// щоденними перебудовами address_index (див. міграцію 4 у db.ts).

import type { Pool } from 'pg';

export type StreetPoint = { lat: number; lng: number };

/** Усі координати вулиць: street_norm → точка. */
export async function loadStreetGeoMap(pool: Pool): Promise<Map<string, StreetPoint>> {
  const { rows } = await pool.query(
    `SELECT street_norm, lat, lng FROM street_geo`,
  );
  const map = new Map<string, StreetPoint>();
  for (const r of rows as { street_norm: string; lat: number; lng: number }[]) {
    map.set(String(r.street_norm), { lat: Number(r.lat), lng: Number(r.lng) });
  }
  return map;
}

/** Вставити/оновити координати вулиць (пакетами, ON CONFLICT — оновлення). */
export async function upsertStreetGeo(
  pool: Pool,
  points: Map<string, { raw: string; lat: number; lng: number }>,
): Promise<number> {
  if (points.size === 0) return 0;
  const CHUNK = 200;
  let upserted = 0;
  const entries = [...points.entries()];
  for (let i = 0; i < entries.length; i += CHUNK) {
    const chunk = entries.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = chunk.map(([, v], j) => {
      const b = j * 4;
      values.push(chunk[j]![0], v.raw, v.lat, v.lng);
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4})`;
    });
    const res = await pool.query(
      `INSERT INTO street_geo (street_norm, street_raw, lat, lng)
       VALUES ${tuples.join(',')}
       ON CONFLICT (street_norm) DO UPDATE
         SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, geocoded_at = now()`,
      values,
    );
    upserted += res.rowCount ?? 0;
  }
  return upserted;
}

// ---------------------------------------------------------------------------
// Детерміновані дрібниці координат будинку
// ---------------------------------------------------------------------------

/** Хеш FNV-1a (32 біти) — стабільний між запусками (на відміну від Math.random). */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Псевдовипадне [0,1) з рядка+солі. */
function rand01(s: string, salt: string): number {
  return fnv1a(`${s}|${salt}`) / 0x1_0000_0000;
}

/**
 * Максимальне відхилення будинку від точки вулиці, градусах.
 * 0.0004° широти ≈ 45 м; 0.0006° довготи на 47.8°пн ≈ 45 м —
 * масштаб житлового кварталу (документовано в HANDOFF.md).
 */
const JITTER_LAT_DEG = 0.0004;
const JITTER_LNG_DEG = 0.0006;

/**
 * Детерміноване відхилення (stable jitter) для будинку: той самий
 * (street_norm, house_norm) → той самий зсув у межах диска ±45 м.
 */
export function houseJitter(streetNorm: string, houseNorm: string): { dLat: number; dLng: number } {
  const key = `${streetNorm}|${houseNorm}`;
  // Рівномірно по диску: радіус ~ sqrt(U), кут ~ U·2π.
  const r = Math.sqrt(rand01(key, 'r'));
  const a = rand01(key, 'a') * 2 * Math.PI;
  return {
    dLat: Math.sin(a) * r * JITTER_LAT_DEG,
    dLng: Math.cos(a) * r * JITTER_LNG_DEG,
  };
}

/**
 * Координати будинку: точка вулиці + дрібниці, округлені до 5 знаків
 * (~1.1 м — надто точно для точок на карті, економить трафік у payload).
 * null — якщо вулицю не геокодовано.
 */
export function houseCoords(
  streetNorm: string,
  houseNorm: string,
  point: StreetPoint | undefined,
): { lat: number; lng: number } | null {
  if (!point) return null;
  const j = houseJitter(streetNorm, houseNorm);
  return {
    lat: Math.round((point.lat + j.dLat) * 1e5) / 1e5,
    lng: Math.round((point.lng + j.dLng) * 1e5) / 1e5,
  };
}

// ---------------------------------------------------------------------------
// Сірий шар: будинки OSM, яких немає у списках ЗОЕ
// ---------------------------------------------------------------------------

export type OsmBuilding = { street: string; house: string; lat: number; lng: number };

/**
 * Будинки OSM у bbox, яких немає в address_index. Захист від дублювання —
 * за вулицею + цілою частиною номера будинку ('150а' ≈ '150'): нормалізації
 * ЗОЕ та OSM не збігаються на 100%, тож порівнюємо «м'яко» (див. HANDOFF).
 */
export async function loadOsmNotInIndex(
  pool: Pool,
  bbox: { minLat: number; minLng: number; maxLat: number; maxLng: number },
  limit = 3000,
): Promise<OsmBuilding[]> {
  const { rows } = await pool.query(
    `SELECT ob.street_raw, ob.house_raw, ob.lat, ob.lng
       FROM osm_building ob
      WHERE ob.lat BETWEEN $1 AND $2
        AND ob.lng BETWEEN $3 AND $4
        AND NOT EXISTS (
              SELECT 1 FROM address_index ai
               WHERE ai.street_norm = ob.street_norm
                 AND split_part(ai.house_norm, '/', 1) = split_part(ob.house_norm, '/', 1)
            )
        AND NOT EXISTS (
              SELECT 1 FROM address_index ai
               WHERE ai.street_norm LIKE 'вул ' || ob.street_norm
                 AND split_part(ai.house_norm, '/', 1) = split_part(ob.house_norm, '/', 1)
            )
      LIMIT $5`,
    [bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng, limit],
  );
  return (rows as { street_raw: string; house_raw: string; lat: number; lng: number }[]).map(
    (r) => ({
      street: String(r.street_raw ?? ''),
      house: String(r.house_raw ?? ''),
      lat: Number(r.lat),
      lng: Number(r.lng),
    }),
  );
}