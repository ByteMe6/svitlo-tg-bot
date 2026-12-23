// Резервне джерело графіків Києва: публічний JSON-знімок спільноти
// uapowerguardkit/outage-data-ua (оновлюється GitHub Actions кілька разів
// на годину). Використовується, коли app.yasno.ua блокує IP сервера
// (Incapsula 403) — Yasno/ДТЕК залишаються основним джерелом.

import type { DaySchedule, TimeRange } from '../model/types.js';
import type { Source, SourceFetchOpts } from '../sources/types.js';
import { isoToKyivHhmm } from './kyiv-yasno.js';
import { addDays } from '../core/time.js';

export const KYIV_BACKUP_URL =
  'https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/kyiv.json';

type BackupJson = {
  fact?: {
    data?: Record<string, Record<string, Record<string, string>>>;
    update?: string;
  };
  preset?: {
    time_zone?: Record<string, [string, string, string]>;
    updateFact?: string;
  };
  lastUpdated?: string;
};

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 'HH:MM' + хвилини → 'HH:MM' (з зажимом у межах доби). */
function shiftHhmm(hhmm: string, addMin: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.max(0, Math.min(1440, (h ?? 0) * 60 + (m ?? 0) + addMin));
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Значення години зі знімка → інтервали відключень (лише визначені). */
function slotRanges(value: string | undefined, start: string, end: string): TimeRange[] {
  if (!value) return [];
  if (value === 'no') return [{ start, end }];
  if (value === 'first') return [{ start, end: shiftHhmm(start, 30) }];
  if (value === 'second') return [{ start: shiftHhmm(start, 30), end }];
  // yes / maybe / mfirst / msecond — світло або можливе (не планове) відключення.
  return [];
}

/** Сусідні інтервали [a,b] + [b,c] → [a,c]. */
function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
  const out: TimeRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && last.end === r.start) last.end = r.end;
    else out.push({ ...r });
  }
  return out;
}

/** Епоха (сек) → 'YYYY-MM-DD' у Europe/Kyiv. */
function epochToKyivDate(sec: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(sec * 1000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 'HH:MM' з "23.12.2026 06:46" або ISO; null якщо немає. */
function updatedLabel(text: unknown, fallbackIso: unknown): string | null {
  if (typeof text === 'string') {
    const m = /(\d{2}):(\d{2})/.exec(text);
    if (m) return `${m[1]}:${m[2]}`;
  }
  return isoToKyivHhmm(fallbackIso);
}

/**
 * Розбір знімка outage-data-ua (kyiv.json) → дні з графіками (сьогодні й
 * наступна доба, якщо опублікована). Чиста функція — тестується офлайн.
 */
export function parseKyivBackup(json: unknown, today?: string): DaySchedule[] {
  if (!isObj(json)) throw new Error('kyiv backup: unexpected payload');
  const data = json as BackupJson;
  const factData = isObj(data.fact) && isObj(data.fact.data) ? data.fact.data : null;
  const tz = isObj(data.preset) && isObj(data.preset.time_zone) ? data.preset.time_zone : null;
  if (!factData || !tz) throw new Error('kyiv backup: немає fact.data або preset.time_zone');
  const updatedAt = updatedLabel(
    data.fact?.update ?? data.preset?.updateFact,
    data.lastUpdated,
  );
  const maxDate = today ? addDays(today, 1) : null;
  const out: DaySchedule[] = [];
  for (const [epochKey, dayRaw] of Object.entries(factData)) {
    const epoch = Number(epochKey);
    if (!Number.isFinite(epoch) || !isObj(dayRaw)) continue;
    const date = epochToKyivDate(epoch);
    if (today && (date < today || (maxDate && date > maxDate))) continue;
    const ranges: Partial<Record<string, TimeRange[]>> = {};
    for (const [groupKey, hoursRaw] of Object.entries(dayRaw)) {
      const m = /^GPV(\d+)\.(\d+)$/.exec(groupKey);
      if (!m || !isObj(hoursRaw)) continue;
      const queue = `${m[1]}.${m[2]}`;
      const rangesAll: TimeRange[] = [];
      for (const [hourKey, value] of Object.entries(hoursRaw)) {
        const zone = tz[hourKey];
        if (!Array.isArray(zone)) continue;
        const start = zone[1];
        const end = zone[2];
        if (typeof start !== 'string' || typeof end !== 'string') continue;
        if (typeof value !== 'string') continue;
        rangesAll.push(...slotRanges(value, start, end));
      }
      ranges[queue] = mergeRanges(rangesAll);
    }
    if (Object.keys(ranges).length === 0) continue;
    out.push({
      date,
      updatedAt,
      ranges,
      // Пишемо під тим самим source, що й основне джерело: БД/сайт читають
      // лише записи 'kyiv_yasno' (це той самий графік Ясно, лише дзеркало).
      source: 'kyiv_yasno',
      fetchedAt: new Date(),
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

async function fetchBackupJson(timeoutMs: number): Promise<unknown> {
  const res = await fetch(KYIV_BACKUP_URL, {
    headers: {
      'User-Agent': 'svitlo-zp-bot/1.0',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} для ${KYIV_BACKUP_URL}`);
  return await res.json();
}

/** Джерело 'kyiv_backup' — резерв ланцюга після 'kyiv_yasno'. */
export const kyivBackupSource: Source = {
  name: 'kyiv_backup',
  async fetch(opts: SourceFetchOpts): Promise<DaySchedule[]> {
    const json = await fetchBackupJson(opts.timeoutMs);
    return parseKyivBackup(json, opts.today);
  },
};
