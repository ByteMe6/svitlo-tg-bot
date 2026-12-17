// Джерело ремонтів/аварій (ТЗ §3.4): офіційний сервіс ЗОЕ «Дізнатися причину
// відсутності електропостачання» (/event/, api.php). Це послідовна адресна
// перевірка: регіон → вулиця → будинок → результат. Оновлення — кожні 10 хв.
//
// Дані: {type: 'planned'|'urgent'|'emergency', addressKey, from, to, fetchedAt}
// (§3.4: {type, streets[], houses[], from, to, queue?} — тут зведено до
// адресного вигляду, бо сервіс саме адресний).
//
// Парсинг і URL-обвідка — окремі функції; помилка будь-якого кроку = null
// (джерело ненадійне, боту не падаємо — §3.4).

const EVENT_URL = 'https://www.zoe.com.ua/event/';
const API_URL = 'https://www.zoe.com.ua/event/api.php';

export type RepairKind = 'planned' | 'urgent' | 'emergency';

export type AddressReason = {
  /** Тип робіт/аварії; null — немає або результат не вдалося визначити. */
  type: RepairKind | null;
  /** Розпарсений сирий текст ЗОЕ (напр. «планові роботи до 16:00»). */
  raw: string;
  /** Кінець робіт, 'HH:MM' або null. */
  to: string | null;
  fetchedAt: Date;
};

const TIME = '(\\d{1,2}):(\\d{2})';

/** HEX: «до 16:00» / «до 16:30» — остання позначка часу в тексті ЗОЕ. */
export function parseEndTime(raw: string): string | null {
  const re = new RegExp(`${TIME}`, 'g');
  const matches = [...raw.matchAll(re)];
  if (matches.length === 0) return null;
  const m = matches[matches.length - 1]!;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * Розкласти текст ЗОЕ на тип. Повертає null, якщо ЗОЕ не повідомляє про
 * аварію/ремонт (напр. «не зафіксовано»).
 */
export function parseRepairKind(raw: string): RepairKind | null {
  const s = raw.toLowerCase();
  if (/не зафіксов|немає|відсутн|єсвітлен/.test(s)) return null;
  if (/авар|аварій/.test(s)) return 'emergency';
  if (/терм|невідкл|негай/i.test(s)) return 'urgent';
  if (/планов|заплан|ремонт/i.test(s)) return 'planned';
  return null;
}

/** Повний текст відповіді → тип + кінець робіт. */
export function parseReasonText(raw: string): { type: RepairKind | null; to: string | null } {
  return { type: parseRepairKind(raw), to: parseEndTime(raw) };
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'uk-UA,uk;q=0.9',
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function pickId(data: unknown, query: string): string | null {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const entries = Object.entries(data as Record<string, unknown>);
    const match = entries.find(([, v]) => String(v).toLowerCase().includes(query.toLowerCase()));
    const chosen = match ?? entries[0];
    return chosen ? chosen[0] : null;
  }
  if (Array.isArray(data)) {
    const match = data.find((x) => String(x).toLowerCase().includes(query.toLowerCase()));
    return match ? String(match) : null;
  }
  return null;
}

/**
 * Перевірити адресу через сервіс ЗОЕ (послідовність як у form_api.js).
 * Повертає null, якщо сервіс недоступний, адресу не знайдено або результат
 * порожній/не розпарсився.
 */
export async function checkAddress(
  region: string,
  street: string,
  building: string,
  timeoutMs: number,
): Promise<AddressReason | null> {
  try {
    // Крок 1: регіон → id міста
    const cityData = await getJson(
      `${API_URL}?geo=city&name=${encodeURIComponent(region)}&search=${encodeURIComponent(region)}`,
      timeoutMs,
    );
    const cityId = pickId(cityData, region);
    if (!cityId) return null;

    // Крок 2: вулиця → id вулиці
    const streetData = await getJson(
      `${API_URL}?geo=street&name=${encodeURIComponent(cityId)}&search=${encodeURIComponent(street)}`,
      timeoutMs,
    );
    const streetId = pickId(streetData, street);
    if (!streetId) return null;

    // Крок 3: будинок → id будинку
    const houseData = await getJson(
      `${API_URL}?geo=building&name=${encodeURIComponent(streetId)}&search=${encodeURIComponent(building)}`,
      timeoutMs,
    );
    const houseId = pickId(houseData, building);
    if (!houseId) return null;

    // Крок 4: результат
    const raw = await getJson(
      `${API_URL}?geo=result&name=${encodeURIComponent(houseId)}&search=false`,
      timeoutMs,
    );
    const rawText = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (!rawText) return null;
    const { type, to } = parseReasonText(rawText);
    return { type, raw: rawText, to, fetchedAt: new Date() };
  } catch {
    return null;
  }
}

/** Тримач стану ремонтів: кеш TTL 10 хв (ТЗ §3.4). */
export class RepairsCache {
  private cache = new Map<string, { reason: AddressReason | null; at: number }>();

  constructor(
    private readonly timeoutMs: number,
    private readonly ttlMs: number = 10 * 60 * 1000,
  ) {}

  key(city: string, street: string, house: string): string {
    const norm = (s: string) => s.toLowerCase().replace(/[^а-яіїєґ0-9-]/gi, '');
    return `${norm(city)}|${norm(street)}|${norm(house)}`;
  }

  async current(city: string, street: string, house: string): Promise<AddressReason | null> {
    const key = this.key(city, street, house);
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.reason;
    const reason = await checkAddress(city, street, house, this.timeoutMs).catch(() => null);
    this.cache.set(key, { reason, at: Date.now() });
    return reason;
  }

  /** Перевірити всі адреси (для watcher §10.8); кеш ігнорується для свіжих. */
  async refresh(entries: { city: string; street: string; house: string }[]): Promise<AddressReason[]> {
    const out: AddressReason[] = [];
    for (const a of entries) {
      this.cache.delete(this.key(a.city, a.street, a.house));
      const r = await this.current(a.city, a.street, a.house);
      if (r) out.push(r);
    }
    return out;
  }
}
