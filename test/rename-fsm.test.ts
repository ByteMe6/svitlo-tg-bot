// Регресійні тести FSM-стану і збереження перейменування (баг «перейменування
// не зберігається»). Фейковий пул — SQL і параметри перевіряємо без реальної БД,
// тож тести проходять і в CI без Postgres.

import { describe, expect, it } from 'vitest';
import { renameUserAddress } from '../src/storage/addresses.js';
import { setState } from '../src/storage/users.js';

type FakePool = {
  queries: { sql: string; params: unknown[] }[];
  query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
};

function fakePool(): FakePool {
  const queries: { sql: string; params: unknown[] }[] = [];
  return {
    queries,
    async query(sql: string, params: unknown[]) {
      queries.push({ sql, params });
      return { rows: [] };
    },
  };
}

describe('renameUserAddress', () => {
  it('UPDATE пише нову назву для потрібного id', async () => {
    const pool = fakePool();
    await renameUserAddress(pool as never, 7, 'Дім💙');
    expect(pool.queries).toHaveLength(1);
    expect(pool.queries[0]!.sql).toMatch(/UPDATE addresses SET label/);
    expect(pool.queries[0]!.params).toEqual([7, 'Дім💙']);
  });

  it('кірилиця й емодзі в назві передаються без змін', async () => {
    const pool = fakePool();
    await renameUserAddress(pool as never, 1, 'Дім_тест');
    expect(pool.queries[0]!.params).toEqual([1, 'Дім_тест']);
  });
});

describe('setState (FSM)', () => {
  it('стан записується як jsonb', async () => {
    const pool = fakePool();
    await setState(pool as never, 42, { mode: 'rename', addressId: 7 });
    expect(pool.queries[0]!.sql).toMatch(/UPDATE users SET state_json/);
    expect(pool.queries[0]!.params).toEqual([42, JSON.stringify({ mode: 'rename', addressId: 7 })]);
  });

  it('null очищає стан', async () => {
    const pool = fakePool();
    await setState(pool as never, 42, null);
    expect(pool.queries[0]!.params).toEqual([42, 'null']);
  });
});
