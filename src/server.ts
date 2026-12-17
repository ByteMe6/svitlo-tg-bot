import express, { type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { Pool } from 'pg';
import { logger } from './logger.js';

// HTTP-сервіс: /healthz (ТЗ §1.3, Docker healthcheck). Тут же згодом
// /api/* для мінізастосунків (ТЗ §13) і статика webapp.
export function startServer(port: number, pool: Pool): Server {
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

  return app.listen(port, () => logger.info({ port }, 'HTTP-сервер запущено'));
}
