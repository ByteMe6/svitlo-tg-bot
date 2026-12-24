// Офлайн-складання снімка адрес Києва для карти (міграція v9).
//
// Кроки (можна запускати окремо, скрипт resume-безпечний):
//   --osm       — вивантажити адреси Києва з OpenStreetMap (Overpass) у
//                 kyiv_address (osm_key = osm:way:123 тощо);
//   --resolve   — дозаповнити групу ДТЕК/Yasno для адрес із group_key = ''
//                 (довідник ДТЕК: streets → houses → group), з обмеженням
//                 паралельності та retry; можна --limit N.
//   --import-groups <file> — імпортувати готовий словник data/kyiv-groups.json
//                 (з GitHub Actions) у kyiv_address без мережі ДТЕК.
//   --stats     — лише показати лічильники в БД.
//
// Запуск: npx tsx scripts/kyiv-map-build.ts --osm --resolve
// З Docker: docker compose exec bot node dist/scripts/... не потрібно —
// скрипт запускається з хоста (БД на 127.0.0.1:5433) або через tsx.
//
// Карта при цьому НЕ ходить у ДТЕК/Nominatim: вона читає вже готову таблицю.

import { Pool } from 'pg';
import { createGunzip } from 'node:zlib';
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fetchKyivGroup, fetchKyivHouses, fetchKyivStreets, kyivGroupKey } from '../src/sources/kyiv-yasno.js';
import { tileOf } from '../src/storage/kyiv-map.js';

const PG = {
  host: process.env.PGHOST ?? '127.0.0.1',
  port: Number(process.env.PGPORT ?? 5433),
  user: process.env.PGUSER ?? 'svitlo',
  password: process.env.PGPASSWORD ?? 'svitlo',
  database: process.env.PGDATABASE ?? 'svitlo',
};
const HTTP_TIMEOUT = 15_000;
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const UA = 'svitlo-kyiv-map/1.0 (https://light.samedy.xyz)';

/** Орієнтовні межі Києва (без далеких передмість). */
const KYIV_BBOX = { south: 50.28, west: 30.32, north: 50.56, east: 30.72 };

type OsmElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

function stripPrefix(m: string): string {
  // \b у JS не працює з кирилицею (вона не «word»-символ), тому межі
  // слова робимо явно: початок рядка/пробіл з обох боків.
  return m === '' ? '' : ' ';
}

function normStreet(s: string): string {
  let out = s
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/\./g, ' ')
    .replace(/[№,]/g, ' ');
  const words = [
    'вулиця', 'вулиц', 'вул', 'улица', 'ул',
    'проспект', 'просп', 'пр-т',
    'бульвар', 'бульв', 'б-р',
    'провулок', 'пров', 'переулок', 'пер',
    'площа', 'пл',
    'набережна', 'наб',
    'шосе', 'шоссе',
    'узвіз', 'узвоз', 'спуск',
    'проїзд', 'проезд',
  ];
  const re = new RegExp(`(^|\\s)(?:${words.join('|')})(?=\\s|$)`, 'g');
  while (re.test(out)) out = out.replace(re, '$1 ');
  return out.replace(/\s+/g, ' ').trim();
}

function normHouse(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '').replace(/[’'`]/g, '');
}

/** Нормалізація будинку як у scripts/resolve-groups.py (імпорт словника). */
function normHouseKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[\s\-–—.,]+/g, '');
}

