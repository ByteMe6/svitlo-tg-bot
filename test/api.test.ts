// Етап 8 (ТЗ §13): інтеграційні тести HTTP API — реальний express-додаток
// з фейковим пулом БД (офлайн, без мережі): auth 401/429, /api/me,
// /api/schedule, адреси (пошук/збереження/ліміт 10/перейменування/видалення),
// підписка, формат помилок, Cache-Control.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import type { Pool } from 'pg';
import { startServer } from '../src/server.js';
import { buildInitData } from '../src/api/initdata.js';
import { createScheduleService } from '../src/bot/schedule-service.js';
import type { DaySchedule } from '../src/model/types.js';

const TOKEN = 'TEST:API';
const USER_ID = 42;

function authHeader(userId = USER_ID): string {
  const initData = buildInitData(TOKEN, { id: userId, language_code: 'uk' }, Math.floor(Date.now() / 1000));
  return `tma ${initData}`;
}

// ---------- фейковий пул: емілюємо SQL, який використовує API ----------

type Row = Record<string, unknown>;

function createFakePool(): { pool: Pool; state: { addresses: Row[]; settings: Record<string, unknown>; nextId: number } } {
  const state = {
    addresses: [] as Row[],
    settings: { lang: 'uk', queues: [] as string[] } as Record<string, unknown>,
    nextId: 1,
  };
  const today: DaySchedule = {
    date: '2026-12-18',
    updatedAt: '13:45',
    source: 'zoe_site',
    fetchedAt: new Date(),
    ranges: { '5.2': [{ start: '04:00', end: '08:00' }] },
  };

  const pool = {
    query: async (sql: string, params?: unknown[]): Promise<{ rows: Row[]; rowCount: number }> => {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT 1')) return { rows: [{ '?column?': 1 }], rowCount: 1 };

      if (s.includes('FROM users WHERE user_id')) {
        return { rows: [{ user_id: String(params?.[0]), lang: 'uk', settings_json: state.settings, state_json: null }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO users')) return { rows: [], rowCount: 1 };
      if (s.startsWith('UPDATE users SET settings_json')) {
        const patch = JSON.parse(String(params?.[1]));
        state.settings = { ...state.settings, ...patch };
        return { rows: [], rowCount: 1 };
      }

      if (s.includes('FROM address_index')) {
        return {
          rows: [
            { street_norm: 'шевченка', house_norm: '10', queue: '5.2', city: 'Запоріжжя', street_raw: 'вул. Шевченка', house_raw: '10' },
            { street_norm: 'шевченка', house_norm: '12', queue: '5.1', city: 'Запоріжжя', street_raw: 'вул. Шевченка', house_raw: '12' },
          ],
          rowCount: 2,
        };
      }

      // Етап 9: координати вулиць для /api/map/*.
      if (s.includes('FROM street_geo')) {
        return { rows: [{ street_norm: 'шевченка', lat: 47.85, lng: 35.12 }], rowCount: 1 };
      }

      if (s.includes('count(*)')) {
        const n = state.addresses.filter((a) => a.user_id === params?.[0]).length;
        return { rows: [{ n }], rowCount: 1 };
      }
      if (s.includes('FROM addresses WHERE user_id')) {
        return { rows: state.addresses.filter((a) => a.user_id === params?.[0]), rowCount: state.addresses.length };
      }
      if (s.startsWith('INSERT INTO addresses')) {
        const id = state.nextId++;
        state.addresses.push({
          id,
          user_id: params?.[0],
          chat_id: null,
          label: params?.[1],
          city: params?.[2],
          street: params?.[3],
          house: params?.[4],
          queue: params?.[5],
          exact: params?.[6],
        });
        return { rows: [{ id }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE addresses SET label')) {
        const a = state.addresses.find((x) => x.id === params?.[0]);
        if (a) a.label = params?.[1];
        return { rows: [], rowCount: a ? 1 : 0 };
      }
      if (s.startsWith('DELETE FROM addresses')) {
        state.addresses = state.addresses.filter((x) => x.id !== params?.[0]);
        return { rows: [], rowCount: 1 };
      }
      // schedules: loadDaySchedule → повертаємо день одразу (без джерел).
      if (s.includes('FROM schedules WHERE date')) {
        return {
          rows: [
            {
              queue_id: '5.2',
              ranges_json: today.ranges['5.2'],
              source: 'zoe_site',
              updated_at: '13:45',
              fetched_at: new Date(),
            },
          ],
          rowCount: 1,
        };
      }
      throw new Error(`фейковий пул не знає запиту: ${s.slice(0, 120)}`);
    },
  } as unknown as Pool;

  return { pool, state };
}

// ---------- підняття сервера на ефемерному порту ----------

let server: Server;
let base: string;
let fake: ReturnType<typeof createFakePool>;

beforeAll(async () => {
  fake = createFakePool();
  const schedules = createScheduleService({ pool: fake.pool, sources: [], timeoutMs: 1000 });
  server = startServer(0, fake.pool, {
    botToken: TOKEN,
    schedules,
    webappDir: '',
    botUsername: 'TestSvitloBot',
    supportUrl: 'https://example.org/support',
    mapStyleUrl: 'https://tiles.openfreemap.org/styles/dark',
  });
  await new Promise((r) => server.once('listening', r));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(() => r()));
});

async function api(path: string, init?: RequestInit & { auth?: string }) {
  const headers = new Headers(init?.headers);
  if (init?.auth) headers.set('authorization', init.auth);
  if (init?.body) headers.set('content-type', 'application/json');
  const res = await fetch(base + path, { ...init, headers });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, body: body as Record<string, unknown>, headers: res.headers };
}

describe('auth (ТЗ §13)', () => {
  it('без заголовка → 401 у форматі {error:{code,message}}', async () => {
    const r = await api('/api/me');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ error: { code: 'unauthorized' } });
  });

  it('з фейковим підписом → 401', async () => {
    const r = await api('/api/me', { auth: 'tma user=%7B%22id%22%3A42%7D&auth_date=1&hash=' + 'a'.repeat(64) });
    expect(r.status).toBe(401);
  });

  it('з валідною ініда́тою → 200', async () => {
    const r = await api('/api/me', { auth: authHeader() });
    expect(r.status).toBe(200);
  });

  it('після 60 запитів — 429 + Retry-After', async () => {
    // Отримуємо окремий лічильник: інший user id не допоможе (лічильник per-user,
    // але ми тестуємо саме той самий). Robимо до 61 запиту /api/me.
    let last = null;
    for (let i = 0; i < 61; i++) {
      last = await api('/api/me', { auth: authHeader(777) });
    }
    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).toBeTruthy();
  });
});

