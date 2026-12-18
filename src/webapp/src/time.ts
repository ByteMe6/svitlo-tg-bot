// Час у Europe/Kyiv (як і сервер): «хвилина доби», HH:MM, тривалості, дати.

import type { Dict } from './i18n';

const KYIV = 'Europe/Kyiv';

/** Хвилина доби (0..1439) у Києві для заданого моменту. */
export function kyivMinuteOfDay(now: Date = new Date()): number {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: KYIV,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return (hh % 24) * 60 + mm;
}

/** 'YYYY-MM-DD' (Europe/Kyiv) для заданого моменту. */
export function kyivDateStr(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: KYIV,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

/** Дата завтрашнього дня 'YYYY-MM-DD' (Київ; без DST — зсув сталий). */
export function kyivTomorrowStr(now: Date = new Date()): string {
  return kyivDateStr(new Date(now.getTime() + 24 * 60 * 60 * 1000));
}

/** 'HH:MM' → хвилини доби; '24:00' → 1440 (ТЗ §2.2). */
export function hhmmToMin(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return 0;
  const h = Math.min(24, Number(m[1]));
  const mm = Math.min(59, Number(m[2]));
  return h * 60 + mm;
}

/** Хвилини → 'HH:MM' (1440 → '24:00'). */
export function minToHhmm(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Тривалість у хвилинах → «2 год 27 хв» / «5 год» / «45 хв» (ТЗ §7.2). */
export function fmtDuration(totalMin: number, d: Dict): string {
  const mins = Math.max(0, Math.round(totalMin));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return d.durHm(h, m);
  if (h > 0) return d.durH(h);
  return d.durM(m);
}

/** 'YYYY-MM-DD' → «14 грудня» / «14 декабря» (місяці — родовий у словнику). */
export function dayLabel(dateStr: string, d: Dict): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  const day = Number(m[3]);
  const month = Math.min(11, Math.max(0, Number(m[2]) - 1));
  return `${day} ${d.months[month] ?? ''}`;
}
