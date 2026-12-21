// Етап 10 (ТЗ §11.3): юніт-тести чистої логіки постера — параметри,
// QR-payload/deep-link, URL сторінки, рендер HTML, кеш SVG. Мережі/БД
// не торкаємось (інтеграція з express — у test/api.test.ts).

import { describe, expect, it } from 'vitest';
import type { QueueId } from '../src/model/types.js';
import {
  ADDRESS_MAX,
  escapeHtml,
  getQrSvg,
  normalizePosterParams,
  posterPageUrl,
  qrDeepLink,
  qrStartPayload,
  renderPosterPage,
} from '../src/poster.js';

describe('escapeHtml', () => {
  it('екранує всі пʼять небезпечних символів', () => {
    expect(escapeHtml(`<a href="x">&'y'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&#39;y&#39;&lt;/a&gt;',
    );
  });
});

describe('normalizePosterParams', () => {
  it('адреса обрізається до ADDRESS_MAX, порожня → null', () => {
    const long = 'а'.repeat(ADDRESS_MAX + 30);
    expect(normalizePosterParams(new URLSearchParams(`a=${long}`)).address).toHaveLength(ADDRESS_MAX);
    expect(normalizePosterParams(new URLSearchParams('a=   ')).address).toBeNull();
    expect(normalizePosterParams(new URLSearchParams('')).address).toBeNull();
  });

  it("q повторюваний + через кому, сміття відкидається, дублікати зливаються", () => {
    const p = normalizePosterParams(new URLSearchParams('q=5.2&q=9.9&q=5.2,6.1&q=abc'));
    expect(p.queues).toEqual(['5.2', '6.1']);
  });

  it('порядок зберігається', () => {
    const p = normalizePosterParams(new URLSearchParams('q=6.1&q=5.2'));
    expect(p.queues).toEqual(['6.1', '5.2']);
  });

  it('без q → порожній список', () => {
    expect(normalizePosterParams(new URLSearchParams('a=х')).queues).toEqual([]);
  });
});

describe('qrStartPayload / qrDeepLink', () => {
  it('черги через дефіс; без черг — poster (§5.1)', () => {
    expect(qrStartPayload([])).toBe('poster');
    expect(qrStartPayload(['5.2' as QueueId])).toBe('5.2');
    expect(qrStartPayload(['5.2' as QueueId, '6.1' as QueueId])).toBe('5.2-6.1');
  });

  it('deep-link на бота', () => {
    expect(qrDeepLink('CheckEnergyZPBot', ['5.2' as QueueId])).toBe(
      'https://t.me/CheckEnergyZPBot?start=5.2',
    );
    expect(qrDeepLink('Bot', [])).toBe('https://t.me/Bot?start=poster');
  });
});

describe('posterPageUrl', () => {
  it('base + /poster/ + параметри; слеш у кінці base прибирається', () => {
    const url = posterPageUrl('https://svitlo.samedy.xyz/', 'вул. Шевченка, 10', ['5.2' as QueueId, '6.1' as QueueId]);
    expect(url.startsWith('https://svitlo.samedy.xyz/poster/?')).toBe(true);
    const sp = new URL(url).searchParams;
    expect(sp.get('a')).toBe('вул. Шевченка, 10');
    expect(sp.getAll('q')).toEqual(['5.2', '6.1']);
  });

  it('без адреси й черг — чистий /poster/', () => {
    expect(posterPageUrl('https://x.ya', null, [])).toBe('https://x.ya/poster/');
  });
});

describe('getQrSvg', () => {
  it('повертає SVG і кешує за payload', async () => {
    const a = await getQrSvg('test-payload-1');
    const b = await getQrSvg('test-payload-1');
    expect(a.startsWith('<svg')).toBe(true);
    expect(a).toContain('</svg>');
    expect(a).toBe(b); // той самий рядок із кешу
  });
});

describe('renderPosterPage', () => {
  const baseOpts = {
    botUsername: 'TestSvitloBot',
    siteUrl: 'https://svitlo.samedy.xyz',
    address: 'вул. Шевченка, 10',
    queues: ['5.2', '6.1'] as QueueId[],
    qrSvg: '<svg data-testid="qr"></svg>',
  };

  it('містить адресу (екрановану), плашки черг, QR, noindex', () => {
    const html = renderPosterPage(baseOpts);
    expect(html).toContain('вул. Шевченка, 10');
    expect(html).toContain('<span class="plate">5.2</span>');
    expect(html).toContain('<span class="plate">6.1</span>');
    expect(html).toContain('<svg data-testid="qr"></svg>');
    expect(html).toContain('noindex, follow');
    expect(html).toContain('@TestSvitloBot');
    expect(html).toContain('https://svitlo.samedy.xyz');
  });

  it('XSS-адреса екранується', () => {
    const html = renderPosterPage({ ...baseOpts, address: '<script>alert(1)</script>' });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('48 смужок для відривання з @ботом і чергою', () => {
    const html = renderPosterPage(baseOpts);
    const strips = html.match(/class="strip"/g) ?? [];
    expect(strips).toHaveLength(48);
    expect(html).toContain('<span>черга 5.2, 6.1</span>');
  });

  it('сітка чекбоксів 1.1…6.2 з поточним вибором', () => {
    const html = renderPosterPage(baseOpts);
    for (const q of ['1.1', '1.2', '2.1', '6.2']) {
      expect(html).toContain(`value="${q}"`);
    }
    expect(html).toContain('value="5.2" checked');
    expect(html).toContain('value="6.1" checked');
    expect(html).toContain('value="1.1"');
    expect(html).not.toContain('value="1.1" checked');
  });

  it('без адреси — обіцянка бота замість плашок', () => {
    const html = renderPosterPage({ ...baseOpts, address: null, queues: [] });
    expect(html).toContain('Бот підкаже вашу чергу за адресою');
    expect(html).not.toContain('class="plate"');
  });

  it('без siteUrl — футер із заглушкою yasno.ua (рішення №2)', () => {
    const html = renderPosterPage({ ...baseOpts, siteUrl: undefined });
    expect(html).toContain('yasno.ua');
  });

  it('beacon-скрипт на /api/hit/poster', () => {
    const html = renderPosterPage(baseOpts);
    expect(html).toContain("/api/hit/poster");
    expect(html).toContain('beforeprint');
  });
});
