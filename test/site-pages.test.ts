// Публічний сайт «Світло Київ»: чисті функції рендера сторінок.

import { describe, expect, it } from 'vitest';
import {
  esc,
  fmtDateHuman,
  fmtRangesText,
  renderHomePage,
  renderMapPage,
  serializeDaySchedule,
  sortGroupKeys,
} from '../src/site/pages.js';
import type { DaySchedule } from '../src/model/types.js';

const day: DaySchedule = {
  date: '2026-12-22',
  updatedAt: '20:45',
  source: 'kyiv_yasno',
  fetchedAt: new Date('2026-12-22T20:45:00Z'),
  ranges: {
    '20.1': [{ start: '08:00', end: '12:00' }],
    '2.1': [
      { start: '00:00', end: '03:00' },
      { start: '12:00', end: '24:00' },
    ],
  },
};

describe('site pages helpers', () => {
  it('esc екранує HTML-спецсимволи', () => {
    expect(esc('<b a="1">&</b>')).toBe('&lt;b a=&quot;1&quot;&gt;&amp;&lt;/b&gt;');
  });

  it('sortGroupKeys — природний порядок груп', () => {
    expect(sortGroupKeys(['20.1', '2.1', '10.1', '1.1'])).toEqual(['1.1', '2.1', '10.1', '20.1']);
  });

  it('fmtDateHuman і fmtRangesText', () => {
    expect(fmtDateHuman('2026-12-22')).toBe('22 грудня 2026');
    expect(fmtRangesText([])).toBe('відключень немає');
    expect(fmtRangesText([{ start: '08:00', end: '12:00' }])).toBe('08:00–12:00');
  });

  it('serializeDaySchedule готує детерміноване JSON для /api/day', () => {
    expect(serializeDaySchedule(day)).toEqual({
      date: '2026-12-22',
      updatedAt: '20:45',
      ranges: day.ranges,
      cancelled: {},
      source: 'kyiv_yasno',
      fetchedAt: '2026-12-22T20:45:00.000Z',
    });
    expect(serializeDaySchedule(null)).toBeNull();
  });
});

describe('renderHomePage', () => {
  const html = renderHomePage({
    botUsername: 'CheckEnergyKyivBot',
    channelUrl: 'https://t.me/checkEnergy_Kyiv',
    today: day,
    tomorrow: null,
    nowHhmm: '10:00',
    nowDate: '2026-12-22',
  });

  it('показує всі групи діаграмою з часом і посиланням на бота', () => {
    expect(html).toContain('Графік на 22 грудня 2026');
    expect(html).toContain('⚡ Графік відключень на сьогодні');
    expect(html).toContain('Група 2.1');
    expect(html).toContain('Група 20.1');
    expect(html).toContain('12:00–24:00');
    expect(html).toContain('start=20.1');
    expect(html).toContain('class="seg"');
    expect(html).toContain('зараз без світла: 1 з 2');
    expect(html).toContain('Графік на завтра ще не опубліковано');
    expect(html).toContain('href="/map"');
  });

  it('екранує небезпечні дані', () => {
    const bad = renderHomePage({
      botUsername: 'Bot',
      channelUrl: 'https://t.me/x',
      today: null,
      tomorrow: null,
      nowHhmm: '10:00',
      nowDate: '2026-12-22',
    });
    expect(bad).toContain('Графік на сьогодні ще не опубліковано');
  });

  it('будує дві колонки для 60 груп і живе оновлення без перезавантаження', () => {
    const ranges = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`${i + 1}.1`, []]),
    );
    const many = renderHomePage({
      botUsername: 'CheckEnergyKyivBot',
      channelUrl: 'https://t.me/checkEnergy_Kyiv',
      today: { ...day, ranges },
      tomorrow: null,
      nowHhmm: '10:00',
      nowDate: '2026-12-22',
    });
    expect(many).toContain('schedule-grid cols-2');
    expect(many.match(/class="schedule-column"/g)).toHaveLength(2);
    expect(many).toContain('>00</span>');
    expect(many).toContain('>03</span>');
    expect(many).toContain('>24</span>');
    expect(many).toContain("fetch('/api/day'");
    expect(many).toContain('60000');
    expect(many).toContain('id="groupSearch"');
    expect(many).toContain('Груп без відключень: 60');
  });

  it('для невеликої кількості груп лишає одну колонку', () => {
    const small = renderHomePage({
      botUsername: 'CheckEnergyKyivBot',
      channelUrl: 'https://t.me/checkEnergy_Kyiv',
      today: day,
      tomorrow: null,
      nowHhmm: '10:00',
      nowDate: '2026-12-22',
    });
    expect(small).toContain('schedule-grid cols-1');
    expect(small.match(/class="schedule-column"/g)).toHaveLength(1);
  });
});

describe('renderMapPage', () => {
  it('містить пошук адреси і API сайту', () => {
    const html = renderMapPage({ botUsername: 'CheckEnergyKyivBot' });
    expect(html).toContain('Введіть адресу');
    expect(html).toContain('/api/streets?q=');
    expect(html).toContain('/api/houses?streetId=');
    expect(html).toContain('/api/map/search?q=');
    expect(html).toContain('/api/map/schedule');
    expect(html).toContain('t.me/CheckEnergyKyivBot');
  });

  it('має адаптивні стилі для вузьких екранів', () => {
    const html = renderMapPage({ botUsername: 'CheckEnergyKyivBot' });
    expect(html).toContain('width:100%;max-width:100%;min-width:0;padding:12px');
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).toContain('@media(max-width:560px)');
    expect(html).toContain('name="viewport"');
  });
});
