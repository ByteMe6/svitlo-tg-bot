// Обгортка над Telegram WebApp (telegram-web-app.js у <head>, ТЗ §11.4):
// типізація, ready()/expand()/setHeaderColor, themeChanged, HapticFeedback.
// Працює і у звичайному браузері (dev) — тоді всі виклики безпечні no-op.

export type ThemeParams = {
  bg_color?: string;
  secondary_bg_color?: string;
  section_bg_color?: string;
  header_bg_color?: string;
  accent_bg_color?: string;
  text_color?: string;
  hint_color?: string;
  subtitle_text_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  accent_text_color?: string;
  section_separator_color?: string;
  destructive_text_color?: string;
  [key: string]: string | undefined;
};

export type TgUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};

export type TgWebApp = {
  initData: string;
  initDataUnsafe?: { user?: TgUser };
  themeParams: ThemeParams;
  colorScheme: 'light' | 'dark';
  isExpanded: boolean;
  version: string;
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  onEvent: (eventType: string, callback: () => void) => void;
  HapticFeedback: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
  safeAreaInset?: { top: number; bottom: number; left: number; right: number };
  contentSafeAreaInset?: { top: number; bottom: number; left: number; right: number };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

/** WebApp-обʼєкт або null (звичайний браузер). */
export function webApp(): TgWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

/** Ініціалізація: ready + expand + safe-area; викликати один раз на старті. */
export function initTelegram(): void {
  const tg = webApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.disableVerticalSwipes?.();
  } catch {
    // Старі версії клієнта можуть не мати частини методів — не критично.
  }
}

/** Мова користувача з ініда́ти (§11: uk/ru). */
export function telegramLang(): 'uk' | 'ru' | null {
  const code = webApp()?.initDataUnsafe?.user?.language_code?.toLowerCase() ?? '';
  if (code.startsWith('uk')) return 'uk';
  if (code.startsWith('ru') || code.startsWith('be')) return 'ru';
  return null;
}

/** Підписка на зміну теми (§11.4: оновлювати CSS-змінні без перезавантаження). */
export function onThemeChanged(cb: () => void): () => void {
  const tg = webApp();
  if (!tg) return () => undefined;
  const handler = () => cb();
  try {
    tg.onEvent('themeChanged', handler);
  } catch {
    // Немає onEvent — лишаємось із початковою темою.
  }
  return () => {
    /* single-page: відписка не потрібна */
  };
}

/** Тактильний відгук (§11: HapticFeedback на вибір/перемикання). */
export function hapticSelection(): void {
  try {
    webApp()?.HapticFeedback.selectionChanged();
  } catch {
    /* browser */
  }
}

export function hapticImpact(style: 'light' | 'medium' = 'light'): void {
  try {
    webApp()?.HapticFeedback.impactOccurred(style);
  } catch {
    /* browser */
  }
}

export function hapticNotify(type: 'error' | 'success' | 'warning'): void {
  try {
    webApp()?.HapticFeedback.notificationOccurred(type);
  } catch {
    /* browser */
  }
}

/** Яскравість кольору (0..1) — для вибору контрастних фолбеків (§11.4 AA). */
export function colorBrightness(hex: string | undefined): number {
  if (!hex) return 0.13; // темний фолбек #212121
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.13;
  const int = parseInt(m[1]!, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Чи світла тема (для «жовтої» теми Telegram §11.4). */
export function isLightTheme(): boolean {
  const tg = webApp();
  if (tg?.colorScheme === 'light') return true;
  return colorBrightness(tg?.themeParams.bg_color) > 0.5;
}
