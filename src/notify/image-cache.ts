// LRU-кеш згенерованих PNG-картинок графіків.
// Сервер має лише 1 ГБ RAM, тому однакову картинку (та сама черга/групи,
// ті самі інтервали, той самий заголовок) рендеримо один раз і віддаємо з
// кешу всім користувачам/чатам. Map зберігає порядок вставки: при
// перевищенні ліміту витісняємо найстаріший (найменш вживаний) запис.

export class LruCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly maxEntries: number) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error('LruCache: maxEntries має бути цілим >= 1');
    }
  }

  get size(): number {
    return this.map.size;
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    // Освіжаємо запис: переносимо в кінець як «нещодавно використаний».
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  clear(): void {
    this.map.clear();
  }
}

/** Глобальний кеш PNG-картинок сповіщень (32 картинки — кілька МБ RAM). */
export const scheduleImageCache = new LruCache<string, Buffer>(32);

/** Повернути PNG з кешу або зрендерити та покласти в кеш. */
export function cachedScheduleImage(key: string, render: () => Buffer): Buffer {
  const hit = scheduleImageCache.get(key);
  if (hit) return hit;
  const png = render();
  scheduleImageCache.set(key, png);
  return png;
}