/** Назва для показу: прибираємо зайві пробіли, лишаємо як в OSM. */
function cleanDisplay(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function fetchOverpassTile(
  bbox: { south: number; west: number; north: number; east: number },
): Promise<OsmElement[]> {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const query = `[out:json][timeout:90];
(
  node["addr:housenumber"]["addr:street"](${b});
  way["addr:housenumber"]["addr:street"](${b});
);
out center tags;`;
  for (let attempt = 0; attempt < 6; attempt++) {
    const endpoint = OVERPASS_ENDPOINTS[attempt % OVERPASS_ENDPOINTS.length]!;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(120_000),
      });
      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        await sleep(4000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const json = (await res.json()) as { elements?: OsmElement[] };
      return Array.isArray(json.elements) ? json.elements : [];
    } catch (e) {
      console.warn(`Overpass (${endpoint}): спроба ${attempt + 1} не вдалася: ${String(e)}`);
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error('Overpass: не вдалося отримати відповідь');
}

async function ingestOsm(pool: Pool): Promise<number> {
  // Ділимо місто на дрібну сітку 8×8, щоб кожен запит Overpass був
  // невеликим і не ловив 502/таймаути на щільних кварталах.
  const rows = 8;
  const cols = 8;
  const dLat = (KYIV_BBOX.north - KYIV_BBOX.south) / rows;
  const dLng = (KYIV_BBOX.east - KYIV_BBOX.west) / cols;
  let affected = 0;
  const CHUNK = 400;

  async function upsertBatch(
    points: [string, { street: string; house: string; lat: number; lng: number }][],
  ): Promise<void> {
    for (let i = 0; i < points.length; i += CHUNK) {
      const chunk = points.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const tuples = chunk.map(([key, p]) => {
        values.push(key, p.street, p.house, p.lat, p.lng);
        const b = values.length - 5;
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5})`;
      });
      const res = await pool.query(
        `INSERT INTO kyiv_address (osm_key, street, house, lat, lng)
         VALUES ${tuples.join(',')}
         ON CONFLICT (osm_key) DO UPDATE
           SET street = EXCLUDED.street,
               house = EXCLUDED.house,
               lat = EXCLUDED.lat,
               lng = EXCLUDED.lng,
               updated_at = now()`,
        values,
      );
      affected += res.rowCount ?? 0;
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const bbox = {
        south: KYIV_BBOX.south + r * dLat,
        north: KYIV_BBOX.south + (r + 1) * dLat,
        west: KYIV_BBOX.west + c * dLng,
        east: KYIV_BBOX.west + (c + 1) * dLng,
      };
      let elements: OsmElement[];
      try {
        elements = await fetchOverpassTile(bbox);
      } catch (e) {
        console.warn(`OSM: квадрант ${r * cols + c + 1} пропущено: ${String(e)}`);
        continue;
      }
      const seen = new Map<string, { street: string; house: string; lat: number; lng: number }>();
      for (const el of elements) {
        const tags = el.tags ?? {};
        const street = cleanDisplay(tags['addr:street'] ?? '');
        const house = cleanDisplay(tags['addr:housenumber'] ?? '');
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (!street || !house || typeof lat !== 'number' || typeof lng !== 'number') continue;
        const key = `osm:${el.type}:${el.id}`;
        seen.set(key, { street, house, lat, lng });
      }
      await upsertBatch([...seen.entries()]);
      console.log(
        `OSM: квадрант ${r * cols + c + 1}/${rows * cols}, у ньому ${seen.size}, всього записано ${affected}`,
      );
      await sleep(300); // ввічливість до Overpass
    }
  }
  console.log(`OSM: записано ${affected} адрес`);
  return affected;
}

type OsmAddr = { key: string; street: string; house: string; lat: number; lng: number };

async function upsertOsmAddresses(pool: Pool, points: OsmAddr[]): Promise<number> {
  const CHUNK = 400;
  let affected = 0;
  for (let i = 0; i < points.length; i += CHUNK) {
    const chunk = points.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = chunk.map((p) => {
      values.push(p.key, p.street, p.house, p.lat, p.lng);
      const b = values.length - 5;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5})`;
    });
    const res = await pool.query(
      `INSERT INTO kyiv_address (osm_key, street, house, lat, lng)
       VALUES ${tuples.join(',')}
       ON CONFLICT (osm_key) DO UPDATE
         SET street = EXCLUDED.street,
             house = EXCLUDED.house,
             lat = EXCLUDED.lat,
             lng = EXCLUDED.lng,
             updated_at = now()`,
      values,
    );
    affected += res.rowCount ?? 0;
  }
  return affected;
}

/**
 * Парсинг готового OSM XML (.osm.gz, напр. екстракт BBBike Kiew.osm.gz):
 * швидко, офлайн, без залежності від доступності Overpass.
 * Зберігаємо координати всіх node (потрібні для центроїдів way), а
 * адреси беремо з тегів addr:street + addr:housenumber.
 */
