import { createHash } from 'node:crypto';
import type { TimeRange } from '../model/types.js';

/** URL змінюється разом із даними та версією формату зображення. */
export function inlineChartUrl(
  base: string,
  queue: string,
  lang: 'uk' | 'ru',
  date: string,
  updated: string | null,
  ranges: TimeRange[],
): string {
  const version = createHash('sha256')
    .update(JSON.stringify({ format: 2, date, updated, ranges }))
    .digest('hex')
    .slice(0, 16);
  return `${base.replace(/\/$/, '')}/api/inline-chart/${encodeURIComponent(queue)}.jpg?lang=${lang}&v=${version}`;
}
