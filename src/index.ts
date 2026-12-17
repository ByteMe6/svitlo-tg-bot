import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { createPool, migrate } from './storage/db.js';
import { startServer } from './server.js';
import { createBot } from './bot/bot.js';
import { createScheduleService } from './bot/schedule-service.js';
import { buildSources } from './sources/index.js';
import {
  createLogNotifier,
  refreshAddressIndex,
  startAddressesRefresh,
} from './scheduler/addresses-refresh.js';
import { RepairsCache } from './sources/zoe-repairs.js';
import { Watcher } from './notify/engine.js';

async function main(): Promise<void> {
  const config = loadConfig();
  process.env.TZ = config.TZ; // усереднє: Date тепер у Europe/Kyiv

  const pool = createPool(config.DATABASE_URL);
  await migrate(pool);
  logger.info('БД підключено, міграції застосовано');

  const server = startServer(config.PORT, pool);

  // Етап 3 (ТЗ §3.5): індекс адрес — одразу на старті (не блокує бота),
  // далі за cron (06:00, 18:00).
  const refreshDeps = {
    pool,
    timeoutMs: config.HTTP_TIMEOUT * 1000,
    notifier: createLogNotifier(),
  };
  refreshAddressIndex(refreshDeps)
    .then((s) =>
      logger.info(
        { indexRows: s.indexRows, inserted: s.inserted },
        'початковий індекс адрес готовий',
      ),
    )
    .catch((err) => logger.error({ err: String(err) }, 'початкове оновлення адрес не вдалося'));
  const stopRefresh = startAddressesRefresh({
    ...refreshDeps,
    tz: config.TZ,
    times: config.ADDRESS_SHEETS_TIMES,
  });

  const sources = buildSources(config.SOURCES);
  const schedules = createScheduleService({
    pool,
    sources,
    timeoutMs: config.HTTP_TIMEOUT * 1000,
  });
  const repairsCache = new RepairsCache(config.HTTP_TIMEOUT * 1000);
  const bot = createBot(config, { pool, schedules, repairs: repairsCache });
  const watcher = new Watcher({
    pool,
    bot,
    sources,
    repairs: repairsCache,
    httpTimeoutMs: config.HTTP_TIMEOUT * 1000,
    baseIntervalMs: config.POLL_SECONDS * 1000,
    hotIntervalMs: config.POLL_HOT_SECONDS * 1000,
    hotFrom: config.POLL_HOT_FROM,
    hotTo: config.POLL_HOT_TO,
  });
  await bot.init();
  // Список команд (§5) і меню-кнопка біля поля вводу. «📊 Розклад» як WebApp —
  // етап 8; поки меню-кнопка веде на /help.
  await bot.api.setMyCommands([
    { command: 'start', description: 'Почати / головне меню' },
    { command: 'help', description: 'Як користуватися ботом' },
    { command: 'lang', description: 'Мова / Язык' },
    { command: 'status', description: 'Закріплений статус' },
    { command: 'deviations', description: 'Журнал відхилень' },
    { command: 'share', description: 'Поділитися з сусідами' },
  ]);
  await bot.api
    .setChatMenuButton({ menu_button: { type: 'commands' } })
    .catch((err) => logger.warn({ err: String(err) }, 'menu button не встановлено'));
  bot.start({
    onStart: (me) => logger.info({ username: me.username }, 'бот запущено (long polling)'),
  });
  watcher.start();
  logger.info('watcher сповіщень запущено (ТЗ §10)');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'зупинка…');
    stopRefresh();
    await watcher.stop();
    await bot.stop();
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'запуск не вдався');
  process.exit(1);
});
