// Тести модуля вкладок /help (задача 5.1): розміри текстів, callback'и
// клавіатури, навігація і паритет розділів UK/RU.

import { describe, expect, it } from 'vitest';
import {
  buildHelpSections,
  helpKeyboard,
  helpScreen,
  HELP_SECTION_IDS,
  HELP_MAIN_ID,
  HELP_CB_OPEN,
  HELP_CB_MAIN,
} from '../src/bot/help-sections.js';

describe('вкладки /help (help-sections.ts)', () => {
  it('усі розділи мають текст < 900 знаків', () => {
    for (const lang of ['uk', 'ru'] as const) {
      for (const s of buildHelpSections(lang)) {
        expect(s.body.length, `${lang}/${s.id}`).toBeLessThan(900);
        expect(s.body.length, `${lang}/${s.id}`).toBeGreaterThan(0);
        expect(s.title.length, `${lang}/${s.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('id розділів uk/ru паритетні (однаковий набір)', () => {
    const ukIds = buildHelpSections('uk').map((s) => s.id).sort();
    const ruIds = buildHelpSections('ru').map((s) => s.id).sort();
    expect(ukIds).toEqual(ruIds);
    expect(ukIds).toEqual([...HELP_SECTION_IDS].sort());
  });

  it('клавіатура містить callback help:main і по кнопці на кожен розділ', () => {
    const sections = buildHelpSections('uk');
    const kb = helpKeyboard(sections, 'nonexistent');
    const callbacks = kb.inline_keyboard.flat().map((b) => b.callback_data ?? '');
    expect(callbacks).toContain(HELP_CB_MAIN);
    for (const s of sections) {
      expect(callbacks).toContain(HELP_CB_OPEN + s.id);
    }
  });

  it('активна вкладка позначена ✓ і розділи йдуть по 2 у рядку', () => {
    const sections = buildHelpSections('uk');
    const active = sections[1].id;
    const kb = helpKeyboard(sections, active);
    const flat = kb.inline_keyboard.flat();
    const activeBtn = flat.find((b) => b.callback_data === HELP_CB_OPEN + active);
    expect(activeBtn?.text.startsWith('✓ ')).toBe(true);
    // рядки розділів — по 2 кнопки (без навігаційного рядка)
    const sectionRows = kb.inline_keyboard.filter((row) =>
      row.some((b) => (b.callback_data ?? '').startsWith(HELP_CB_OPEN)),
    );
    for (const [i, row] of sectionRows.entries()) {
      // рядки розділів — по 2 кнопки; останній може бути з 1 (непарна кількість)
      expect(row.length).toBe(i === sectionRows.length - 1 && sections.length % 2 === 1 ? 1 : 2);
    }
    // навігаційний рядок — окремо, з «⬅️ Назад»
    const navRow = kb.inline_keyboard.find(
      (row) => row.some((b) => b.callback_data === HELP_CB_MAIN),
    );
    expect(navRow?.some((b) => b.text.includes('Назад'))).toBe(true);
  });

  it('головний екран: огляд без навігації назад + кнопки всіх розділів', () => {
    const sections = buildHelpSections('uk');
    const screen = helpScreen(HELP_MAIN_ID, 'uk');
    expect(screen.text).toContain('Довідка');
    const callbacks = screen.keyboard.inline_keyboard.flat().map((b) => b.callback_data ?? '');
    expect(callbacks).not.toContain(HELP_CB_MAIN);
    for (const s of sections) expect(callbacks).toContain(HELP_CB_OPEN + s.id);
  });

  it('helpScreen розділу: текст починається з назви, клавіатура з навігацією', () => {
    const screen = helpScreen('search', 'uk');
    expect(screen.text.startsWith('Пошук за адресою')).toBe(true);
    const callbacks = screen.keyboard.inline_keyboard.flat().map((b) => b.callback_data ?? '');
    expect(callbacks).toContain(HELP_CB_MAIN);
  });

  it('helpScreen з невідомим id → головний екран', () => {
    const main = helpScreen(HELP_MAIN_ID, 'uk');
    const fallback = helpScreen('no-such-id', 'uk');
    expect(fallback.text).toBe(main.text);
    expect(JSON.stringify(fallback.keyboard)).toBe(JSON.stringify(main.keyboard));
  });

  it('ru-екран розділу використовує ru-назву й ru-тіло', () => {
    const screen = helpScreen('notifications', 'ru');
    expect(screen.text.startsWith('Уведомления')).toBe(true);
  });
});
