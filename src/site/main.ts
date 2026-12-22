// Публічний сайт «Світло Київ»: окремий процес/контейнер (порт SITE_PORT,
// типово 3001), без акаунтів і Telegram-авторизації. Читає графіки з тієї ж
// БД (schedules, лише kyiv_yasno), адреси — через кешований довідник ДТЕК.

import express, { type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPool } from '../storage/db.js';
import { loadDaySchedule, setScheduleSources } from '../storage/schedules.js';
import { KyivDirectory } from '../sources/kyiv-directory.js';
import { kyivGroupKey, type KyivAddressItem } from '../sources/kyiv-yasno.js';
import { addDays, dateKyiv, hhmmKyiv } from '../core/time.js';
import { logger } from '../logger.js';
import { renderHomePage, renderMapPage, serializeDaySchedule } from './pages.js';
import { createPublicMapRouter } from '../api/map-public.js';
import type { TimeRange } from '../model/types.js';

const PORT = Number(process.env.SITE_PORT ?? 3001);
const BOT_USERNAME = process.env.BOT_USERNAME || 'CheckEnergyKyivBot';
const CHANNEL_URL = process.env.CHANNEL_URL || 'https://t.me/checkEnergy_Kyiv';
const TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT ?? 30) * 1000;

// У Києві в БД є старі ЗОЕ-рядки (1.2…6.2) — читаємо лише kyiv_yasno.
setScheduleSources(['kyiv_yasno']);

const pool: Pool = createPool(
  process.env.DATABASE_URL || 'postgres://svitlo:svitlo@db:5432/svitlo',
);
const kyivDir = new KyivDirectory({ timeoutMs: TIMEOUT_MS });

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const app = express();
app.disable('x-powered-by');

app.get('/healthz', async (_req: Request, res: Response) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'up' });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

// Живі дані для оновлення лічильників і бейджів без перезавантаження сторінки.
// Маршрут оголошено до загального /api-роутера карти, щоб він не перехоплював запит.
app.get('/api/day', async (_req: Request, res: Response) => {
  try {
    const todayDate = dateKyiv();
    const [today, tomorrow] = await Promise.all([
      loadDaySchedule(pool, todayDate),
      loadDaySchedule(pool, addDays(todayDate, 1)),
    ]);
    res.set('Cache-Control', 'no-cache');
    res.json({
      today: serializeDaySchedule(today),
      tomorrow: serializeDaySchedule(tomorrow),
    });
  } catch (err) {
    logger.error({ err: String(err) }, 'сайт: помилка API графіків дня');
    res.status(502).set('Cache-Control', 'no-store').json({
      today: null,
      tomorrow: null,
      error: 'schedule_unavailable',
    });
  }
});

app.get('/', async (_req: Request, res: Response) => {
  try {
    const todayDate = dateKyiv();
    const nowHhmm = hhmmKyiv();
    const [today, tomorrow] = await Promise.all([
      loadDaySchedule(pool, todayDate),
      loadDaySchedule(pool, addDays(todayDate, 1)),
    ]);
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(
      renderHomePage({
        botUsername: BOT_USERNAME,
        channelUrl: CHANNEL_URL,
        today,
        tomorrow,
        nowHhmm,
        nowDate: todayDate,
      }),
    );
  } catch (err) {
    logger.error({ err: String(err) }, 'сайт: помилка рендера головної');
    res.status(500).type('html').send('<h1>Тимчасова помилка</h1><p>Спробуйте пізніше.</p>');
  }
});

app.get('/map', (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(renderMapPage({ botUsername: BOT_USERNAME }));
});

// Карта Києва: офлайн-снімок адрес (тайли/мета/пошук) — без ДТЕК на запиті.
app.use('/api', createPublicMapRouter(pool));

app.get('/api/streets', async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) {
    res.json({ streets: [] });
    return;
  }
  try {
    const streets = await kyivDir.streets(q);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ streets: streets.slice(0, 10).map((s) => ({ id: s.id, name: s.value })) });
  } catch (err) {
    logger.warn({ err: String(err), q }, 'сайт: помилка довідника вулиць');
    res.status(502).json({ streets: [], error: 'upstream' });
  }
});

type SiteHouse = {
  id: number;
  house: string;
  group: string;
  ranges: TimeRange[];
  outNow: boolean;
};

app.get('/api/houses', async (req: Request, res: Response) => {
  const streetId = Number(req.query.streetId);
  if (!Number.isInteger(streetId) || streetId <= 0) {
    res.status(400).json({ houses: [], error: 'bad_request' });
    return;
  }
  const q = String(req.query.q ?? '').trim();
  try {
    const todayDate = dateKyiv();
    const nowMin = minutesOf(hhmmKyiv());
    const [houses, day] = await Promise.all([
      kyivDir.houses(streetId, q),
      loadDaySchedule(pool, todayDate),
    ]);
    const top = houses.slice(0, 20);
    const refs = await Promise.all(top.map((h: KyivAddressItem) => kyivDir.group(streetId, h.id).catch(() => null)));
    const list: SiteHouse[] = [];
    for (let i = 0; i < top.length; i++) {
      const ref = refs[i];
      if (!ref) continue;
      const group = kyivGroupKey(ref);
      const ranges = day?.ranges[group] ?? [];
      const outNow = ranges.some(
        (r) => nowMin >= minutesOf(r.start) && nowMin < minutesOf(r.end),
      );
      list.push({ id: top[i]!.id, house: top[i]!.value, group, ranges, outNow });
    }
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      date: day?.date ?? null,
      updatedAt: day?.updatedAt ?? null,
      houses: list,
    });
  } catch (err) {
    logger.warn({ err: String(err), streetId, q }, 'сайт: помилка довідника будинків');
    res.status(502).json({ houses: [], error: 'upstream' });
  }
});

process.env.TZ = process.env.TZ || 'Europe/Kyiv';

async function main(): Promise<void> {
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'публічний сайт запущено');
  });
}

main().catch((err) => {
  logger.error({ err: String(err) }, 'сайт: не вдалося стартувати');
  process.exit(1);
});