describe('/api/me', () => {
  it('повертає lang, queues, addresses; Cache-Control: no-store', async () => {
    const r = await api('/api/me', { auth: authHeader(100) });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toMatchObject({ user: { id: 100 }, lang: 'uk', queues: [], addresses: [] });
  });

  it('містить botUsername і supportUrl для мінізастосунка (етап 8)', async () => {
    const r = await api('/api/me', { auth: authHeader(102) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      botUsername: 'TestSvitloBot',
      supportUrl: 'https://example.org/support',
    });
  });
});

describe('/api/schedule (ТЗ §14.3)', () => {
  it('today: черги + updatedAt + source; Cache-Control public max-age=20', async () => {
    const r = await api('/api/schedule?date=today', { auth: authHeader(101) });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('public, max-age=20');
    expect(r.body).toMatchObject({ requested: 'today', updatedAt: '13:45', source: 'zoe_site' });
    expect((r.body as { queues: Record<string, unknown> }).queues['5.2']).toEqual([{ start: '04:00', end: '08:00' }]);
  });

  it('невалідний date → 400', async () => {
    const r = await api('/api/schedule?date=yesterday', { auth: authHeader(102) });
    expect(r.status).toBe(400);
  });

  it('/api/schedule/5.2 → ranges; невідома черга → 404', async () => {
    const ok = await api('/api/schedule/5.2', { auth: authHeader(103) });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ queue: '5.2', ranges: [{ start: '04:00', end: '08:00' }] });
    const bad = await api('/api/schedule/9.9', { auth: authHeader(103) });
    expect(bad.status).toBe(404);
  });
});