async function ingestOsmFile(pool: Pool, file: string): Promise<number> {
  const nodeCoords = new Map<string, [number, number]>();
  const out = new Map<string, OsmAddr>();
  let kind: 'node' | 'way' | 'relation' | null = null;
  let curId = '';
  let curLat = 0;
  let curLng = 0;
  let tags: Record<string, string> = {};
  let refs: string[] = [];
  let lines = 0;

  const rl = createInterface({
    input: createReadStream(file).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    lines++;
    const s = line.trim();
    if (s.startsWith('<node ')) {
      kind = 'node';
      const id = / id="([^"]+)"/.exec(s)?.[1] ?? '';
      curId = id;
      curLat = Number(/ lat="([^"]+)"/.exec(s)?.[1] ?? NaN);
      curLng = Number(/ lon="([^"]+)"/.exec(s)?.[1] ?? NaN);
      tags = {};
      refs = [];
      if (Number.isFinite(curLat) && Number.isFinite(curLng) && id) {
        nodeCoords.set(id, [curLat, curLng]);
      }
      if (s.endsWith('/>')) kind = null;
    } else if (s.startsWith('<way ')) {
      kind = 'way';
      curId = / id="([^"]+)"/.exec(s)?.[1] ?? '';
      tags = {};
      refs = [];
    } else if (s.startsWith('<relation ')) {
      kind = 'relation';
      curId = / id="([^"]+)"/.exec(s)?.[1] ?? '';
      tags = {};
      refs = [];
    } else if (s.startsWith('<nd ') && kind === 'way') {
      const r = / ref="([^"]+)"/.exec(s)?.[1];
      if (r) refs.push(r);
    } else if (s.startsWith('<tag ') && kind) {
      const k = / k="([^"]*)"/.exec(s)?.[1];
      const v = / v="([^"]*)"/.exec(s)?.[1];
      if (k && v !== undefined) tags[k] = v.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    } else if (s === '</node>') {
      if (kind === 'node') {
        const street = cleanDisplay(tags['addr:street'] ?? '');
        const house = cleanDisplay(tags['addr:housenumber'] ?? '');
        if (street && house && Number.isFinite(curLat) && Number.isFinite(curLng)) {
          const key = `osm:node:${curId}`;
          out.set(key, { key, street, house, lat: curLat, lng: curLng });
        }
      }
      kind = null;
    } else if (s === '</way>') {
      if (kind === 'way') {
        const street = cleanDisplay(tags['addr:street'] ?? '');
        const house = cleanDisplay(tags['addr:housenumber'] ?? '');
        if (street && house && refs.length > 0) {
          let lat = 0;
          let lng = 0;
          let n = 0;
          for (const r of refs) {
            const c = nodeCoords.get(r);
            if (!c) continue;
            lat += c[0];
            lng += c[1];
            n++;
          }
          if (n > 0) {
            const key = `osm:way:${curId}`;
            out.set(key, {
              key,
              street,
              house,
              lat: Math.round((lat / n) * 1e7) / 1e7,
              lng: Math.round((lng / n) * 1e7) / 1e7,
            });
          }
        }
      }
      kind = null;
    } else if (s === '</relation>') {
      kind = null;
    }
  }
  console.log(`OSM-файл: рядків ${lines}, адрес ${out.size}`);
  const affected = await upsertOsmAddresses(pool, [...out.values()]);
  console.log(`OSM-файл: записано ${affected} адрес`);
  return affected;
}

type Unresolved = { osm_key: string; street: string; house: string };

/** Підібрати вулицю ДТЕК за назвою з OSM (нормалізовано, без префіксів). */
function pickStreet(
  items: { id: number; value: string }[],
  osmStreet: string,
): { id: number; value: string } | null {
  const target = normStreet(osmStreet);
  if (!target) return null;
  let best: { id: number; value: string; score: number } | null = null;
  for (const it of items) {
    const n = normStreet(it.value);
    let score = 0;
    if (n === target) score = 100;
    else if (n.startsWith(target) || target.startsWith(n)) score = 70;
    else if (n.includes(target) || target.includes(n)) score = 50;
    if (score > 0 && (!best || score > best.score)) best = { ...it, score };
  }
  return best ? { id: best.id, value: best.value } : null;
}

