// HTTP-сервіс (ТЗ §1.3, §13): /healthz для Docker healthcheck, /api/* для
// мінізастосунка з HMAC-перевіркою initData, статика /webapp/ із dist.

import express, { type Request, type Response, type NextFunction } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import type { Pool } from 'pg';
import { logger } from './logger.js';
import type { ScheduleService } from './bot/schedule-service.js';
import { validateInitData } from './api/initdata.js';
import { RateLimiter } from './api/rate-limit.js';
import { createApiRouter, type AuthedRequest } from './api/routes.js';
import { createPublicMapRouter } from './api/map-public.js';
import { getQrSvg, normalizePosterParams, qrDeepLink, renderPosterPage } from './poster.js';
import { renderKyivStatusCard } from './notify/channel-image.js';
import { formatDateHuman } from './bot/format.js';
import { getT } from './bot/locale.js';
import { BOT_USERNAME_DEFAULT } from './config.js';
import { recordAnalytics } from './storage/analytics.js';
import type { KyivDirectory } from './sources/kyiv-directory.js';

export type ServerDeps = {
  /** BOT_TOKEN — для перевірки підпису initData (ТЗ §13). */
  botToken: string;
  schedules: ScheduleService;
  /** Каталог зі зібраним фронтендом (webapp/dist); порожньо — статика вимкнена. */
  webappDir?: string;
  /** Username бота без @ (BOT_USERNAME) — для /api/me та кнопки «Розклад». */
  botUsername?: string;
  /** Посилання «Підтримати проєкт» (SUPPORT_URL). */
  supportUrl?: string;
  /** URL стилю тайлів «Карти» (MAP_STYLE_URL, ТЗ §11.2). */
  mapStyleUrl?: string;
  /** Публичный хост сайту (WEBAPP_BASE_URL) — футер постера (ТЗ §11.3). */
  siteUrl?: string;
  /** Етап 14: київський режим — Yasno-черги, постер без чекбоксів ЗОЕ. */
  kyivMode?: boolean;
  /** Задача №3.3: спільний кешований довідник ДТЕК (бот + API). */
  kyivDirectory?: KyivDirectory;
};

/** ТЗ §13: 60 запитів/хвилину на користувача. */
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

