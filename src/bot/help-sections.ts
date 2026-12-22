// Задача 5.1: довгий /help («стіна тексту») замінено на вкладки.
// Цей модуль — чиста структура розділів без прив'язки до handlers: тексти
// беруться з ключів HELP_TABS_* у texts.ts / texts-ru.ts (повний паритет UK/RU).
// Інтеграцію (callback `help:open:<id>` / `help:main`) виконує handlers.

import { InlineKeyboard } from 'grammy';
import { getT, type Lang } from './locale.js';

/** Один розділ довідки: стабільний id, назва вкладки і текст екрана. */
export type HelpSection = { id: string; title: string; body: string };

/** Порядок розділів у вкладках (id стабільні — callback'и та тести на них). */
export const HELP_SECTION_IDS = [
  'notifications',
  'menu',
  'search',
  'pinned',
  'deviations',
  'schedule',
  'chat',
  'share',
  'language',
] as const;

/** id головного екрана (короткий огляд + кнопки розділів). */
export const HELP_MAIN_ID = 'main';

/** Callback-префікси вкладок довідки (для handlers.ts). */
export const HELP_CB_OPEN = 'help:open:';
export const HELP_CB_MAIN = 'help:main';

/** Усі розділи для мови: назви й тіла з каталогу текстів, порядок — фіксований. */
export function buildHelpSections(lang: Lang): HelpSection[] {
  const t = getT(lang);
  const titles = t.HELP_TABS_SECTION_TITLES[lang] ?? {};
  const bodies = t.HELP_TABS_SECTION_BODIES[lang] ?? {};
  const out: HelpSection[] = [];
  for (const id of HELP_SECTION_IDS) {
    const title = titles[id];
    const body = bodies[id];
    if (title && body) out.push({ id, title, body });
  }
  return out;
}

/**
 * Клавіатура вкладок: розділи — по 2 кнопки в рядку, активна позначена ✓;
 * під ними рядок навігації «⬅️ Назад» → головний екран (help:main).
 * Для головного екрана (activeId = 'main') навігаційний рядок не додається.
 */
export function helpKeyboard(sections: HelpSection[], activeId: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (let i = 0; i < sections.length; i += 2) {
    for (const s of sections.slice(i, i + 2)) {
      kb.text(s.id === activeId ? `✓ ${s.title}` : s.title, HELP_CB_OPEN + s.id);
    }
    if (i + 2 < sections.length) kb.row();
  }
  if (activeId !== HELP_MAIN_ID) {
    kb.row().text('⬅️ Назад', HELP_CB_MAIN);
  }
  return kb;
}

/**
 * Самодостатній екран довідки: текст + клавіатура для id розділу
 * або 'main' (головний екран). Невідомий id → головний екран.
 */
export function helpScreen(id: string, lang: Lang): { text: string; keyboard: InlineKeyboard } {
  const t = getT(lang);
  const sections = buildHelpSections(lang);
  if (id === HELP_MAIN_ID || !sections.some((s) => s.id === id)) {
    return { text: t.HELP_TABS_MAIN[lang], keyboard: helpKeyboard(sections, HELP_MAIN_ID) };
  }
  const s = sections.find((x) => x.id === id) as HelpSection;
  return { text: `${s.title}\n\n${s.body}`, keyboard: helpKeyboard(sections, id) };
}
