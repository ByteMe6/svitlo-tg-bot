// Час у Europe/Kyiv (ТЗ §1: TZ=Europe/Kyiv; index.ts встановлює process.env.TZ).

/** 'YYYY-MM-DD' для заданої дати уEurope/Kyiv. */
export function dateKyiv(d: Date = new Date()): string {
  // process.env.TZ встановлено до старту, тож локальні частки = київські.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 'HH:MM' у Europe/Kyiv. */
export function hhmmKyiv(d: Date = new Date()): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/** Додати N діб до 'YYYY-MM-DD' → 'YYYY-MM-DD' (UTC-арифметика, без ДСТ). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Різниця в добах: b - a ('YYYY-MM-DD'). */
export function diffDays(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  return Math.round((tb - ta) / 86_400_000);
}

/**
 * «Гаряче вікно» 19:30–00:30 (ТЗ §10.12.1): інтервал опитування 20 с.
 * Вікно переходить через північ, тому перевіряємо обидві половини.
 */
export function isHotWindow(now: Date = new Date()): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes >= 19 * 60 + 30 || minutes <= 30; // 19:30–23:59 або 00:00–00:30
}