export function startServer(port: number, pool: Pool, deps: ServerDeps): Server {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/healthz', async (_req: Request, res: Response) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  // --- Публічний постер «Оголошення для під'їзду» (ТЗ §11.3) ----------------
  // Без авторизації: QR генерується сервером, JS лише для друку/масштабу.
  // Кеш обмежений за payload'ом (унікальних QR мало).
  const posterUsername = deps.botUsername || BOT_USERNAME_DEFAULT;
  const sendPoster = async (req: Request, res: Response): Promise<void> => {
    try {
      const sp = new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'));
      // Етап 14 (kyiv): у query приймаємо й ключі Yasno ('20.1' і т.п.).
      const { address, queues } = normalizePosterParams(sp, deps.kyivMode === true);
      const qrSvg = await getQrSvg(qrDeepLink(posterUsername, queues));
      res
        .status(200)
        .set('Content-Type', 'text/html; charset=utf-8')
        .set('Cache-Control', 'public, max-age=60')
        .send(
          renderPosterPage({
            botUsername: posterUsername,
            siteUrl: deps.siteUrl,
            address,
            queues,
            qrSvg,
            kyiv: deps.kyivMode === true,
          }),
        );
    } catch (err) {
      logger.error({ err: String(err) }, 'помилка рендера постера');
      res.status(500).type('text/plain').send('Помилка генерації постера');
    }
  };
  app.get(['/poster', '/poster/'], (req, res) => { void sendPoster(req, res); });

  // --- Публічна картинка графіка для inline-режиму (photo_url → JPEG) ----
  // Telegram вимагає для InlineQueryResultPhoto саме JPEG за URL.
  const inlineChartCache = new Map<string, { jpg: Buffer; at: number }>();
  app.get('/api/inline-chart/:file', (req: Request, res: Response) => {
    void (async () => {
      try {
        const m = /^(\d{1,2}\.\d)\.jpg$/.exec(String(req.params.file));
        if (!m) {
          res.status(404).type('text/plain').send('not found');
          return;
        }
        const queue = m[1]!;
        const lang: 'uk' | 'ru' = req.query.lang === 'ru' ? 'ru' : 'uk';
        const day = await deps.schedules.today();
        if (!day) {
          res.status(404).type('text/plain').send('schedule not found');
          return;
        }
        const ranges = day.ranges[queue as keyof typeof day.ranges] ?? [];
        const updated = deps.schedules.updatedLabel(day);
        const key = `${queue}|${day.date}|${updated ?? ''}|${lang}|${JSON.stringify(ranges)}`;
        let hit = inlineChartCache.get(key);
        const now = Date.now();
        if (!hit) {
          const t = getT(lang);
          const subtitle = [
            formatDateHuman(day.date, lang),
            updated ? `${t.UPDATED_WORD} ${updated}` : null,
          ]
            .filter((x): x is string => !!x)
            .join(' · ');
          const jpg = renderKyivStatusCard({
            title: lang === 'ru' ? 'График отключений на сегодня' : 'Графік відключень на сьогодні',
            subtitle,
            queue,
            label: null,
            ranges,
            lang,
            format: 'jpeg',
          });
          hit = { jpg, at: now };
          if (inlineChartCache.size > 200) {
            for (const [k, v] of inlineChartCache) {
              if (now - v.at > 300_000 || inlineChartCache.size > 200) inlineChartCache.delete(k);
            }
          }
          inlineChartCache.set(key, hit);
        }
        res
          .status(200)
          .set('Content-Type', 'image/jpeg')
          .set('Cache-Control', 'public, max-age=60')
          .send(hit.jpg);
      } catch (err) {
        logger.error({ err: String(err) }, 'inline chart: помилка рендера');
        res.status(500).type('text/plain').send('chart error');
      }
    })();
  });

  // Аналітичний beacon друку (ТЗ §11.5.8): публічний, без initData, не більше
  // одного разу за відкриття (клієнт гарантує; тут — м'який ліміт на IP).
  const posterLimiter = new RateLimiter({ limit: 10, windowMs: 60_000 });
  app.post('/api/hit/poster', express.json({ limit: '4kb' }), (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!posterLimiter.check(`poster:${ip}`).allowed) {
      res.status(204).end();
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    void recordAnalytics(pool, {
      event: 'poster_print',
      a: typeof body.a === 'string' ? body.a : '',
      q: typeof body.q === 'string' ? body.q : '',
      u: typeof body.u === 'string' ? body.u : '',
      via: typeof body.via === 'string' ? body.via : '',
    });
    res.status(204).end();
  });

  // --- API мінізастосунка (ТЗ §13) ------------------------------------------
  const limiter = new RateLimiter({ limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS });

  /**
   * Auth-міделвеар: `Authorization: tma <initData>` → HMAC-перевірка
   * (secret = HMAC('WebAppData', BOT_TOKEN)), відхиляємо старші за 24 год
   * та будь-яку невалідну підпису → 401 у форматі {error:{code,message}}.
   */
  function auth(req: Request, res: Response, next: NextFunction): void {
    const header = req.header('authorization') ?? '';
    const match = /^tma\s+(.+)$/i.exec(header.trim());
    const initData = match?.[1];
    if (!initData) {
      res
        .status(401)
        .set('Cache-Control', 'no-store')
        .json({ error: { code: 'unauthorized', message: 'Потрібен заголовок Authorization: tma <initData>' } });
      return;
    }
    const result = validateInitData(initData, deps.botToken);
    if (!result.ok) {
      // Причину (без самого initData — це чутливий підпис) пишемо в лог,
      // щоб було видно різницю «не з Telegram» / «прострочено» / «поганий підпис».
      logger.warn({ reason: result.reason, path: req.path }, 'відхилено initData');
      res
        .status(401)
        .set('Cache-Control', 'no-store')
        .json({ error: { code: 'unauthorized', message: 'Невалідна сесія Telegram' } });
      return;
    }
    (req as AuthedRequest).user = {
      id: result.data.user.id,
      languageCode: result.data.user.languageCode,
    };
    // Rate limit 60 req/хв на користувача (ТЗ §13).
    const rl = limiter.check(`u:${result.data.user.id}`);
    if (!rl.allowed) {
      res
        .status(429)
        .set('Retry-After', String(Math.ceil(rl.retryAfterMs / 1000)))
        .set('Cache-Control', 'no-store')
        .json({ error: { code: 'rate_limited', message: 'Забагато запитів, зачекайте хвилину' } });
      return;
    }
    next();
  }

  // Публічні кешовані ендпоінти карти (офлайн-снімок адрес) — ДО auth,
  // щоб їх могли кешувати CDN/браузер без заголовка Authorization.
  app.use('/api', createPublicMapRouter(pool));

  app.use(
    '/api',
    auth,
    createApiRouter({
      pool,
      schedules: deps.schedules,
      botUsername: deps.botUsername,
      supportUrl: deps.supportUrl,
      mapStyleUrl: deps.mapStyleUrl,
      kyivMode: deps.kyivMode === true,
      ...(deps.kyivDirectory ? { kyivDirectory: deps.kyivDirectory } : {}),
    }),
  );

  // --- статика мінізастосунка ------------------------------------------------
  const webappDir = deps.webappDir ? path.resolve(deps.webappDir) : '';
  if (webappDir && existsSync(webappDir)) {
    // index.html — завжди свіжий (no-store): інакше Telegram WebView тримає
    // старий index зі старими хешами JS/CSS, яких уже немає → білий екран.
    // Хешовані ассети можна кешувати надовго (immutable).
    app.use(
      '/webapp',
      express.static(webappDir, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          if (path.basename(filePath) === 'index.html') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    // SPA-fallback: будь-який /webapp/… → index.html (клієнтський роутинг).
    app.get('/webapp/*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(webappDir, 'index.html'));
    });
    logger.info({ webappDir }, 'статику webapp підключено');
  } else {
    logger.info('WEBAPP_DIST не задано — /webapp вимкнено');
  }

  // 404 для всього іншого — у форматі API (ТЗ §13).
  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: { code: 'not_found', message: `Не знайдено: ${req.method} ${req.path}` } });
  });

  // Перехоплення необроблених помилок → 500 у форматі API.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err: String(err) }, 'помилка HTTP-сервера');
    if (res.headersSent) return;
    res.status(500).json({ error: { code: 'internal', message: 'Внутрішня помилка сервера' } });
  });

  return app.listen(port, () => logger.info({ port }, 'HTTP-сервер запущено'));
}
