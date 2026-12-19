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

  app.use(
    '/api',
    auth,
    createApiRouter({
      pool,
      schedules: deps.schedules,
      botUsername: deps.botUsername,
      supportUrl: deps.supportUrl,
      mapStyleUrl: deps.mapStyleUrl,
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
