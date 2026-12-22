import { existsSync } from 'node:fs';
import { z } from 'zod';

// Локальна розробка: підвантажуємо .env, якщо він є (у Docker приходить
// через env_file compose, тож файл туди не потрапляє — див. .dockerignore).
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const boolFromString = z.preprocess(
  (v) => (typeof v === 'string' ? ['true', '1', 'yes'].includes(v.toLowerCase()) : v),
  z.boolean(),
);

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/**
 * Фолбек імені бота. З 22.12.2026 (рішення замовника №3) продукт працює
 * під новим ботом @CheckEnergyKyivBot; фактичне ім'я береться з
 * BOT_USERNAME у .env. Єдине джерело для серверних fallback'ів; у webapp —
 * свій константа (окремий бандл).
 */
export const BOT_USERNAME_DEFAULT = 'CheckEnergyKyivBot';

const schema = z.object({
  BOT_TOKEN: z.string().min(10, 'BOT_TOKEN обовʼязковий (ТЗ §1.2)'),
  BOT_USERNAME: z.string().default(BOT_USERNAME_DEFAULT),
  DATABASE_URL: z.string().default('postgres://svitlo:svitlo@db:5432/svitlo'),
  TZ: z.string().default('Europe/Kyiv'),
  POLL_SECONDS: z.coerce.number().int().min(5).default(60),
  POLL_HOT_SECONDS: z.coerce.number().int().min(5).default(20),
  POLL_HOT_FROM: hhmm.default('19:30'),
  POLL_HOT_TO: hhmm.default('00:30'),
  REFRESH_BEFORE_NOTIFY: boolFromString.default(true),
  HTTP_TIMEOUT: z.coerce.number().int().min(1).default(30),
  SOURCES: z.string().default('zoe_site,zoe_channel'),
  // Етап 14 (PLAN.md): режим адреси/черги. 'kyiv' — адреса за довідником
  // Yasno/ДТЕК, 60 груп визначаються автоматично (вибору черг немає);
  // 'zoe' — контур ЗОЕ (12 черг ГПВ, пікер черг, мапа). У київському
  // режимі джерело примусово 'kyiv_yasno', а SOURCES ігнорується.
  ADDRESS_MODE: z.enum(['kyiv', 'zoe']).default('kyiv'),
  // Етап 3 (ТЗ §3.5): оновлення індексу адрес — 2 рази на добу.
  ADDRESS_SHEETS_TIMES: z.string().default('06:00,18:00'),
  WEBAPP_BASE_URL: z.string().default(''),
  WEBAPP_SECRET: z.string().default(''),
  // Каталог зі зібраним фронтендом мінізастосунка (етап 8); порожньо — /webapp вимкнено.
  WEBAPP_DIST: z.string().default('webapp-dist'),
  CHANNEL_URL: z.string().default('https://t.me/checkEnergy_Kyiv'),
  // id каналу автопостингу (@checkEnergy_Kyiv); порожньо — автопостинг вимкнено.
  CHANNEL_ID: z.string().default(''),
  SUPPORT_URL: z.string().default(''),
  // Куди слати копії зворотного звʼязку (id чату розробника); порожньо — лише лог.
  FEEDBACK_CHAT_ID: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.number().int().positive().optional(),
  ),
  MAP_STYLE_URL: z.string().default('https://tiles.openfreemap.org/styles/dark'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

export type Config = z.infer<typeof schema>;

let cached: Config | null = null;

export function loadConfig(): Config {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Логер ще не ініціалізований — пишемо у stderr і падаємо (ТЗ §1:
    // падіння при відсутності BOT_TOKEN).
    for (const issue of parsed.error.issues) {
      console.error(`config: ${issue.path.join('.') || '(root)'} — ${issue.message}`);
    }
    process.exit(1);
  }
  cached = parsed.data;
  return cached;
}
