// Рішення №4 п. 4.6 «А у вас?»: юніт-тести чистих функцій
// (shouldAskNeighbors / currentOutageEstimated / estimateActualOutageMinutes)
// та інтеграційні тести з фейковим пулом (insertReport, askNeighborsIfConfirmed).

import { describe, it, expect } from 'vitest';
import type { Pool } from 'pg';
import {
  shouldAskNeighbors,
  currentOutageEstimated,
  estimateActualOutageMinutes,
  askNeighborsIfConfirmed,
  type ReportsTexts,
} from '../src/notify/reports.js';
import { insertReport, type ReportRow } from '../src/storage/reports.js';

const DAY = '2026-12-22T00:00:00+02:00';
const h = (hour: number, min = 0): Date => new Date(new Date(DAY).getTime() + hour * 3_600_000 + min * 60_000);

function row(userId: number, kind: ReportRow['kind'], at: Date, queue = '20.1'): ReportRow {
  return { userId, chatId: null, queue, addressId: null, kind, at };
}

describe('shouldAskNeighbors (поріг 30 % замовника)', () => {
  it('рівно 30 % → достовірно', () => {
    expect(shouldAskNeighbors(10, 3)).toBe(true);
  });

  it('менше 30 % → ні', () => {
    expect(shouldAskNeighbors(10, 2)).toBe(false);
  });

  it('нуль користувачів / нуль підтверджень → ні', () => {
    expect(shouldAskNeighbors(0, 0)).toBe(false);
    expect(shouldAskNeighbors(10, 0)).toBe(false);
  });
});

describe('currentOutageEstimated (голосування за вікно)', () => {
  const now = h(12);

  it('більшість «світа немає» → outage', () => {
    const rows = [row(1, 'outage', h(11, 50)), row(2, 'outage', h(11, 55)), row(3, 'power_on', h(11, 58))];
    expect(currentOutageEstimated(rows, 60, now)).toEqual({ kind: 'outage', confidence: 2 / 3 });
  });

  it('більшість «світло є» → power_on', () => {
    const rows = [row(1, 'power_on', h(11, 50)), row(2, 'power_on', h(11, 55)), row(3, 'outage', h(11, 58))];
    expect(currentOutageEstimated(rows, 60, now).kind).toBe('power_on');
  });

  it('порожньо / старі звіти поза вікном → unknown', () => {
    expect(currentOutageEstimated([], 60, now)).toEqual({ kind: 'unknown', confidence: 0 });
    const old = [row(1, 'outage', h(10, 30))];
    expect(currentOutageEstimated(old, 60, now)).toEqual({ kind: 'unknown', confidence: 0 });
  });

  it('голосує останній звіт користувача, а не всі', () => {
    const rows = [row(1, 'outage', h(11, 30)), row(1, 'power_on', h(11, 59)), row(2, 'outage', h(11, 40))];
    expect(currentOutageEstimated(rows, 60, now)).toEqual({ kind: 'outage', confidence: 0.5 });
  });
});

describe('estimateActualOutageMinutes (фактичне − графік)', () => {
  const schedule = [{ start: '10:00', end: '13:00' }];

  it('пара outage→power_on: фактичне 150 хв, графік 180, delta −30', () => {
    const rows = [row(1, 'outage', h(10)), row(2, 'power_on', h(12, 30))];
    expect(estimateActualOutageMinutes(rows, schedule, DAY)).toEqual({
      actualMinutes: 150,
      scheduledMinutes: 180,
      delta: -30,
    });
  });

  it('незакритий outage рахується до кінця доби', () => {
    const rows = [row(1, 'outage', h(23))];
    const stats = estimateActualOutageMinutes(rows, [], DAY);
    expect(stats.actualMinutes).toBe(60);
    expect(stats.delta).toBe(60);
  });

  it('дві пари плюсуються; звіти інших діб ігноруються', () => {
    const rows = [
      row(1, 'outage', h(10)),
      row(2, 'power_on', h(11)),
      row(1, 'outage', h(12)),
      row(2, 'power_on', h(12, 30)),
      row(9, 'outage', new Date(new Date(DAY).getTime() + 48 * 3_600_000)),
    ];
    expect(estimateActualOutageMinutes(rows, schedule, DAY)).toEqual({
      actualMinutes: 90,
      scheduledMinutes: 180,
      delta: -90,
    });
  });
});

// ─── Фейковий пул: reports + users + app_state (патерн test/api-kyiv.test.ts) ───

type FakeState = {
  nowMs: number;
  reports: { user_id: number; chat_id: number | null; queue: string; address_id: number | null; kind: string; at: Date }[];
  users: { user_id: number; settings_json: unknown }[];
  appState: Map<string, unknown>;
  sent: { chatId: number; text: string }[];
};

