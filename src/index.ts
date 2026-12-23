import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { createPool, migrate } from './storage/db.js';
import { startServer } from './server.js';
import { createBot } from './bot/bot.js';
import { createScheduleService } from './bot/schedule-service.js';
import { setScheduleSources } from './storage/schedules.js';
import { SOURCE_BUILDERS, buildSources } from './sources/index.js';
import {
  createLogNotifier,
  refreshAddressIndex,
  startAddressesRefresh,
} from './scheduler/addresses-refresh.js';
import { RepairsCache } from './sources/zoe-repairs.js';
import { Watcher } from './notify/engine.js';
import { KyivChannelPublisher } from './notify/channel.js';
import { KyivDirectory } from './sources/kyiv-directory.js';

async function main(): Promise<void> {
  const config = loadConfig();
  process.env.TZ = config.TZ; // усереднє: Date тепер у Europe/Kyiv
  /** Етап 14: київський режим — лише джерело kyiv_yasno, без ЗОЕ-інфраструктури. */
  const kyivMode = config.ADDRESS_MODE === 'kyiv';

  const pool = createPool(config.DATABASE_URL);
  await migrate(pool);
  logger.info('БД підключено, міграції застосовано');

  // Етап 3 (ТЗ §3.5): індекс адрес — одразу на старті (не блокує бота),
  // далі за cron (06:00, 18:00). Етап 14 (kyiv): індекс ЗОЕ не оновлюємо.
  let stopRefresh: (() => void) | null = null;
  if (!kyivMode) {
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
    stopRefresh = startAddressesRefresh({
      ...refreshDeps,
      tz: config.TZ,
      times: config.ADDRESS_SHEETS_TIMES,
    });
  }

  // Етап 14 (kyiv): конвеєр графіків — лише Yasno/ДТЕК (ігноруємо SOURCES).
  const sources = kyivMode
    ? SOURCE_BUILDERS.filter((s) => s.name === 'kyiv_yasno' || s.name === 'kyiv_backup')
    : buildSources(config.SOURCES);
  // Київ: з БД читаємо лише записи kyiv_yasno (старі ЗОЕ-рядки тих самих
  // дат не мають потрапляти в графіки — інакше «1.2…6.2» у пості каналу).
  if (kyivMode) setScheduleSources(sources.map((s) => s.name));
  const schedules = createScheduleService({
    pool,
    sources,
    timeoutMs: config.HTTP_TIMEOUT * 1000,
  });
  const repairsCache = kyivMode ? undefined : new RepairsCache(config.HTTP_TIMEOUT * 1000);

  // Задача №3.3: один кешований довідник ДТЕК на процес — ним користуються
  // і HTTP-API (мапа/пошук адрес), і inline-режим бота.
  const kyivDirectory = kyivMode
    ? new KyivDirectory({ timeoutMs: config.HTTP_TIMEOUT * 1000 })
    : undefined;

  // HTTP: /healthz + /api/* + статика webapp (ТЗ §13, етап 8).
  const server = startServer(config.PORT, pool, {
    botToken: config.BOT_TOKEN,
    schedules,
    webappDir: config.WEBAPP_DIST,
    botUsername: config.BOT_USERNAME,
    supportUrl: config.SUPPORT_URL,
    mapStyleUrl: config.MAP_STYLE_URL,
    // Футер постера «Графік усіх черг: …» (ТЗ §11.3).
    siteUrl: config.WEBAPP_BASE_URL,
    // Етап 14: Yasno-режим — API приймає ключі груп, постер без ЗОЕ-чекбоксів.
    kyivMode,
    kyivDirectory,
  });

  const bot = createBot(config, {
    pool,
    schedules,
    repairs: repairsCache,
    kyivDirectory,
  });
  const watcher = new Watcher({
    pool,
    bot,
    sources,
    repairs: repairsCache,
    kyivMode,
    httpTimeoutMs: config.HTTP_TIMEOUT * 1000,
    baseIntervalMs: config.POLL_SECONDS * 1000,
    hotIntervalMs: config.POLL_HOT_SECONDS * 1000,
    hotFrom: config.POLL_HOT_FROM,
    hotTo: config.POLL_HOT_TO,
  });
  await bot.init();
  // Список команд (§5) і меню-кнопка біля поля вводу. Етап 8 (ТЗ §11):
  // якщо WEBAPP_BASE_URL задано — меню-кнопка «📊 Розклад» відкриває WebApp;
  // інакше лишаємо звичайне меню команд.
  await bot.api.setMyCommands([
    { command: 'start', description: 'Почати / головне меню' },
    { command: 'menu', description: 'Показати головну клавіатуру' },
    { command: 'help', description: 'Як користуватися ботом' },
    { command: 'lang', description: 'Мова / Язык' },
    { command: 'status', description: 'Закріплений статус' },
    { command: 'deviations', description: 'Журнал відхилень' },
    { command: 'share', description: 'Поділитися з сусідами' },
    { command: 'map', description: 'Відкрити карту' },
  ]);
  const menuButton = config.WEBAPP_BASE_URL
    ? {
        type: 'web_app' as const,
        text: '📊 Розклад',
        // ?v=2 — скидання кешу URL після зміни Cache-Control для index.html
        // (у Telegram/Cloudflare міг залишитись старий index зі старими хешами).
        web_app: { url: `${config.WEBAPP_BASE_URL.replace(/\/$/, '')}/webapp/?v=2` },
      }
    : { type: 'commands' as const };
  await bot.api
    .setChatMenuButton({ menu_button: menuButton })
    .catch((err) => logger.warn({ err: String(err) }, 'menu button не встановлено'));
  bot.start({
    onStart: (me) => logger.info({ username: me.username }, 'бот запущено (long polling)'),
  });
  watcher.start();
  logger.info('watcher сповіщень запущено (ТЗ §10)');

  // Задача 2: автопостинг у канал @checkEnergy_Kyiv — лише в kyiv-режимі
  // і лише якщо CHANNEL_ID задано (інакше автопостинг вимкнено).
  let channel: KyivChannelPublisher | null = null;
  if (kyivMode && config.CHANNEL_ID) {
    channel = new KyivChannelPublisher({
      pool,
      bot,
      channelId: config.CHANNEL_ID,
      botUsername: config.BOT_USERNAME,
      channelUrl: config.CHANNEL_URL,
      webappBaseUrl: config.WEBAPP_BASE_URL,
    });
    channel.start();
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'зупинка…');
    stopRefresh?.();
    channel?.stop();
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
