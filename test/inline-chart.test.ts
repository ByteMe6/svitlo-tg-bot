import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Server } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inlineChartUrl } from '../src/bot/inline-chart.js';
import { startServer } from '../src/server.js';
import type { DaySchedule } from '../src/model/types.js';

const ranges = [{ start: '05:30', end: '12:00' }, { start: '14:30', end: '21:30' }];
const day: DaySchedule = {
  date: '2026-12-26', source: 'kyiv_yasno', updatedAt: '21:57',
  fetchedAt: new Date('2026-12-26T19:57:00Z'), ranges: { '19.1': ranges },
};
let server: Server;
let base: string;

beforeAll(async () => {
  const pool = { query: async () => ({ rows: [] }) } as unknown as Pool;
  server = startServer(0, pool, {
    botToken: 'TEST:INLINE',
    schedules: { today: async () => day, tomorrow: async () => null, updatedLabel: () => '21:57' },
  });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('inline-картинка графіка', () => {
  it('змінює адресу зображення, коли інтервали змінилися без зміни часу оновлення', () => {
    const oldUrl = inlineChartUrl('https://example.org', '19.1', 'uk', day.date, '21:57', ranges);
    const newUrl = inlineChartUrl('https://example.org', '19.1', 'uk', day.date, '21:57', []);
    expect(newUrl).not.toEqual(oldUrl);
    expect(oldUrl).toContain('/api/inline-chart/19.1.jpg?lang=uk&v=');
  });

  it('віддає повний JPEG, включно з нижньою частиною', async () => {
    const response = await fetch(inlineChartUrl(base, '19.1', 'uk', day.date, '21:57', ranges));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^image\/jpeg/);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(Number(response.headers.get('content-length'))).toBe(bytes.length);
    expect(bytes.subarray(-2).toString('hex')).toBe('ffd9');
    const image = await loadImage(bytes);
    expect(image.width).toBe(1080);
    expect(image.height).toBeGreaterThan(650);
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const [r, g, b] = context.getImageData(10, image.height - 10, 1, 1).data;
    expect(r).toBeLessThan(40);
    expect(g).toBeLessThan(40);
    expect(b).toBeLessThan(40);
  });

  it('однаково віддає зображення для паралельних запитів', async () => {
    const url = inlineChartUrl(base, '19.1', 'uk', day.date, '21:57', ranges);
    const replies = await Promise.all(Array.from({ length: 10 }, () => fetch(url)));
    const bodies = await Promise.all(replies.map(async (reply) => Buffer.from(await reply.arrayBuffer())));
    for (const body of bodies) {
      expect(body.equals(bodies[0]!)).toBe(true);
      expect(body.subarray(-2).toString('hex')).toBe('ffd9');
    }
  });

  it('серверна перевірка декодує фактичну HTTP-відповідь', async () => {
    const run = promisify(execFile);
    const { stdout } = await run(process.execPath, ['scripts/check-inline-chart.mjs'], {
      env: { ...process.env, INLINE_CHART_ORIGIN: base, WEBAPP_BASE_URL: base },
    });
    expect(stdout).toContain('Inline local JPEG complete: 1080x');
    expect(stdout).toContain('Inline public JPEG complete: 1080x');
  });
});
