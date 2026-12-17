// Смоук парсера каналу на реальному збереженому preview-сторінці.
import { readFileSync } from 'node:fs';
import { parseChannelHtml } from '../src/sources/zoe-channel.js';

const html = readFileSync('/tmp/opencode/zoe/channel.html', 'utf-8');
const schedules = parseChannelHtml(html, '2026-12-14');
for (const s of schedules) {
  console.log(
    s.date,
    'черг=' + Object.keys(s.ranges).length,
    JSON.stringify(s.ranges).slice(0, 200),
  );
}
if (schedules.length === 0) {
  console.log('(на сторінці зараз немає ГПВ у вікні [сьогодні, завтра] — ок)');
}
