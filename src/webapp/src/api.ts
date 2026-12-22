// Кліент свого HTTP API (ТЗ §13). Жодних прямих запитів до ЗОЕ з браузера —
// лише /api/* із заголовком `Authorization: tma <initData>` (HMAC перевіряє
// сервер, src/api/initdata.ts).

import { webApp } from './tg';

/**
 * Фолбек імені бота, якщо API не надає botUsername (дзеркало
 * BOT_USERNAME_DEFAULT у src/config.ts — webapp зібрано окремим бандлом).
 */
export const BOT_USERNAME_FALLBACK = 'CheckEnergyKyivBot';

export type QueueId = string; // '1.1'…'6.2' (валідує сервер)
export type TimeRange = { start: string; end: string };

export type SavedAddress = {
  id: number;
  label: string;
  city: string;
  street: string;
  house: string;
  queue: QueueId | null;
  exact: boolean;
  queueTitle: string | null;
};

export type MeResponse = {
  user: { id: number };
  lang: 'uk' | 'ru';
  languageCode: string | null;
  settings: {
    lang: 'uk' | 'ru' | null;
    queues: QueueId[];
    [key: string]: unknown;
  };
  queues: QueueId[]; // об'єднані: явно обрані ∪ черги адрес
  addresses: SavedAddress[];
  botUsername: string | null;
  supportUrl: string | null;
};

export type ScheduleResponse = {
  requested: 'today' | 'tomorrow';
  date: string | null; // 'YYYY-MM-DD' (Europe/Kyiv); null — графіка ще немає (§14.3)
  updatedAt: string | null;
  source: string | null;
  stale: boolean;
  queues: Partial<Record<QueueId, TimeRange[]>>;
  cancelled?: Partial<Record<QueueId, TimeRange[]>>;
};

export type SearchMatch = {
  queue: QueueId;
  exact: boolean;
  street: string;
  house: string;
  city: string;
};

// --- Етап 9: «Карта» (§11.2) ---------------------------------------------------------------------

/** Компактний кортеж будинку: [індекс вулиці, номер, широта, довгота, індекс черги]. */
export type MapHouse = [streetIdx: number, house: string, lat: number, lng: number, queueIdx: number];

/** Інтервал відключення для черги (як у розкладі). */
export type MapQueueRanges = Record<QueueId, TimeRange[]>;

export type MapDataResponse = {
  date: string | null; // 'YYYY-MM-DD' (Europe/Kyiv); null — графіка ще немає (§14.3)
  updatedAt: string | null;
  stale: boolean;
  source: string | null;
  minute: number; // хвилина доби, для якої пораховані counters (Київ)
  mapStyleUrl: string | null; // OpenFreeMap-стиль за темою (§11.4)
  queues: Partial<MapQueueRanges>;
  counters: { out: number; power: number }; // «зараз»
  streets: string[]; // назви вулиць (індекси → houses)
  houses: MapHouse[];
  housesTotal: number; // всього будинків у списках ЗОЕ
  geocoded: number; // з них з координатами
};

export type MapStatusResponse = {
  minute: number;
  date: string | null;
  counters: { out: number; power: number };
};

// --- Задача 4.7: київська мапа «за адресами» ------------------------------------------------------

/** Вулиця в довіднику ДТЕК. */
export type MapStreet = { id: number; name: string };

/** Будинок на вулиці: група Yasno + інтервали відключень групи на сьогодні. */
export type MapHouseItem = {
  id: number;
  house: string;
  group: QueueId; // ключ групи Yasno ('1.1'…'60.1')
  ranges: TimeRange[];
  /** Координати для інтерактивної карти (null — вулицю не геокодовано). */
  lat?: number | null;
  lng?: number | null;
};

export type MapHousesResponse = {
  streetId: number;
  date: string | null; // 'YYYY-MM-DD' (Europe/Kyiv); null — графіка ще немає
  updatedAt: string | null;
  houses: MapHouseItem[];
};

/** Помилка API у форматі сервера {error:{code,message}}. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const initData = webApp()?.initData ?? '';
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string>) };
  if (initData) headers.Authorization = `tma ${initData}`;
  if (init?.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { ...init, headers, cache: 'no-store' });
  if (!res.ok) {
    let code = 'http_error';
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      /* не-JSON відповідь */
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

export const api = {
  me: (): Promise<MeResponse> => apiFetch('/api/me'),

  schedule: (date: 'today' | 'tomorrow'): Promise<ScheduleResponse> =>
    apiFetch(`/api/schedule?date=${date}`),

  searchAddress: (q: string): Promise<{ results: SearchMatch[] }> =>
    apiFetch(`/api/address/search?q=${encodeURIComponent(q)}`),

  saveAddress: (body: {
    street: string;
    house: string;
    label?: string;
    queue?: QueueId;
  }): Promise<{ address: SavedAddress }> =>
    apiFetch('/api/address', { method: 'POST', body: JSON.stringify(body) }),

  renameAddress: (id: number, label: string): Promise<{ ok: boolean }> =>
    apiFetch(`/api/address/${id}`, { method: 'PATCH', body: JSON.stringify({ label }) }),

  deleteAddress: (id: number): Promise<{ ok: boolean }> =>
    apiFetch(`/api/address/${id}`, { method: 'DELETE' }),

  subscribe: (queue: QueueId, enabled: boolean): Promise<{ ok: boolean; queues: QueueId[] }> =>
    apiFetch('/api/subscription', {
      method: 'POST',
      body: JSON.stringify({ queue, enabled }),
    }),

  // --- Етап 9: «Карта» -------------------------------------------------------------------------------
  mapData: (): Promise<MapDataResponse> => apiFetch('/api/map/data'),

  mapStatus: (minute?: number): Promise<MapStatusResponse> =>
    apiFetch(minute === undefined ? '/api/map/status' : `/api/map/status?minute=${minute}`),

  // --- Задача 4.7: київська мапа «за адресами» ---------------------------------------------------------
  mapStreets: (q: string): Promise<{ streets: MapStreet[] }> =>
    apiFetch(`/api/map/streets?q=${encodeURIComponent(q)}`),

  mapHouses: (streetId: number, q = '', street = ''): Promise<MapHousesResponse> =>
    apiFetch(
      `/api/map/houses?streetId=${streetId}${q ? `&q=${encodeURIComponent(q)}` : ''}${
        street ? `&street=${encodeURIComponent(street)}` : ''
      }`,
    ),
};
