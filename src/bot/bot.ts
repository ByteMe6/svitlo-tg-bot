import { Bot } from 'grammy';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import { registerHandlers } from './handlers.js';
import type { BotDeps } from './handlers.js';
import type { ScheduleService } from './schedule-service.js';
import type { RepairsCache } from '../sources/zoe-repairs.js';
import type { KyivDirectory } from '../sources/kyiv-directory.js';

// Бот (етап 4): реєстрація всех екранів/команд із ТЗ §4–§9.
export function createBot(
  config: Config,
  deps: {
    pool: Pool;
    schedules: ScheduleService;
    repairs?: RepairsCache;
    kyivDirectory?: KyivDirectory;
  },
): Bot {
  const bot = new Bot(config.BOT_TOKEN);

  const botDeps: BotDeps = {
    pool: deps.pool,
    config,
    schedules: deps.schedules,
    ...(deps.repairs ? { repairs: deps.repairs } : {}),
    ...(deps.kyivDirectory ? { kyivDirectory: deps.kyivDirectory } : {}),
  };
  registerHandlers(bot, botDeps);

  bot.catch((err) => logger.error({ err: err.error }, 'помилка бота'));

  return bot;
}