function pickHouse(
  items: { id: number; value: string }[],
  osmHouse: string,
): { id: number; value: string } | null {
  const target = normHouse(osmHouse);
  let best: { id: number; value: string; score: number } | null = null;
  for (const it of items) {
    const n = normHouse(it.value);
    let score = 0;
    if (n === target) score = 100;
    else if (n.replace(/[ввод\s].*$/, '') === target) score = 60;
    else if (n.startsWith(target) && !/\d/.test(n[target.length] ?? '')) score = 40;
    else if (target.startsWith(n) && !/\d/.test(target[n.length] ?? '')) score = 40;
    if (score > 0 && (!best || score > best.score)) best = { ...it, score };
  }
  return best ? { id: best.id, value: best.value } : null;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(400 * (i + 1));
    }
  }
  throw last;
}

async function resolveAddresses(pool: Pool, limit: number | null): Promise<void> {
  const lim = limit ?? 100000;
  const { rows } = await pool.query(
    `SELECT osm_key, street, house
       FROM kyiv_address
      WHERE group_key = ''
      ORDER BY (lat - 50.4501) * (lat - 50.4501) + (lng - 30.5234) * (lng - 30.5234)
      LIMIT $1`,
    [lim],
  );
  const todo = rows as Unresolved[];
  console.log(`Резолв: до обробки ${todo.length} адрес`);

  // Кеш «вулиця OSM → вулиця ДТЕК» (одна проміс-задача на вулицю, щоб
  // паралельні адреси однієї вулиці не дублювали запит streets).
  const streetCache = new Map<string, Promise<{ id: number; value: string } | null>>();
  function getDtekStreet(street: string) {
    let p = streetCache.get(street);
    if (!p) {
      p = withRetry(() => fetchKyivStreets(normStreet(street) || street, { timeoutMs: HTTP_TIMEOUT }))
        .then((streets) => pickStreet(streets, street))
        .catch(() => null);
      streetCache.set(street, p);
    }
    return p;
  }

  // Глобальна черга з обмеженою паралельністю (вулиці з 1 будинком теж
  // не блокують інші), оновлення в БД — пакетами.
  // УВАГА: houses з порожнім query віддає лише перші 20 будинків, тому
  // запитуємо конкретний номер будинку.
  // Помірна паралельність: при CONC≥30 ДТЕК віддає антибот-челендж.
  const CONC = Number(process.env.KYIV_RESOLVE_CONC ?? 8);
  let resolved = 0;
  let done = 0;
  let idx = 0;
  const updates: { key: string; streetId: number; houseId: number; groupKey: string }[] = [];
  async function flush(): Promise<void> {
    if (updates.length === 0) return;
    const batch = updates.splice(0, updates.length);
    const values: unknown[] = [];
    const tuples = batch.map((u) => {
      values.push(u.key, u.streetId, u.houseId, u.groupKey);
      const b = values.length - 4;
      return `($${b + 1}::text,$${b + 2}::int,$${b + 3}::int,$${b + 4}::text)`;
    });
    await pool.query(
      `UPDATE kyiv_address AS a
          SET street_id = v.street_id, house_id = v.house_id, group_key = v.group_key,
              resolved_at = now(), updated_at = now()
         FROM (VALUES ${tuples.join(',')}) AS v(osm_key, street_id, house_id, group_key)
        WHERE a.osm_key = v.osm_key`,
      values,
    );
    resolved += batch.length;
  }
  async function worker(): Promise<void> {
    for (;;) {
      const i = idx++;
      if (i >= todo.length) return;
      const item = todo[i]!;
      try {
        const dtekStreet = await getDtekStreet(item.street);
        if (!dtekStreet) continue;
        const houses = await withRetry(() =>
          fetchKyivHouses(dtekStreet.id, item.house, { timeoutMs: HTTP_TIMEOUT }),
        );
        const house = pickHouse(houses, item.house);
        if (!house) continue;
        const ref = await withRetry(() =>
          fetchKyivGroup(dtekStreet.id, house.id, { timeoutMs: HTTP_TIMEOUT }),
        );
        if (!ref) continue;
        updates.push({
          key: item.osm_key,
          streetId: dtekStreet.id,
          houseId: house.id,
          groupKey: kyivGroupKey(ref),
        });
        if (updates.length >= 100) await flush();
      } catch {
        /* лишаємо unresolved — спробуємо наступного запуску */
      } finally {
        done++;
        if (done % 500 === 0) {
          console.log(`Резолв: ${done}/${todo.length}, знайдено груп: ${resolved + updates.length}`);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, todo.length) }, () => worker()));
  await flush();
  console.log(`Резолв завершено: адрес оброблено ${done}, груп знайдено ${resolved}`);
}

