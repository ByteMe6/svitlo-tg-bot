// Етап 14 (kyiv): API приймає ключі Yasno ('1.1'…'60.1') у режимі kyivMode
// і відкидає їх у ЗОЕ-режимі. Офлайн, без мережі: фейковий пул емілює лише
// запити, які роблять ці ендпоінти.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import type { Pool } from 'pg';
import { startServer } from '../src/server.js';
import { buildInitData } from '../src/api/initdata.js';
import { createScheduleService } from '../src/bot/schedule-service.js';
import { normalizePosterParams } from '../src/poster.js';

const TOKEN = 'TEST:KYIV';

function authHeader(userId = 42): string {
  const initData = buildInitData(TOKEN, { id: userId, language_code: 'uk' }, Math.floor(Date.now() / 1000));
  return `tma ${initData}`;
}

/** Фейковий пул: лише loadDaySchedule (сховище графіків). */
function createFakePool(): Pool {
  return {
    query: async (s: string) => {
      if (s.includes('FROM schedules WHERE date')) {
        return {
          rows: [{ queue_id: '20.1', ranges_json: [{ from: '06:00', to: '11:00' }], source: 'kyiv_yasno', updated_at: '13:45', fetched_at: new Date() }],
          rowCount: 1,
        };
      }
      throw new Error(`фейковий пул не знає запиту: ${s.slice(0, 120)}`);
    },
  } as unknown as Pool;
}

let kyivServer: Server;
let kyivBase: string;
let zoeServer: Server;
let zoeBase: string;

beforeAll(async () => {
  const pool = createFakePool();
  const schedules = createScheduleService({ pool, sources: [], timeoutMs: 1000 });
  const deps = { botToken: TOKEN, schedules, webappDir: '', botUsername: 'TestBot', supportUrl: '', mapStyleUrl: '' };
  kyivServer = startServer(0, pool, { ...deps, kyivMode: true });
  zoeServer = startServer(0, pool, { ...deps, kyivMode: false });
  // Обидва слухання підписуємо ДО await: події 'listening' можуть відпрацювати
  // в одному тіку, і пізня підписка на другу вже нічого не побачить.
  const listening = [kyivServer, zoeServer].map((s) => new Promise<void>((r) => s.once('listening', r)));
  await Promise.all(listening);
  const addr = (s: Server): string => `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  kyivBase = addr(kyivServer);
  zoeBase = addr(zoeServer);
});

afterAll(async () => {
  for (const s of [kyivServer, zoeServer]) {
    await new Promise<void>((r) => s.close(() => r()));
  }
});

describe('/api/schedule/:queue (kyiv)', () => {
  it('у kyivMode ключ Yasno валідний → 200', async () => {
    const r = await fetch(`${kyivBase}/api/schedule/20.1`, { headers: { authorization: authHeader() } });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { queue: string; ranges: unknown[] };
    expect(body.queue).toBe('20.1');
    expect(body.ranges).toEqual([{ from: '06:00', to: '11:00' }]);
  });

  it('у ЗОЕ-режимі ключ Yasno → 404', async () => {
    const r = await fetch(`${zoeBase}/api/schedule/20.1`, { headers: { authorization: authHeader() } });
    expect(r.status).toBe(404);
  });

  it('сміттєвий ключ → 404 в обох режимах', async () => {
    const r1 = await fetch(`${kyivBase}/api/schedule/abc`, { headers: { authorization: authHeader() } });
    const r2 = await fetch(`${kyivBase}/api/schedule/1.2.3`, { headers: { authorization: authHeader() } });
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
  });
});

describe('normalizePosterParams (kyiv)', () => {
  it('у kyivMode приймає ключі Yasno', () => {
    const p = normalizePosterParams(new URLSearchParams('q=20.1&q=5.2&q=60.1'), true);
    expect(p.queues).toEqual(['20.1', '5.2', '60.1']);
  });

  it('у ЗОЕ-режимі ключі Yasno відкидаються', () => {
    const p = normalizePosterParams(new URLSearchParams('q=20.1&q=5.2'));
    expect(p.queues).toEqual(['5.2']);
  });
});

// Задача 4.7: мапа «за адресами» — мережа не тикається (валідація/gating).
describe('/api/map/streets і /api/map/houses (kyiv)', () => {
  it('у ЗОЕ-режимі /map/streets → 404', async () => {
    const r = await fetch(`${zoeBase}/api/map/streets?q=Хрещатик`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(404);
  });

  it('у ЗОЕ-режимі /map/houses → 404', async () => {
    const r = await fetch(`${zoeBase}/api/map/houses?streetId=1`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(404);
  });

  it('без q → 400', async () => {
    const r = await fetch(`${kyivBase}/api/map/streets`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(400);
    const body = (await r.json()) as { error: { code: string } };
    expect(body.error.code).toBe('bad_request');
  });

  it('q коротший за 2 символи → 200 і порожньо, без запиту в ДТЕК', async () => {
    const r = await fetch(`${kyivBase}/api/map/streets?q=Х`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { streets: unknown[] };
    expect(body.streets).toEqual([]);
  });

  it('без streetId → 400', async () => {
    const r = await fetch(`${kyivBase}/api/map/houses`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(400);
  });

  it('невалідний streetId → 400', async () => {
    const r = await fetch(`${kyivBase}/api/map/houses?streetId=abc`, {
      headers: { authorization: authHeader() },
    });
    expect(r.status).toBe(400);
  });
});
