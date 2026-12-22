// Геокодування вулиць Києва для інтерактивної карти (Nominatim + кеш kyiv_geo).

import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { KyivGeo, geocodeQueries, pickKyivPoint } from '../src/sources/kyiv-geo.js';

function fakePool(rows: { lat: number; lng: number }[] = []): {
  pool: Pool;
  inserted: unknown[][];
} {
  const inserted: unknown[][] = [];
  const pool = {
    async query(sql: string, params?: unknown[]) {
      if (sql.includes('SELECT') && sql.includes('kyiv_geo')) {
        return { rows };
      }
      if (sql.includes('INSERT INTO kyiv_geo')) {
        inserted.push(params ?? []);
        return { rows: [] };
      }
      return { rows: [] };
    },
  } as unknown as Pool;
  return { pool, inserted };
}

describe('kyiv-geo helpers', () => {
  it('geocodeQueries: як є + без скорочення типу вулиці', () => {
    expect(geocodeQueries('вул. Хрещатик')).toEqual([
      'вул. Хрещатик, Київ',
      'Хрещатик, Київ',
    ]);
    expect(geocodeQueries('Хрещатик')).toEqual(['Хрещатик, Київ']);
  });

  it('pickKyivPoint бере лише точки в межах Києва', () => {
    expect(
      pickKyivPoint([
        { lat: '47.83', lon: '35.03' },
        { lat: '50.4472', lon: '30.5215', boundingbox: ['50.44', '50.45', '30.51', '30.53'] },
      ]),
    ).toEqual({
      lat: 50.4472,
      lng: 30.5215,
      bbox: { south: 50.44, north: 50.45, west: 30.51, east: 30.53 },
    });
    expect(pickKyivPoint([{ lat: '47.83', lon: '35.03' }])).toBeNull();
    expect(pickKyivPoint('bad')).toBeNull();
  });
});

describe('KyivGeo', () => {
  it('геокодує через фетчер і зберігає в БД, далі бере з кешу', async () => {
    const { pool, inserted } = fakePool();
    let calls = 0;
    const geo = new KyivGeo(pool, {
      timeoutMs: 1000,
      minGapMs: 0,
      fetcher: async () => {
        calls++;
        return [{ lat: '50.4472', lon: '30.5215' }];
      },
    });
    const p1 = await geo.geocodeStreet(907, 'вул. Хрещатик');
    expect(p1).toEqual({ lat: 50.4472, lng: 30.5215 });
    expect(calls).toBe(1);
    expect(inserted).toHaveLength(1);
    const p2 = await geo.geocodeStreet(907, 'вул. Хрещатик');
    expect(p2).toEqual(p1);
    expect(calls).toBe(1);
  });

  it('бере координати з БД без мережі', async () => {
    const { pool } = fakePool([{ lat: 50.45, lng: 30.52 }]);
    let calls = 0;
    const geo = new KyivGeo(pool, {
      timeoutMs: 1000,
      minGapMs: 0,
      fetcher: async () => {
        calls++;
        return [];
      },
    });
    expect(await geo.geocodeStreet(1, 'Хрещатик')).toEqual({ lat: 50.45, lng: 30.52 });
    expect(calls).toBe(0);
  });

  it('негативний результат кешується в памʼяті; помилка мережі → null', async () => {
    const { pool } = fakePool();
    let calls = 0;
    const geo = new KyivGeo(pool, {
      timeoutMs: 1000,
      minGapMs: 0,
      negTtlMs: 60_000,
      fetcher: async () => {
        calls++;
        throw new Error('network');
      },
    });
    expect(await geo.geocodeStreet(5, 'Невідома вул.')).toBeNull();
    expect(await geo.geocodeStreet(5, 'Невідома вул.')).toBeNull();
    expect(calls).toBe(1);
  });

  it('порожні/некоректні аргументи → null без мережі', async () => {
    const { pool } = fakePool();
    const geo = new KyivGeo(pool, { timeoutMs: 1000, minGapMs: 0 });
    expect(await geo.geocodeStreet(0, 'Хрещатик')).toBeNull();
    expect(await geo.geocodeStreet(1, '   ')).toBeNull();
  });
});
