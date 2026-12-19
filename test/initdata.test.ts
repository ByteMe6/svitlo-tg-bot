// Етап 8 (ТЗ §11, §13): перевірка HMAC-підпису initData — валідна,
// прострочена, сфальсифікована, без підпису. Усі дані фейкові, без мережі.
import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  validateInitData,
  buildInitData,
  dataCheckString,
  INIT_DATA_MAX_AGE_MS,
} from '../src/api/initdata.js';

const TOKEN = 'TEST:BOTTOKEN';
const NOW = Date.UTC(2026, 11, 14, 12, 0, 0); // фіксований «зараз»
const AUTH = Math.floor(NOW / 1000);

function validInitData(): string {
  return buildInitData(TOKEN, { id: 42, language_code: 'uk' }, AUTH);
}

describe('validateInitData — валідний підпис', () => {
  it('приймає справжні дані й повертає user/authDate', () => {
    const res = validateInitData(validInitData(), TOKEN, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.user.id).toBe(42);
    expect(res.data.user.languageCode).toBe('uk');
    expect(res.data.authDate).toBe(AUTH);
  });

  it('рядок у форматі Telegram: query-string із hash', () => {
    const raw = validInitData();
    expect(raw).toContain('hash=');
    expect(raw).toContain('user=%7B'); // user — URL-кодований JSON
    const res = validateInitData(raw, TOKEN, NOW);
    expect(res.ok).toBe(true);
  });

  it('приймає підпис за офіційним алгоритмом Telegram (сирий секрет)', () => {
    // Регресія: раніше секрет HMAC передавався hex-рядком замість сирих байт,
    // через що справжні initData з Telegram завжди відхилялися (401).
    const pairs: Record<string, string> = {
      auth_date: String(AUTH),
      query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
      user: JSON.stringify({ id: 279058397, first_name: 'Vladislav', language_code: 'uk' }),
    };
    const body = Object.entries(pairs)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    const check = Object.entries(pairs)
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
    const hash = createHmac('sha256', secret).update(check).digest('hex');
    const res = validateInitData(`${body}&hash=${hash}`, TOKEN, NOW);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.user.id).toBe(279058397);
  });

  it('приймає ініда́ту на межі 24 год', () => {
    const edge = Math.floor((NOW - INIT_DATA_MAX_AGE_MS) / 1000);
    const data = buildInitData(TOKEN, { id: 7 }, edge);
    expect(validateInitData(data, TOKEN, NOW).ok).toBe(true);
  });
});

describe('validateInitData — прострочені дані', () => {
  it('відхиляє ініда́ту старшу за 24 год', () => {
    const old = Math.floor((NOW - INIT_DATA_MAX_AGE_MS - 60_000) / 1000);
    const data = buildInitData(TOKEN, { id: 42 }, old);
    expect(validateInitData(data, TOKEN, NOW)).toEqual({ ok: false, reason: 'expired' });
  });

  it('відхиляє «з майбутнього» більше за годину', () => {
    const future = Math.floor((NOW + 2 * 60 * 60 * 1000) / 1000);
    const data = buildInitData(TOKEN, { id: 42 }, future);
    expect(validateInitData(data, TOKEN, NOW)).toEqual({ ok: false, reason: 'expired' });
  });
});

describe('validateInitData — сфальсифікований підпис', () => {
  it('відхиляє підпис, зроблений чужим токеном', () => {
    const data = buildInitData('OTHER:TOKEN', { id: 42 }, AUTH);
    expect(validateInitData(data, TOKEN, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('відхиляє зміну поля user після підпису', () => {
    // user кодується: %22id%22%3A42 → підмінюємо на 43.
    const tampered = validInitData().replace('%22id%22%3A42', '%22id%22%3A43');
    expect(tampered).not.toBe(validInitData());
    expect(validateInitData(tampered, TOKEN, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('відхиляє підроблений hash', () => {
    const bad = validInitData().replace(/hash=[0-9a-f]+/, `hash=${'f'.repeat(64)}`);
    expect(validateInitData(bad, TOKEN, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('відхиляє відсутність hash', () => {
    const noHash = validInitData().replace(/&hash=[0-9a-f]+/, '');
    const res = validateInitData(noHash, TOKEN, NOW);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(['bad_format', 'bad_signature']).toContain(res.reason);
  });
});

describe('validateInitData — погані дані', () => {
  it('порожній рядок', () => {
    expect(validateInitData('', TOKEN, NOW)).toEqual({ ok: false, reason: 'empty' });
  });

  it('валідний підпис, але без поля user', () => {
    const pairs: Record<string, string> = {
      auth_date: String(AUTH),
      query_id: '',
    };
    const body = Object.entries(pairs)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    const check = Object.entries(pairs)
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join('\n');
    // Секрет — сирі байти (як у Telegram), не hex-рядок.
    const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
    const hash = createHmac('sha256', secret).update(check).digest('hex');
    expect(validateInitData(`${body}&hash=${hash}`, TOKEN, NOW)).toEqual({
      ok: false,
      reason: 'bad_format',
    });
  });

  it('невалідний auth_date', () => {
    const data = buildInitData(TOKEN, { id: 42 }, AUTH, { auth_date: 'not-a-number' });
    const res = validateInitData(data, TOKEN, NOW);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('bad_format');
  });
});

describe('dataCheckString', () => {
  it('сортує ключі, декодує значення, прибирає hash', () => {
    const s = dataCheckString('b=2&a=1&user=%7B%22id%22%3A42%7D&hash=deadbeef');
    expect(s).toBe('a=1\nb=2\nuser={"id":42}');
  });
});
