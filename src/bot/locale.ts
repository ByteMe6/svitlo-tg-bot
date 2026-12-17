// Вибір каталогу текстів за мовою користувача (етап 7, крок 4).
// texts.ts — повний UA-каталог, texts-ru.ts — дзеркало RU; обидва модулі
// мають однаковий набір експортів, тому ru-простір імен приводиться до
// typeof uk і викликачі код (handlers/engine) не знає про мову каталогу.

import * as uk from './texts.js';
import * as ruNs from './texts-ru.js';

export type Lang = 'uk' | 'ru';

const ru = ruNs as unknown as typeof uk;

/** Каталог текстів для мови; null/undefined → український (за замовчуванням). */
export function getT(lang: Lang | null | undefined): typeof uk {
  return lang === 'ru' ? ru : uk;
}