/**
 * Імпорт готового словника {street:{house:group}} (data/kyiv-groups.json або
 * map-groups:kyiv-groups.json) у kyiv_address: оновлюємо лише адреси без
 * групи, за нормалізованими (street, house) як у resolve-groups.py.
 * Не звертається до мережі ДТЕК — корисно після прогонів GitHub Actions.
 */
async function importGroups(pool: Pool, file: string): Promise<void> {
  const raw = JSON.parse(readFileSync(file, 'utf-8')) as {
    addresses?: Record<string, Record<string, string>>;
  };
  const addrs =
    raw && typeof raw.addresses === 'object' && raw.addresses !== null
      ? raw.addresses
      : (raw as unknown as Record<string, Record<string, string>>);
  const dict = new Map<string, string>();
  for (const [street, houses] of Object.entries(addrs ?? {})) {
    if (!houses || typeof houses !== 'object') continue;
    for (const [house, group] of Object.entries(houses)) {
      if (typeof group === 'string' && group) {
        dict.set(`${normStreet(street)}|${normHouseKey(house)}`, group);
      }
    }
  }
  console.log(`Імпорт словника: ${dict.size} нормалізованих адрес із ${file}`);
  const { rows } = await pool.query(
    `SELECT osm_key, street, house FROM kyiv_address WHERE group_key = '' ORDER BY osm_key`,
  );
  const todo = rows as { osm_key: string; street: string; house: string }[];
  const keys: string[] = [];
  const groups: string[] = [];
  for (const r of todo) {
    const g = dict.get(`${normStreet(r.street)}|${normHouseKey(r.house)}`);
    if (g) {
      keys.push(r.osm_key);
      groups.push(g);
    }
  }
  console.log(`Імпорт: unresolved ${todo.length}, знайдено в словнику ${keys.length}`);
  const CHUNK = 5000;
  let updated = 0;
  for (let i = 0; i < keys.length; i += CHUNK) {
    const ck = keys.slice(i, i + CHUNK);
    const cg = groups.slice(i, i + CHUNK);
    const res = await pool.query(
      `UPDATE kyiv_address AS a
          SET group_key = v.group_key,
              resolved_at = now(),
              updated_at = now()
         FROM unnest($1::text[], $2::text[]) AS v(osm_key, group_key)
        WHERE a.osm_key = v.osm_key AND a.group_key = ''`,
      [ck, cg],
    );
    updated += res.rowCount ?? 0;
  }
  console.log(`Імпорт завершено: оновлено адрес ${updated}`);
}

async function stats(pool: Pool): Promise<void> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE group_key <> '')::int AS resolved,
            count(DISTINCT street)::int AS streets,
            count(DISTINCT floor((lat - 50.0) / 0.05)::int * 100 + floor((lng - 30.0) / 0.05)::int)::int AS tiles
       FROM kyiv_address`,
  );
  console.log('Снімок карти:', rows[0]);
  // приклад тайлів (для перевірки меж)
  const ex = await pool.query(`SELECT lat, lng FROM kyiv_address LIMIT 1`);
  if (ex.rows[0]) console.log('Приклад тайла:', tileOf(Number(ex.rows[0].lat), Number(ex.rows[0].lng)));
}

async function main(): Promise<void> {
  // Підхоплюємо .env (напр. KYIV_PROXY_URL — карта/адреси через WireGuard).
  try {
    process.loadEnvFile('.env');
  } catch {
    /* .env може бути відсутній (CI/тести) */
  }
  const args = process.argv.slice(2);
  const doOsm = args.includes('--osm');
  const fileIdx = args.indexOf('--osm-file');
  const osmFile = fileIdx >= 0 ? args[fileIdx + 1] : undefined;
  const doResolve = args.includes('--resolve');
  const importIdx = args.indexOf('--import-groups');
  const importFile = importIdx >= 0 ? args[importIdx + 1] : undefined;
  const doStats = args.includes('--stats') || (!doOsm && !osmFile && !doResolve && !importFile);
  const limitIdx = args.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : null;

  const pool = new Pool(PG);
  try {
    if (doOsm) await ingestOsm(pool);
    if (osmFile) await ingestOsmFile(pool, osmFile);
    if (doResolve) await resolveAddresses(pool, limit);
    if (importFile) await importGroups(pool, importFile);
    if (doStats) await stats(pool);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
