// Перевірка підпису Telegram WebApp `initData` (ТЗ §11, §13):
// HMAC-SHA-256 за алгоритмом Telegram — secret = HMAC('WebAppData', botToken),
// подальший підпис — по data-check-string. Чиста функція без IO, щоб
// тестувати офлайн (валідні/прострочені/сфальсифіковані дані).

import { createHmac, timingSafeEqual } from 'node:crypto';

/** Максимальний вік ініда́ти: 24 години (ТЗ §11: «відхиляти старші 24 год»). */
export const INIT_DATA_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type InitDataUser = {
  id: number;
  firstName?: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
};

export type InitData = {
  user: InitDataUser;
  /** unix-час `auth_date` (секунди). */
  authDate: number;
};

export type ValidateResult =
  | { ok: true; data: InitData }
  | { ok: false; reason: 'empty' | 'bad_format' | 'bad_signature' | 'expired' };

/**
 * data-check-string: пари key=value (крім `hash`), відсортовані за ключем,
 * з'єднані '\n'; значення — URL-декодовані (офіційний алгоритм Telegram).
 */
export function dataCheckString(initData: string): string {
  const params = new URLSearchParams(initData);
  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  return pairs.sort().join('\n');
}

/**
 * secret_key за офіційним алгоритмом Telegram: HMAC-SHA-256(key='WebAppData',
 * msg=botToken) → СИРІ байти (не hex-рядок!); далі ними підписується
 * data-check-string. Помилка «hex-рядок як ключ» ламала перевірку справжніх
 * initData (завжди 401), тому секрет рахуємо саме як Buffer.
 */
function webAppSecret(botToken: string): Buffer {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

/**_hex-HMAC-SHA-256(secret, message)_. */
function hmacHex(secret: Buffer | string, message: string): string {
  return createHmac('sha256', secret).update(message).digest('hex');
}

/** Порівняння рядків сталим часом (захист від timing-атак). */
function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Валідувати `initData` (рядок з `Telegram.WebApp.initData` або заголовка
 * `Authorization: tma <initData>`). Повертає user/authDate або причину відмови.
 *
 * `nowMs` — поточний час для перевірки строку (тести передають фіктивний).
 */
export function validateInitData(
  initData: string,
  botToken: string,
  nowMs: number = Date.now(),
): ValidateResult {
  if (!initData || !initData.trim()) return { ok: false, reason: 'empty' };

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, reason: 'bad_format' };

  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number(authDateRaw) : NaN;
  if (!Number.isFinite(authDate) || authDate <= 0) return { ok: false, reason: 'bad_format' };

  // Строк: відхиляємо старші за 24 год (ТЗ §11) і занадто «з майбутнього»
  // (годинний запас на розсинхронізацію годинника).
  const ageMs = nowMs - authDate * 1000;
  if (ageMs > INIT_DATA_MAX_AGE_MS || ageMs < -60 * 60 * 1000) {
    return { ok: false, reason: 'expired' };
  }

  const secret = webAppSecret(botToken);
  const expected = hmacHex(secret, dataCheckString(initData));
  if (!safeEqualHex(expected, hash)) return { ok: false, reason: 'bad_signature' };

  const idRaw = params.get('user');
  let user: InitDataUser | null = null;
  if (idRaw) {
    try {
      const u = JSON.parse(idRaw) as Record<string, unknown>;
      const id = Number(u['id']);
      if (Number.isFinite(id) && id > 0) {
        user = {
          id,
          firstName: typeof u['first_name'] === 'string' ? u['first_name'] : undefined,
          lastName: typeof u['last_name'] === 'string' ? u['last_name'] : undefined,
          username: typeof u['username'] === 'string' ? u['username'] : undefined,
          languageCode:
            typeof u['language_code'] === 'string' ? u['language_code'] : undefined,
        };
      }
    } catch {
      user = null;
    }
  }
  if (!user) return { ok: false, reason: 'bad_format' };

  return { ok: true, data: { user, authDate } };
}

/**
 * Зібрати валідний `initData` для тестів/смоуків (тот сам алгоритм).
 * `overrides` — додаткові/замінені поля query-string.
 */
export function buildInitData(
  botToken: string,
  user: { id: number; language_code?: string; first_name?: string },
  authDateSec: number,
  overrides: Record<string, string> = {},
): string {
  const pairs: Record<string, string> = {
    auth_date: String(authDateSec),
    query_id: '',
    user: JSON.stringify({
      id: user.id,
      first_name: user.first_name ?? 'Test',
      language_code: user.language_code ?? 'uk',
      allows_write_to_pm: true,
    }),
    ...overrides,
  };
  const body = Object.entries(pairs)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  // data-check-string будується з декодованих значень, відсортованих за ключем.
  const check = Object.entries(pairs)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  const secret = webAppSecret(botToken);
  const hash = hmacHex(secret, check);
  return `${body}&hash=${hash}`;
}
