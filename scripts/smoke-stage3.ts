// Smoke-тест етапу 3 на живих даних: sheets → індекс → БД → вибінкові пошуки.
// Запуск (БД на хості через 127.0.0.1:5433, див. docker-compose):
//   npx tsx scripts/smoke-stage3.ts [DATABASE_URL]
// Без аргумента: postgres://svitlo:svitlo@127.0.0.1:5433/svitlo

import { Pool } from 'pg';
import { migrate } from '../src/storage/db.js';
import { loadIndexRows } from '../src/storage/addresses.js';
import { buildAddressIndex } from '../src/core/addresses.js';
import { parseAddressQuery } from '../src/core/addresses.js';
import { refreshAddressIndex } from '../src/scheduler/addresses-refresh.js';

const DATABASE_URL =
  process.argv[2] ?? 'postgres://svitlo:svitlo@127.0.0.1:5433/svitlo';

const SAMPLE_QUERIES = [
  'бул. Шевченка 10А',
  'Шевченка 49',
  'вул. Айвазовського 7',
  'вул. Дмитра Вишневецького 40А',
  "вул. Третьої П'ятирічки 25",
  'вул. Фрунзе 7',
  'Вільнянськ, 12 Квітня 5', // село → мусить бути []
  'вул. якоїсь там незаявленої 99', // немає → []
];

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: DATABASE_URL });
  try {
    await migrate(pool);

    console.log('→ оновлюю індекс із живих sheets…');
    const summary = await refreshAddressIndex({
      pool,
      timeoutMs: 30_000,
      notifier: {
        async notifyQueueTransfers(transfers) {
          console.log('переноси черг:', transfers);
        },
      },
    });
    console.log(
      `sheet-рядків: ${summary.sheetRows}, індекс: ${summary.indexRows}, ` +
        `вставлено: ${summary.inserted}, пропущено (конфлікти PK): ${summary.skipped}, ` +
        `перевірено адрес: ${summary.rechecked}`,
    );

    const rows = await loadIndexRows(pool);
    console.log(`address_index у БД: ${rows.length} рядків`);

    const index = buildAddressIndex(rows);
    console.log('\n→ вибіркові пошуки:');
    for (const text of SAMPLE_QUERIES) {
      const q = parseAddressQuery(text);
      if (!q) {
        console.log(`  ${JSON.stringify(text)} → не адреса (null)`);
        continue;
      }
      const m = index.lookup(q);
      const desc = m
        .map((x) => `${x.queue}${x.exact ? '' : '~'} ${x.street} ${x.house}`)
        .join(' | ');
      console.log(`  ${JSON.stringify(text)} → ${desc || 'не знайдено'}`);
    }
    console.log('\nOK');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Smoke провалився:', err);
  process.exit(1);
});
