// Тема з Telegram themeParams (ТЗ §11.4 — КРИТИЧНО): жодного власного
// фіксованого фону; усе з теми + фіксована «жовта» палітра графіка.
// CSS-змінні оновлюються на <html> і при themeChanged — без перезавантаження.

import { webApp, isLightTheme, type ThemeParams } from './tg';

export type Theme = {
  light: boolean;
  /** Колір дуг «відключення»: #1F1F1F у темній, #FFFFFF у світлій (§11.4). */
  outageArc: string;
};

type Palette = {
  bg: string;
  bg2: string;
  text: string;
  hint: string;
  accent: string;
  danger: string;
  sep: string;
};

/** Фолбеки, якщо themeParams відсутні (звичайний браузер). */
const DARK: Palette = {
  bg: '#212121',
  bg2: '#1c1c1d',
  text: '#ffffff',
  hint: '#aaaaaa',
  accent: '#2aabee',
  danger: '#ff6b6b',
  sep: '#333335',
};
const LIGHT: Palette = {
  bg: '#ffffff',
  bg2: '#f1f2f5',
  text: '#101010',
  hint: '#707579',
  accent: '#2aabee',
  danger: '#e53935',
  sep: '#dfe1e5',
};

/** Коефіцієнт контрастності WCAG (2.1) між двома кольорами. */
function contrast(hexA: string, hexB: string): number {
  const lum = (hex: string): number => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return 0;
    const int = parseInt(m[1]!, 16);
    const chan = (v: number): number => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * chan((int >> 16) & 255) + 0.7152 * chan((int >> 8) & 255) + 0.0722 * chan(int & 255);
  };
  const a = lum(hexA);
  const b = lum(hexB);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** Застосувати тему: CSS-змінні на <html>, header/background у Telegram. */
export function applyTheme(): Theme {
  const tg = webApp();
  const tp: ThemeParams = tg?.themeParams ?? {};
  const light = isLightTheme();
  const fb = light ? LIGHT : DARK;
  const pick = (key: keyof ThemeParams, fallback: string): string => {
    const v = tp[key];
    return typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : fallback;
  };

  const bg = pick('bg_color', fb.bg);
  const bg2 = pick('secondary_bg_color', pick('section_bg_color', fb.bg2));
  const sep = pick('section_separator_color', fb.sep);
  const header = pick('header_bg_color', bg);

  // Контраст тексту до фону — WCAG AA (4.5); інакше примусово чорний/білий.
  let text = pick('text_color', fb.text);
  if (contrast(text, bg) < 4.5) text = light ? '#000000' : '#ffffff';
  let hint = pick('hint_color', fb.hint);
  if (contrast(hint, bg) < 4.5) hint = light ? '#55595e' : '#b9bdc2';

  const accent = pick('button_color', fb.accent);
  const danger = pick('destructive_text_color', fb.danger);
  const outageArc = light ? '#FFFFFF' : '#111111'; // §11.4 (еталон оригіналу — майже чорний)

  const root = document.documentElement;
  const vars: Record<string, string> = {
    '--bg': bg,
    '--bg2': bg2,
    '--text': text,
    '--hint': hint,
    '--accent': accent,
    '--danger': danger,
    '--sep': sep,
    '--header': header,
    '--outage': outageArc,
    '--light-arc': '#FFC23D', // жовта «світло» — фіксована (§11.4)
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.theme = light ? 'light' : 'dark';

  if (tg) {
    try {
      tg.setHeaderColor(header);
      tg.setBackgroundColor(bg);
    } catch {
      /* старий клієнт */
    }
  }
  return { light, outageArc };
}
