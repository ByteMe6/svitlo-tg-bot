// Реєстр джерел (ТЗ §3.3): порядок беремо з env SOURCES (напр. "zoe_site,zoe_channel").
// Невідомі імена ігноруємо; якщо список порожній — обидва за замовчуванням.

import type { Source } from './types.js';
import { zoeSiteSource } from './zoe-site.js';
import { zoeChannelSource } from './zoe-channel.js';

export const SOURCE_BUILDERS: Source[] = [zoeSiteSource, zoeChannelSource];

export function buildSources(sourcesEnv: string): Source[] {
  const wanted = sourcesEnv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (wanted.length === 0) return SOURCE_BUILDERS;
  const picked = SOURCE_BUILDERS.filter((s) => wanted.includes(s.name));
  return picked.length > 0 ? picked : SOURCE_BUILDERS;
}

export type { Source, SourceFetchOpts } from './types.js';