describe('/api/address (ТЗ §8.3, §13)', () => {
  it('search: знаходить чергу за адресою', async () => {
    const r = await api('/api/address/search?q=' + encodeURIComponent('вул Шевченка 10'), { auth: authHeader(200) });
    expect(r.status).toBe(200);
    const results = (r.body as { results: Array<{ queue: string; exact: boolean }> }).results;
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]!.queue).toBe('5.2');
    expect(results[0]!.exact).toBe(true);
  });

  it('search без q → 400', async () => {
    const r = await api('/api/address/search', { auth: authHeader(201) });
    expect(r.status).toBe(400);
  });

  it('POST зберігає адресу з автопідписом «📍 Адреса 1»', async () => {
    const r = await api('/api/address', {
      method: 'POST',
      auth: authHeader(202),
      body: JSON.stringify({ street: 'вул Шевченка', house: '10' }),
    });
    expect(r.status).toBe(201);
    const address = (r.body as { address: { label: string; queue: string } }).address;
    expect(address.label).toBe('📍 Адреса 1');
    expect(address.queue).toBe('5.2');
  });

  it('POST з підписом до 32 символів; довший → 400', async () => {
    const ok = await api('/api/address', {
      method: 'POST',
      auth: authHeader(203),
      body: JSON.stringify({ street: 'вул Шевченка', house: '12', label: 'Б' }),
    });
    expect(ok.status).toBe(201);
    const tooLong = await api('/api/address', {
      method: 'POST',
      auth: authHeader(203),
      body: JSON.stringify({ street: 'вул Шевченка', house: '12', label: 'Х'.repeat(33) }),
    });
    expect(tooLong.status).toBe(400);
  });

  it('PATCH перейменовує; DELETE видаляє; чужа адреса → 404', async () => {
    const saved = await api('/api/address', {
      method: 'POST',
      auth: authHeader(204),
      body: JSON.stringify({ street: 'вул Шевченка', house: '10' }),
    });
    const id = (saved.body as { address: { id: number } }).address.id;

    const renamed = await api(`/api/address/${id}`, {
      method: 'PATCH',
      auth: authHeader(204),
      body: JSON.stringify({ label: '🏠 Дім' }),
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ label: '🏠 Дім' });

    const foreign = await api(`/api/address/${id}`, {
      method: 'PATCH',
      auth: authHeader(205),
      body: JSON.stringify({ label: 'чужа' }),
    });
    expect(foreign.status).toBe(404);

    const deleted = await api(`/api/address/${id}`, { method: 'DELETE', auth: authHeader(204) });
    expect(deleted.status).toBe(200);
  });

  it('ліміт 10 адрес: 11-та → 400 limit_10', async () => {
    const uid = 206;
    for (let i = 0; i < 10; i++) {
      const r = await api('/api/address', {
        method: 'POST',
        auth: authHeader(uid),
        body: JSON.stringify({ street: 'вул Шевченка', house: String(10 + i) }),
      });
      expect(r.status).toBe(201);
    }
    const over = await api('/api/address', {
      method: 'POST',
      auth: authHeader(uid),
      body: JSON.stringify({ street: 'вул Шевченка', house: '99' }),
    });
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({ error: { code: 'limit_10' } });
  });
});

