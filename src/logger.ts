import pino from 'pino';

// JSON-логи (ТЗ §1: pino, info/warn/error). Рівень — з LOG_LEVEL.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { app: 'svitlo-zp-bot' },
});
