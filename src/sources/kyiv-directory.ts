// Етап 15 (задача №3.3): кешований довідник адрес ДТЕК/Yasno для inline-режиму,
// webapp-пошуку та збереження адрес. Один екземпляр на процес (створюється в
// index.ts), щоб бот і HTTP-API ділили кеш.
//
// Правила (рішення замовника):
//  - TTL відповідей 5 хв (TTL_MS): графік ОЕС оновлюється рідко, а натискання
//    «пошук адреси» й набір тексту в inline дають десятки однакових запитів;
//  - негативні відповіді (група не знайдена, 404) теж кешуємо — щоб не бити
//    у ДТЕК однаковою відсутньою адресою;
//  - розмір кешу обмежений (MAX_ENTRIES): стараємеся за часом останнього
//    доступу, пам'ять не росте безмежно.

import {
  fetchKyivGroup,
  fetchKyivHouses,
  fetchKyivStreets,
  type KyivAddressItem,
  type KyivGroupRef,
} from './kyiv-yasno.js';

/** TTL кешу за замовчуванням (хв → мс). */
const DEFAULT_TTL_MS = 5 * 60 * 1000;

/** Максимум записів у кожному з кешів (вулиці/будинки/групи окремо). */
const MAX_ENTRIES = 1000;

/** Запис кешу: значення + мітка часу (мс) останнього доступу. */
type Entry<V> = { v: V; at: number };

/**
 * Кеш «ключ → значення» з TTL та обрізанням за останнім доступом.
 * Усю логіку тримаємо чистою (без this) — легко тестується з підставленим now().
 */
class TtlCache<V> {
  private readonly map = new Map<string, Entry<V>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number,
  ) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (this.now() - e.at > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    e.at = this.now(); // поновлюємо «свіжість» за останнім доступом
    return e.v;
  }

  set(key: string, v: V): void {
    if (this.map.has(key)) this.map.delete(key); // пересунути в кінець Map
    this.map.set(key, { v, at: this.now() });
    if (this.map.size > this.maxEntries) {
      // Видаляємо найстаріші за доступом (перші ключі Map — найдавніші).
      const excess = this.map.size - this.maxEntries;
      let i = 0;
      for (const k of this.map.keys()) {
        this.map.delete(k);
        if (++i >= excess) break;
      }
    }
  }
}

/** HTTP-обгортки довідника (підставляються для юніт-тестів). */
export type KyivDirectoryFetchers = {
  streets(query: string, opts: { timeoutMs: number }): Promise<KyivAddressItem[]>;
  houses(
    streetId: number,
    query: string,
    opts: { timeoutMs: number },
  ): Promise<KyivAddressItem[]>;
  group(streetId: number, houseId: number, opts: { timeoutMs: number }): Promise<KyivGroupRef | null>;
};

const defaultFetchers: KyivDirectoryFetchers = {
  streets: fetchKyivStreets,
  houses: fetchKyivHouses,
  group: fetchKyivGroup,
};

export class KyivDirectory {
  private readonly streetsCache: TtlCache<KyivAddressItem[]>;
  private readonly housesCache: TtlCache<KyivAddressItem[]>;
  /** null = 404 від ДТЕК (адреси немає) — теж кешуємо. */
  private readonly groupCache: TtlCache<KyivGroupRef | null>;

  private readonly fetchers: KyivDirectoryFetchers;

  constructor(
    private readonly opts: {
      timeoutMs: number;
      /** TTL у мс (тестування); за замовчуванням 5 хв. */
      ttlMs?: number;
      /** Годинник для тестів. */
      now?: () => number;
      /** HTTP-функції для тестів (за замовчуванням — реальні запити). */
      fetchers?: KyivDirectoryFetchers;
    },
  ) {
    this.fetchers = opts.fetchers ?? defaultFetchers;
    const now = opts.now ?? Date.now;
    const ttl = opts.ttlMs ?? DEFAULT_TTL_MS;
    const mk = <V>() => new TtlCache<V>(ttl, MAX_ENTRIES, now);
    this.streetsCache = mk();
    this.housesCache = mk();
    this.groupCache = mk();
  }

  /** Пошук вулиць (кешований). */
  async streets(query: string): Promise<KyivAddressItem[]> {
    const key = query.trim().toLowerCase();
    const hit = this.streetsCache.get(key);
    if (hit) return hit;
    const items = await this.fetchers.streets(query, { timeoutMs: this.opts.timeoutMs });
    this.streetsCache.set(key, items);
    return items;
  }

  /** Пошук будинків на вулиці (кешований). */
  async houses(streetId: number, query: string): Promise<KyivAddressItem[]> {
    const key = `${streetId}|${query.trim().toLowerCase()}`;
    const hit = this.housesCache.get(key);
    if (hit) return hit;
    const items = await this.fetchers.houses(streetId, query, { timeoutMs: this.opts.timeoutMs });
    this.housesCache.set(key, items);
    return items;
  }

  /** Група адреси (кешована; null — адреси немає у довіднику ДТЕК). */
  async group(streetId: number, houseId: number): Promise<KyivGroupRef | null> {
    const key = `${streetId}/${houseId}`;
    const hit = this.groupCache.get(key);
    if (hit !== undefined) return hit;
    const ref = await this.fetchers.group(streetId, houseId, { timeoutMs: this.opts.timeoutMs });
    this.groupCache.set(key, ref);
    return ref;
  }

  /** Група лише з кешу — БЕЗ мережевих запитів (inline: не виходимо за бюджет). */
  groupCached(streetId: number, houseId: number): KyivGroupRef | null | undefined {
    return this.groupCache.get(`${streetId}/${houseId}`);
  }
}