function createFakePool(state: FakeState): Pool {
  return {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT 1 FROM reports')) {
        // дедуплікація: user+queue+kind за останні 30 хв
        const [uid, queue, kind] = params as [number, string, string];
        const since = state.nowMs - 30 * 60_000;
        const dup = state.reports.some(
          (r) => r.user_id === uid && r.queue === queue && r.kind === kind && r.at.getTime() > since,
        );
        return { rows: dup ? [{ '?column?': 1 }] : [], rowCount: dup ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO reports')) {
        const [uid, chatId, queue, addressId, kind, at] = params as [number, number | null, string, number | null, string, Date | null];
        state.reports.push({ user_id: uid, chat_id: chatId, queue, address_id: addressId, kind, at: at ?? new Date(state.nowMs) });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM reports') && sql.includes('ORDER BY at DESC')) {
        const [queue, sinceMin] = params as [string, number];
        const since = state.nowMs - sinceMin * 60_000;
        const rows = state.reports
          .filter((r) => r.queue === queue && r.at.getTime() > since)
          .sort((a, b) => b.at.getTime() - a.at.getTime())
          .map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('FROM users')) {
        return { rows: state.users.map((u) => ({ ...u })), rowCount: state.users.length };
      }
      if (sql.includes('FROM app_state')) {
        const key = params[0] as string;
        const value = state.appState.get(key);
        return { rows: value === undefined ? [] : [{ value }], rowCount: value === undefined ? 0 : 1 };
      }
      if (sql.includes('INSERT INTO app_state')) {
        const [key, value] = params as [string, string];
        state.appState.set(key, JSON.parse(value));
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`фейковий пул не знає запиту: ${sql.slice(0, 120)}`);
    },
  } as unknown as Pool;
}

function fakeBot(state: FakeState) {
  return {
    api: {
      sendMessage: async (chatId: number, text: string) => {
        state.sent.push({ chatId, text });
      },
    },
  };
}

const TEXTS: ReportsTexts = {
  askTitle: (q) => `👀 Черга ${q}: сусіди повідомляють, що світла немає. А у вас?`,
  askBody: 'Натисніть кнопку нижче.',
  btnNo: '❌ Немає світла',
  btnOn: '✅ Світло є',
  btnMute: '🔇 Більше не питати мене',
  callbackPrefix: 'rpt',
};

function makeState(userIds: number[], queue = '20.1'): FakeState {
  return {
    nowMs: h(12).getTime(),
    reports: [],
    users: userIds.map((id) => ({ user_id: id, settings_json: { queues: [queue] } })),
    appState: new Map(),
    sent: [],
  };
}

describe('insertReport (фейковий пул)', () => {
  it('перший звіт вставляється, повтор за 30 хв — дедуплікується', async () => {
    const state = makeState([1]);
    const pool = createFakePool(state);
    const report = { userId: 1, chatId: null, queue: '20.1', addressId: null, kind: 'outage' as const };
    expect(await insertReport(pool, report)).toBe(true);
    expect(await insertReport(pool, report)).toBe(false);
    expect(state.reports).toHaveLength(1);
  });

  it('той самий юзер, але інший kind — вставляється', async () => {
    const state = makeState([1]);
    const pool = createFakePool(state);
    expect(await insertReport(pool, { userId: 1, chatId: null, queue: '20.1', addressId: null, kind: 'outage' })).toBe(true);
    expect(await insertReport(pool, { userId: 1, chatId: null, queue: '20.1', addressId: null, kind: 'power_on' })).toBe(true);
    expect(state.reports).toHaveLength(2);
  });
});

describe('askNeighborsIfConfirmed (тригер «А у вас?»)', () => {
  it('поріг не досягнуто → нікому не розсилаємо', async () => {
    const state = makeState([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); // 10 юзерів, 1 підтвердження = 10 %
    const pool = createFakePool(state);
    const bot = fakeBot(state);
    await askNeighborsIfConfirmed({ bot, pool, now: new Date(state.nowMs) }, '20.1', 1, TEXTS);
    expect(state.sent).toHaveLength(0);
  });

  it('поріг досягнуто (3/10) → розсилка всім черги, крім репортера', async () => {
    const state = makeState([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const pool = createFakePool(state);
    const bot = fakeBot(state);
    // три різні юзери повідомили про outage
    for (const uid of [1, 2, 3]) {
      state.nowMs += 1000;
      await askNeighborsIfConfirmed({ bot, pool, now: new Date(state.nowMs) }, '20.1', uid, TEXTS);
    }
    // розсилка пішла після третього звіту: усім 10 юзерам черги, крім репортера 3
    expect(state.sent).toHaveLength(9);
    expect(state.sent.map((s) => s.chatId).sort((a, b) => a - b)).toEqual([1, 2, 4, 5, 6, 7, 8, 9, 10]);
    expect(state.sent[0].text).toContain('Черга 20.1');
  });

  it('повторний виклик тієї ж години (app_state) → розсилки немає', async () => {
    const state = makeState([1, 2, 3]);
    // 2/3 = 66 % — уже поріг; спершу розсилка
    const pool = createFakePool(state);
    const bot = fakeBot(state);
    await askNeighborsIfConfirmed({ bot, pool, now: new Date(state.nowMs) }, '20.1', 1, TEXTS);
    await askNeighborsIfConfirmed({ bot, pool, now: new Date(state.nowMs) }, '20.1', 2, TEXTS);
    expect(state.sent).toHaveLength(2); // перша розсилка: юзерам 2 і 3 (крім репортера 1)
    expect(state.sent.map((s) => s.chatId).sort()).toEqual([2, 3]);
  });
});
