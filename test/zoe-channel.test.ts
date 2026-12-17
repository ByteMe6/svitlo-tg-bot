import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChannelHtml } from '../src/sources/zoe-channel.js';

const TODAY = '2026-12-14';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8');
}

describe('zoe_channel парсер', () => {
  it('формат 1 («X.Y: …»), дата 14.12.2026, старіші/ГОП-повідомлення ігноруються', () => {
    const schedules = parseChannelHtml(fixture('channel-format1.html'), TODAY);
    expect(schedules).toHaveLength(1);
    const s = schedules[0];
    expect(s?.date).toBe(TODAY);
    expect(s?.source).toBe('zoe_channel');
    expect(s?.updatedAt).toBeNull();
    expect(s?.ranges['1.1']).toEqual([
      { start: '05:30', end: '10:30' },
      { start: '14:30', end: '19:30' },
    ]);
    expect(s?.ranges['1.2']).toEqual([{ start: '00:00', end: '02:30' }]);
    expect(s?.ranges['5.2']).toEqual([{ start: '06:00', end: '11:00' }]);
    // повідомлення за 12/13 грудня — поза вікном [сьогодні, завтра]
    expect(schedules.some((x) => x.date !== TODAY)).toBe(false);
  });

  it('формат 2 («Черга X.Y» + «з … до …») + дата без року → сьогодні', () => {
    const schedules = parseChannelHtml(fixture('channel-format2.html'), TODAY);
    expect(schedules).toHaveLength(2);

    const today = schedules.find((s) => s.date === TODAY);
    const tomorrow = schedules.find((s) => s.date === '2026-12-15');

    expect(tomorrow?.ranges['1.1']).toEqual([
      { start: '04:00', end: '09:00' },
      { start: '13:00', end: '18:00' },
    ]);
    expect(tomorrow?.ranges['1.2']).toEqual([{ start: '00:00', end: '02:30' }]);

    // «ГПВ на найближчу добу» без дати → сьогодні (ТЗ §3.2)
    expect(today?.ranges['3.1']).toEqual([
      { start: '07:00', end: '12:00' },
      { start: '16:00', end: '21:00' },
    ]);
  });

  it('лише ГОП/новини → порожньо', () => {
    expect(parseChannelHtml(fixture('channel-gop-only.html'), TODAY)).toEqual([]);
  });
});
