// HTTP для джерел (ТЗ §3.1: браузерний User-Agent, таймаут з конфіга).
// Використовуємо вбудований fetch (Node 22 / undici).

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

export type HttpOpts = {
  timeoutMs: number;
  userAgent?: string;
};

/** GET → текст; кинe помилку на не-200 або таймауті. */
export async function fetchText(url: string, opts: HttpOpts): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': opts.userAgent ?? BROWSER_USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.5',
    },
    signal: AbortSignal.timeout(opts.timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} для ${url}`);
  }
  return await res.text();
}
