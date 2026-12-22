import { Pool, type PoolClient } from 'pg';
import { logger } from '../logger.js';

export function createPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString, max: 10 });
  pool.on('error', (err) => logger.error({ err }, 'pool error'));
  return pool;
}

type Migration = { version: number; sql: string };

// Міграції идемпотентні та додаються лише згори (ТЗ §1.3: запускаються
// на старті, історія графіків не видаляється — §2.2).
const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
CREATE TABLE IF NOT EXISTS schedules (
  date         date        NOT NULL,
  queue_id     text        NOT NULL,
  ranges_json  jsonb       NOT NULL,
  source       text        NOT NULL,
  updated_at   text,
  fetched_at   timestamptz NOT NULL DEFAULT now(),
  is_final     boolean     NOT NULL DEFAULT false,
  PRIMARY KEY (date, queue_id)
);
CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules (date);

CREATE TABLE IF NOT EXISTS users (
  user_id       bigint PRIMARY KEY,
  lang          text,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  state_json    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chats (
  chat_id       bigint PRIMARY KEY,
  queues_json   jsonb NOT NULL DEFAULT '[]'::jsonb,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  state_json    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS addresses (
  id         serial PRIMARY KEY,
  user_id    bigint,
  chat_id    bigint,
  label      text   NOT NULL,
  city       text   NOT NULL DEFAULT 'Запоріжжя',
  street     text   NOT NULL,
  house      text   NOT NULL,
  queue      text,
  exact      boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses (user_id);
CREATE INDEX IF NOT EXISTS idx_addresses_chat ON addresses (chat_id);

CREATE TABLE IF NOT EXISTS deviations (
  id         serial PRIMARY KEY,
  user_id    bigint      NOT NULL,
  queue      text        NOT NULL,
  address_id integer,
  kind       text        NOT NULL CHECK (kind IN ('no_power', 'power_back')),
  at         timestamptz NOT NULL DEFAULT now(),
  scheduled  boolean     NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_deviations_user ON deviations (user_id, at DESC);

CREATE TABLE IF NOT EXISTS address_index (
  street_norm text NOT NULL,
  house_norm  text NOT NULL,
  queue       text NOT NULL,
  city        text,
  PRIMARY KEY (street_norm, house_norm)
);
`,
  },
  {
    // Етап 3: оригінальні назви вулиці/будинку зі sheets ЗОЕ — для показу
    // карток адрес без повторного завантаження таблиць.
    version: 2,
    sql: `
ALTER TABLE address_index ADD COLUMN IF NOT EXISTS street_raw text NOT NULL DEFAULT '';
ALTER TABLE address_index ADD COLUMN IF NOT EXISTS house_raw  text NOT NULL DEFAULT '';
`,
  },
  {
    // Етап 5 (ТЗ §10): сповіщення — стан watcher, ідемпотентність, службові ключі.
    version: 3,
    sql: `
CREATE TABLE IF NOT EXISTS app_state (
  key        text PRIMARY KEY,
  value      jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_state (
  chat_id    bigint NOT NULL,
  key        text    NOT NULL,
  value      jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, key)
);

-- Увага: offset — зарезервоване слово PostgreSQL, колонку названо offset_min.
CREATE TABLE IF NOT EXISTS sent_notifications (
  chat_id    bigint  NOT NULL,
  type       text    NOT NULL,
  date       text    NOT NULL,
  queue      text    NOT NULL DEFAULT '',
  range      text    NOT NULL DEFAULT '',
  offset_min integer NOT NULL DEFAULT 0,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, type, date, queue, range, offset_min)
);
CREATE INDEX IF NOT EXISTS idx_sent_notifications_chat ON sent_notifications (chat_id);
`,
  },
  {
    // Етап 9 (ТЗ §11.2 «Карта»): координати вулиць (Nominatim) та будинки
    // OSM, яких немає у списках ЗОЕ (сірий шар). Координати будинку
    // обчислюються на запит (точка вулиці + детерміновані дрібниці), тож у
    // address_index їх не зберігаємо — індекс повністю перебудовується
    // двічі на добу (replaceIndex) і колонки lat/lng зникли б щоразу.
    version: 4,
    sql: `
CREATE TABLE IF NOT EXISTS street_geo (
  street_norm text        NOT NULL,
  street_raw  text        NOT NULL DEFAULT '',
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  source      text        NOT NULL DEFAULT 'nominatim',
  geocoded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (street_norm)
);

CREATE TABLE IF NOT EXISTS osm_building (
  id          bigserial PRIMARY KEY,
  street_norm text        NOT NULL,
  house_norm  text        NOT NULL,
  street_raw  text        NOT NULL DEFAULT '',
  house_raw   text        NOT NULL DEFAULT '',
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  UNIQUE (street_norm, house_norm)
);
CREATE INDEX IF NOT EXISTS idx_osm_building_latlng ON osm_building (lat, lng);
`,
  },
  {
    // Скасовані інтервали (як в оригінальному боті): інтервал, що зник із
    // графіка протягом дня, лишається перекресленим у списку й пунктиром
    // на циферблаті. Якщо інтервал повернувся — прибираємо зі скасованих.
    version: 5,
    sql: `
ALTER TABLE schedules ADD COLUMN IF NOT EXISTS cancelled_json jsonb NOT NULL DEFAULT '[]'::jsonb;
`,
  },
  {
    // Етап 10 (ТЗ §11.5.8): аналітика подій — поки що лише poster_print
    // (POST /api/hit/poster). Таблиця загальна на майбутні події сайту
    // (§11.5.8); персональних даних і IP тут немає, адреси — обрізані.
    version: 6,
    sql: `
CREATE TABLE IF NOT EXISTS analytics_events (
  id     bigserial PRIMARY KEY,
  event  text        NOT NULL,
  a      text        NOT NULL DEFAULT '',
  q      text        NOT NULL DEFAULT '',
  u      text        NOT NULL DEFAULT '',
  via    text        NOT NULL DEFAULT '',
  at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_at ON analytics_events (event, at);
`,
  },
  {
    // Рішення №4 п. 4.6: сусідські звіти «А у вас?» — фактичні відключення
    // (kind: outage/power_on), черга Yasno 'N.M' або '' якщо невідомо.
    // Дедуплікація (user+queue+kind не частіше ніж раз на 30 хв) — у коді
    // (src/storage/reports.ts), тому UNIQUE-індекс не потрібен.
    version: 7,
    sql: `
CREATE TABLE IF NOT EXISTS reports (
  id          bigserial PRIMARY KEY,
  user_id     bigint      NOT NULL,
  chat_id     bigint,
  queue       text        NOT NULL DEFAULT '',
  address_id  integer,
  kind        text        NOT NULL CHECK (kind IN ('outage', 'power_on')),
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reports_queue_at ON reports (queue, at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_user_at  ON reports (user_id, at DESC);
`,
  },
  {
    // Публічна інтерактивна карта Києва (сайт + вебап): координати вулиць
    // довідника ДТЕК (Nominatim, 1 запит/сек, кеш назавжди) — за ними
    // розкладаємо будинки детермінованим джитером (як у ЗОЕ-мапі).
    version: 8,
    sql: `
CREATE TABLE IF NOT EXISTS kyiv_geo (
  street_id   integer PRIMARY KEY,
  street_name text    NOT NULL,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  bbox        jsonb,
  geocoded_at timestamptz NOT NULL DEFAULT now()
);
`,
  },
  {
    // Карта Києва без навантаження на сервер: офлайн-снімок адрес
    // (OSM-координати + група ДТЕК/Yasno), роздається статичними
    // тайлами з довгим кешем. Запитів до ДТЕК/Nominatim при перегляді
    // карти немає — лише читання готових тайлів і графіка 60 груп.
    // group_key = '' означає «група ще не визначена» (сіра точка).
    version: 9,
    sql: `
CREATE TABLE IF NOT EXISTS kyiv_address (
  osm_key     text PRIMARY KEY,
  street      text NOT NULL,
  house       text NOT NULL,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  street_id   integer,
  house_id    integer,
  group_key   text NOT NULL DEFAULT '',
  precision   text NOT NULL DEFAULT 'exact',
  resolved_at timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kyiv_address_latlng ON kyiv_address (lat, lng);
CREATE INDEX IF NOT EXISTS idx_kyiv_address_street_id ON kyiv_address (street_id);
CREATE INDEX IF NOT EXISTS idx_kyiv_address_group ON kyiv_address (group_key);
CREATE INDEX IF NOT EXISTS idx_kyiv_address_street_lower ON kyiv_address (lower(street));
`,
  },
];

export async function migrate(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  for (const m of MIGRATIONS) {
    const { rows } = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [
      m.version,
    ]);
    if (rows.length > 0) continue;

    const client: PoolClient = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(m.sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [m.version]);
      await client.query('COMMIT');
      logger.info({ version: m.version }, 'міграцію застосовано');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