describe('/api/subscription (ТЗ §13)', () => {
  it('увімкнути/вимкнути чергу — settings.queues оновлюються', async () => {
    const on = await api('/api/subscription', {
      method: 'POST',
      auth: authHeader(300),
      body: JSON.stringify({ queue: '5.2', enabled: true }),
    });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ enabled: true, queues: ['5.2'] });

    const off = await api('/api/subscription', {
      method: 'POST',
      auth: authHeader(300),
      body: JSON.stringify({ queue: '5.2', enabled: false }),
    });
    expect(off.body).toMatchObject({ enabled: false, queues: [] });
  });

  it('невалідна черга → 400', async () => {
    const r = await api('/api/subscription', {
      method: 'POST',
      auth: authHeader(301),
      body: JSON.stringify({ queue: '9.9', enabled: true }),
    });
    expect(r.status).toBe(400);
  });
});

describe('404/формат помилок', () => {
  it('невідомий шлях → 404 {error:{code}}', async () => {
    const r = await api('/api/nope', { auth: authHeader(400) });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('«Карта» API (Етап 9, ТЗ §11.2)', () => {
  it('/api/map/data без авторизації → 401', async () => {
    const r = await api('/api/map/data');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ error: { code: 'unauthorized' } });
  });

  it('/api/map/data → будинки, черги, лічильники, стиль', async () => {
    const r = await api('/api/map/data', { auth: authHeader(500) });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('max-age');
    const b = r.body as {
      date: string | null;
      updatedAt: string | null;
      minute: number;
      mapStyleUrl: string;
      queues: Record<string, { start: string; end: string }[]>;
      counters: { out: number; power: number };
      streets: string[];
      houses: [number, string, number, number, number][];
      housesTotal: number;
      geocoded: number;
    };
    // date = фактична сьогоднішня дата Europe/Kyiv (фейк емілює BD-рядки).
    expect(b.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(b.updatedAt).toBe('13:45');
    expect(b.minute).toBeGreaterThanOrEqual(0);
    expect(b.minute).toBeLessThanOrEqual(1439);
    expect(b.mapStyleUrl).toBe('https://tiles.openfreemap.org/styles/dark');
    expect(b.queues['5.2']).toEqual([{ start: '04:00', end: '08:00' }]);
    // Обидва фейкові будинки геокодовані; координати — поблизу точки вулиці.
    expect(b.geocoded).toBe(2);
    expect(b.housesTotal).toBe(2);
    expect(b.streets).toEqual(['вул. Шевченка']);
    for (const [sIdx, house, lat, lng, qIdx] of b.houses) {
      expect(sIdx).toBe(0);
      expect(['10', '12']).toContain(house);
      expect(Math.abs(lat - 47.85)).toBeLessThan(0.001);
      expect(Math.abs(lng - 35.12)).toBeLessThan(0.001);
      expect([8, 9]).toContain(qIdx); // індекси '5.1'/'5.2' у QUEUE_IDS
    }
    // Сума лічильників = вся карта; «5.1» без інтервалів → завжди 🟡.
    expect(b.counters.out + b.counters.power).toBe(2);
    expect(b.counters.out).toBeLessThanOrEqual(1);
  });

  it('/api/map/status → лічильники для хвилини', async () => {
    const r = await api('/api/map/status?minute=720', { auth: authHeader(501) });
    expect(r.status).toBe(200);
    const b = r.body as { minute: number; counters: { out: number; power: number } };
    expect(b.minute).toBe(720);
    // 12:00 → інтервал 04:00–08:00 минув: обидва будинки зі світлом.
    expect(b.counters).toEqual({ out: 0, power: 2 });
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('/api/map/status без minute → поточна хвилина доби', async () => {
    const r = await api('/api/map/status', { auth: authHeader(502) });
    expect(r.status).toBe(200);
    const b = r.body as { minute: number };
    expect(b.minute).toBeGreaterThanOrEqual(0);
    expect(b.minute).toBeLessThanOrEqual(1439);
  });

  it('/api/map/status?minute=9999 → 400', async () => {
    const r = await api('/api/map/status?minute=9999', { auth: authHeader(503) });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error: { code: 'bad_request' } });
  });

  it('/api/map/status?minute=abc → 400', async () => {
    const r = await api('/api/map/status?minute=abc', { auth: authHeader(504) });
    expect(r.status).toBe(400);
  });
});
