// Етап 9 (ТЗ §11.2 «Карта»): одноразове/періодичне геокодування вулиць
// Запоріжжя через Nominatim → таблиця street_geo (див. міграцію 4).
//
// Чому групуємо за street_raw: одному фізичному вулиці ЗОЕ відповідає
// кілька street_norm (старі/нові назви в дужках), тож координату шукаємо
// один раз на «сир»-назву, а в street_geo пишемо ВСІ варіанти norm —
// інакше JOIN на /api/map/data не знайшов би частину будинків.
//
// Обмеження Nominatim: максимум 1 запит/сек (тримаємось 1.1 с), User-Agent
// із контактом. Скрипт resume-безпечний: уже загеокодовані вулиці пропускає,
// хіба що передано --force.
//
// Запуск: npm run geocode -- [--force] [--limit N]

import { Pool } from 'pg';

const PG = {
  host: process.env.PGHOST ?? '127.0.0.1',
  port: Number(process.env.PGPORT ?? 5433),
  user: process.env.PGUSER ?? 'svitlo',
  password: process.env.PGPASSWORD ?? 'svitlo',
  database: process.env.PGDATABASE ?? 'svitlo',
};

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const UA = 'svitlo-zp-bot/1.0 (tsapiy.yurka@gmail.com)';
const CITY = 'Запоріжжя';

/** Префікси вулиць у street_norm ('вул володимира мономаха' → 'володимира мономаха'). */
const PREFIXES = new Set([
  'вул', 'вулиця', 'бул', 'бульвар', 'пров', 'провулок', 'проїзд', 'проулок',
  'шосе', 'просп', 'проспект', 'пр-т', 'пл', 'площа', 'наб', 'набережна',
  'туп', 'тупик', 'узв', 'узвіз', 'дорога', 'магістраль', 'траса', '/trk',
]);

type NominatimResult = {
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  addresstype?: string;
  display_name?: string;
};

/** Найкращий результат: дорога (highway) без «construction»-сміття. */
function pickBest(results: NominatimResult[]): { lat: number; lng: number } | null {
  const roads = results.filter(
    (r) =>
      (r.category === 'highway' || r.addresstype === 'road') &&
      r.type !== 'construction' &&
      r.type !== 'proposed',
  );
  const pick = roads[0] ?? null;
  if (!pick) return null;
  return { lat: Number(pick.lat), lng: Number(pick.lon) };
}

async function geocodeStreet(streetNorm: string, attempt = 0): Promise<{ lat: number; lng: number } | null> {
  const name = streetNorm.split(' ').filter((w) => !PREFIXES.has(w)).join(' ');
  if (!name) return null;
  const url =
    `${NOMINATIM}?street=${encodeURIComponent(name)}` +
    `&city=${encodeURIComponent(CITY)}&country=${encodeURIComponent('Україна')}` +
    `&format=jsonv2&addressdetails=1&limit=5`;

  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'uk' },
  });
  if (res.status === 403 || res.status === 429) {
    // Перевищення ліміту — чекаємо довше і пробуємо ще раз.
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      return geocodeStreet(streetNorm, attempt + 1);
    }
    return null;
  }
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const data = (await res.json()) as NominatimResult[];
  return pickBest(Array.isArray(data) ? data : []);
}

async function main(): Promise<void> {
  const force = process.argv.includes('--force');
  const limitIdx = process.argv.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number(process.argv[limitIdx + 1]) : Infinity;

  const pool = new Pool(PG);
  try {
    // Усі (street_raw → його norm-варіанти).
    const { rows } = await pool.query(
      `SELECT street_raw, array_agg(DISTINCT street_norm) AS norms
         FROM address_index
        GROUP BY street_raw`,
    );

    // Які raw-назви вже мають координати (для resume).
    const done = new Set<string>();
    if (!force) {
      const { rows: geo } = await pool.query(
        `SELECT DISTINCT street_raw FROM street_geo WHERE source = 'nominatim'`,
      );
      for (const g of geo) done.add(String(g.street_raw));
    }

    const todo = (rows as { street_raw: string; norms: string[] }[])
      .filter((r) => !done.has(r.street_raw))
      .slice(0, limit === Infinity ? undefined : limit);

    console.log(`Вулиць у індексі: ${rows.length}, вже геокодовано: ${done.size}, залишилось: ${todo.length}`);

    let ok = 0;
    let missed = 0;
    const missedNames: string[] = [];

    for (const r of todo) {
      // Питаємо назву з першого norm-варіанту (вони еквівалентні).
      const point = await geocodeStreet(r.norms[0] ?? r.street_raw);
      await new Promise((res) => setTimeout(res, 1100)); // ліміт 1 req/s

      if (!point) {
        missed++;
        missedNames.push(r.street_raw);
        console.log(`✗ ${r.street_raw}`);
        continue;
      }

      // Пишемо координату для ВСІХ norm-варіантів цієї вулиці.
      const values: unknown[] = [];
      const tuples = r.norms.map((norm, i) => {
        values.push(norm, r.street_raw, point.lat, point.lng);
        const b = i * 4;
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4})`;
      });
      await pool.query(
        `INSERT INTO street_geo (street_norm, street_raw, lat, lng)
         VALUES ${tuples.join(',')}
         ON CONFLICT (street_norm) DO UPDATE
           SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, geocoded_at = now()`,
        values,
      );
      ok++;
      console.log(`✓ ${r.street_raw} → ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} (${r.norms.length} варіантів)`);
    }

    console.log(`Готово: ${ok} вставлено, ${missed} не знайдено.`);
    if (missedNames.length > 0) {
      console.log('Не знайдено:', missedNames.join('; '));
    }
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
