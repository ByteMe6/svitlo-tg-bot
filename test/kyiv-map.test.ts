// Карта Києва без навантаження: компактні тайли офлайн-снімка адрес.

import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  KYIV_TILE_CELL_LAT,
  KYIV_TILE_CELL_LNG,
  KYIV_TILE_ORIGIN_LAT,
  KYIV_TILE_ORIGIN_LNG,
  loadKyivMapMeta,
  loadKyivMapTile,
  searchKyivMap,
  tileOf,
} from '../src/storage/kyiv-map.js';

describe('tileOf', () => {
  it('рахує індекс клітки 0.05° від початку сітки', () => {
    const t = tileOf(KYIV_TILE_ORIGIN_LAT + KYIV_TILE_CELL_LAT * 2.5, KYIV_TILE_ORIGIN_LNG + KYIV_TILE_CELL_LNG * 5.2);
    expect(t).toEqual({ tx: 5, ty: 2 });
  });

  it('Хрещатик потрапляє в очікувану клітку', () => {
    const t = tileOf(50.4501, 30.5234);
    expect(t.tx).toBe(10);
    expect(t.ty).toBe(9);
  });
});

describe('loadKyivMapTile', () => {
  it('пакує будинки у компактні кортежі зі словниками вулиць і груп', async () => {
    const pool = {
      query: async () => ({
        rows: [
          { street: 'вул. Хрещатик', house: '22', lat: 50.4501, lng: 30.5234, group_key: '20.1' },
          { street: 'вул. Хрещатик', house: '24', lat: 50.451, lng: 30.524, group_key: '20.1' },
          { street: 'вул. Богдана Хмельницького', house: '5', lat: 50.445, lng: 30.513, group_key: '' },
        ],
      }),
    } as unknown as Pool;
    const tile = await loadKyivMapTile(pool, 10, 9);
    expect(tile.streets).toEqual(['вул. Хрещатик', 'вул. Богдана Хмельницького']);
    expect(tile.groups).toEqual(['20.1']);
    expect(tile.houses).toEqual([
      [0, '22', 50.4501, 30.5234, 0],
      [0, '24', 50.451, 30.524, 0],
      [1, '5', 50.445, 30.513, -1],
    ]);
  });
});

describe('loadKyivMapMeta', () => {
  it('віддає версію, лічильники, сітку та список груп', async () => {
    let call = 0;
    const pool = {
      query: async () => {
        call++;
        if (call === 1) return { rows: [{ total: 10, resolved: 7, version: '20261222210000' }] };
        return { rows: [{ group_key: '20.1' }, { group_key: '5.1' }] };
      },
    } as unknown as Pool;
    const meta = await loadKyivMapMeta(pool);
    expect(meta.total).toBe(10);
    expect(meta.resolved).toBe(7);
    expect(meta.version).toBe('20261222210000-10');
    expect(meta.groups).toEqual(['20.1', '5.1']);
    expect(meta.grid.cellLat).toBe(0.05);
  });
});

describe('searchKyivMap', () => {
  it('короткий запит не робить SQL-запиту', async () => {
    let called = false;
    const pool = {
      query: async () => {
        called = true;
        return { rows: [] };
      },
    } as unknown as Pool;
    expect(await searchKyivMap(pool, ' Х ')).toEqual([]);
    expect(called).toBe(false);
  });

  it('повертає компактні елементи пошуку', async () => {
    const pool = {
      query: async () => ({
        rows: [
          {
            street_id: 907,
            house_id: 48239,
            street: 'вул. Хрещатик',
            house: '22',
            lat: 50.4501,
            lng: 30.5234,
            group_key: '20.1',
          },
        ],
      }),
    } as unknown as Pool;
    const items = await searchKyivMap(pool, 'Хрещатик 22');
    expect(items).toEqual([
      {
        streetId: 907,
        houseId: 48239,
        street: 'вул. Хрещатик',
        house: '22',
        lat: 50.4501,
        lng: 30.5234,
        groupKey: '20.1',
      },
    ]);
  });
});
