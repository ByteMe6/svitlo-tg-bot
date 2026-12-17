// Нормалізація вулиць/будинків, парсинг запиту та пошук за індексом
// (ТЗ §3.5, §8.1–8.2). Уся логіка — чисті функції, без IO, щоб тестувати
// офлайн на фікстурах.
//
// Модель індексу (ТЗ §3.5): (нормалізована вулиця, нормалізований будинок)
// → черга. street_norm у БД зберігається з типовим префіксом («вул шевченка»),
// щоб «бул. Шевченка 1» і «вул. Шевченка 1» не конфліктували за PK;
// пошук групує вулиці за суфіксом без префікса.

import type { QueueId } from '../model/types.js';
import type {
  AddressIndex,
  AddressMatch,
  ParsedAddressQuery,
} from '../protocol/index.js';
import type { SheetAddressRow } from '../sources/addresses-sheets.js';

// ---------- текст ----------

/** Нижній регістр, ї→і, ё→е, апострофи (включно зі зворотно́ю тиквою) → ', пробіли. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/ї/g, 'і')
    .replace(/[`’‘ʻʼ´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- вулиці ----------

/** Канонічні префікси (ТЗ §3.5: вул./ул./бул./просп./пров. → єдина форма). */
const PREFIX_CANONICAL: Record<string, string> = {
  вулиця: 'вул', вул: 'вул', ул: 'вул',
  бульвар: 'бул', бул: 'бул', 'б-р': 'бул', бр: 'бул',
  проспект: 'просп', просп: 'просп', 'пр-т': 'просп',
  провулок: 'пров', провул: 'пров', пров: 'пров', 'пр-л': 'пров',
  шосе: 'шосе',
  узвіз: 'узвіз', узв: 'узвіз',
  проїзд: 'проїзд', 'пр-зд': 'проїзд',
  тупик: 'туп', туп: 'туп',
};

const PREFIX_RE = new RegExp(
  `^(${Object.keys(PREFIX_CANONICAL).join('|')})\\.?\\s+`,
  'i',
);

/**
 * Старі назви → нові (ТЗ §3.5, приклад «Фрунзе» → «Гагаріна»).
 * Основне джерело аліасів — дужки в самих таблицях ЗОЕ («вул. Х (Стара)»);
 * тут лише то, чого в дужках немає. Ключі й значення — нормалізовані суфікси.
 */
export const STREET_ALIASES: Record<string, string> = {
  фрунзе: 'гагаріна',
};

/** Двонапрямлений покажчик: стару назву знаходимо і за новою, і навпаки. */
const ALIAS_INDEX = new Map<string, string[]>();
for (const [oldName, newName] of Object.entries(STREET_ALIASES)) {
  if (!ALIAS_INDEX.has(oldName)) ALIAS_INDEX.set(oldName, []);
  ALIAS_INDEX.get(oldName)!.push(newName);
  if (!ALIAS_INDEX.has(newName)) ALIAS_INDEX.set(newName, []);
  ALIAS_INDEX.get(newName)!.push(oldName);
}

export type NormalizedStreet = {
  /** 'вул'|'бул'|…|null */
  prefix: string | null;
  /** Назва без префікса та розділової пунктуації. */
  suffix: string;
  /** Старі назви з дужок (нормалізовані), без дубля основної. */
  aliases: string[];
};

export function normalizeStreetName(raw: string): NormalizedStreet {
  let s = normalizeText(raw);

  // Аліаси в дужках: «вул. Автоklubна (Виборзька)» → аліас «виборзька».
  const aliases: string[] = [];
  s = s.replace(/\(([^)]*)\)/g, (_m: string, inner: string) => {
    const a = inner.trim();
    if (a) aliases.push(a);
    return ' ';
  });

  let prefix: string | null = null;
  const pm = PREFIX_RE.exec(s);
  if (pm) {
    prefix = PREFIX_CANONICAL[pm[1]!.toLowerCase()] ?? null;
    s = s.slice(pm[0].length);
  }

  // Прибираємо пунктуацію; лишаємо букви/цифри/пробіли/апостроф/дефіс/коску.
  s = s.replace(/[.,;:()"«»!?.]/g, ' ').replace(/\s+/g, ' ').trim();

  const suffix = s;
  const aliasNorm = new Set<string>();
  for (const a of aliases) {
    // Рекурсія знімає можливий власний префікс/пунктуацію в аліасі.
    const n = normalizeStreetName(a);
    if (n.suffix && n.suffix !== suffix) aliasNorm.add(n.suffix);
  }
  return { prefix, suffix, aliases: [...aliasNorm] };
}

/** Суфікс із street_norm БД («вул шевченка» → «шевченка»). */
export function streetSuffixOf(streetNorm: string): string {
  const parts = streetNorm.split(' ');
  const first = parts[0];
  if (first && first in PREFIX_CANONICAL && parts.length > 1) {
    return parts.slice(1).join(' ');
  }
  return streetNorm;
}

/** Префікс із street_norm ('вул шевченка' → 'вул'), інакше null. */
export function streetPrefixOf(streetNorm: string): string | null {
  const first = streetNorm.split(' ')[0]!;
  return first in PREFIX_CANONICAL ? first : null;
}

const PREFIX_DISPLAY: Record<string, string> = {
  вул: 'вул.', бул: 'бул.', просп: 'просп.', пров: 'пров.',
  шосе: 'шосе', узвіз: 'узвіз', проїзд: 'проїзд', туп: 'туп',
};

/** «вул шевченка» → «Вул. Шевченка» (для карток, коли немає raw-назви). */
export function formatStreet(streetNorm: string): string {
  const cap = (w: string) =>
    w ? (w[0]!.toUpperCase() + w.slice(1).toLowerCase()) : w;
  const capWords = (s: string) => s.split(' ').map(cap).join(' ');
  const parts = streetNorm.split(' ');
  const first = parts[0];
  if (first && first in PREFIX_DISPLAY && parts.length > 1) {
    return `${PREFIX_DISPLAY[first]} ${capWords(parts.slice(1).join(' '))}`;
  }
  return capWords(streetNorm);
}

// ---------- будинки ----------

/** Букви, що бувають у будинках/літерах/дросах (ї/і нормалізуються до і). */
const HOUSE_LETTERS = 'абвгґдежзйклмнопрстуфхцчшщъьюя';

/** Latin-схожі літери → кирилиця (для запитів «10A», «106/B»). */
const LATIN_LETTER_MAP: Record<string, string> = {
  a: 'а', b: 'б', c: 'с', e: 'е', g: 'г', k: 'к', m: 'м', o: 'о',
  p: 'р', t: 'т', h: 'н', x: 'х', y: 'у', v: 'в',
};

export type HouseToken = {
  /** '40а', '15/2', '106/в', '3к2', '12'. */
  norm: string;
  /** Ціла частина — для «найближчий будинок» (ТЗ §3.5). */
  num: number;
};

/**
 * Нормалізація одного запису будинку зі списку ЗОЕ або з запиту:
 * '40А п.3-4' → '40а'; '12 п. 1–4' → '12'; '5/16 п. 1–3' → '5/16';
 * '106/В' → '106/в'; '13(1–5)' → '13'; '3 корпус 2' → '3к2'.
 * null — якщо це не будиночний токен.
 */
export function normalizeHouseToken(raw: string): HouseToken | null {
  const s = normalizeText(raw);
  const m = new RegExp(
    `^(\\d{1,4})(?:\\s*/\\s*(\\d{1,4}|[${HOUSE_LETTERS}]))?`,
  ).exec(s);
  if (!m) return null;

  const num = parseInt(m[1]!, 10);
  let norm = m[1]!;
  if (m[2]) {
    // Дріб: '15/2', '106/в'; латинську літеру в дробі → кирилиця.
    let frac = m[2]!;
    if (!/^\d/.test(frac)) frac = LATIN_LETTER_MAP[frac] ?? frac;
    norm += `/${frac}`;
  }
  const rest = s.slice(m[0].length);

  // Корпус: 'к2', 'корпус 2', 'корп. 2'.
  const km = /^\s*(?:к|корп|корпус)\.?\s*(\d{1,4})\b/i.exec(rest);
  if (km) return { norm: `${norm}к${km[1]}`, num };

  // Літера: один символ, не частина слова. «п.» — це під'їзд, не літера.
  const lm = new RegExp(
    `^\\s*([${HOUSE_LETTERS}])(?![${HOUSE_LETTERS}\\d])`,
  ).exec(rest);
  if (lm && !/^п\./.test(rest.trim())) {
    return { norm: norm + lm[1], num };
  }
  if (lm) return { norm, num };

  // Літера латинкою: '10A' → '10а'.
  const am = /^\s*([a-z])(?![a-z\d])/i.exec(rest);
  if (am) {
    const mapped = LATIN_LETTER_MAP[am[1]!.toLowerCase()];
    if (mapped) return { norm: norm + mapped, num };
  }
  return { norm, num };
}

/** '1–39|12–18' → ['1–39', '12–18']. */
export function splitHouseEntries(cell: string): string[] {
  return cell
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

const RANGE_RE = new RegExp(
  `^(\\d{1,4})([${HOUSE_LETTERS}]?)\\s*[–—-]\\s*(\\d{1,4})([${HOUSE_LETTERS}]?)$`,
);

/**
 * Розкриває діапазон у список будинків: '1–39' → 1..39;
 * '167а–177' → 167..177 + '167а'; '103–117б' → 103..117 + '117б'.
 * Не-діапазон → [entry]. Діапазони > 300 не розкриваємо (захист від сміття).
 */
export function expandHouseEntry(entry: string): string[] {
  const m = RANGE_RE.exec(entry.trim());
  if (!m) return [entry];
  const a = parseInt(m[1]!, 10);
  const b = parseInt(m[3]!, 10);
  if (a > b || b - a > 300) return [entry];
  const out: string[] = [];
  for (let n = a; n <= b; n++) out.push(String(n));
  if (m[2]) out.push(`${a}${m[2]}`);
  if (m[4]) out.push(`${b}${m[4]}`);
  return out;
}

// ---------- латиниця → кирилиця (ТЗ §8.1) ----------

/**
 * Англомовні позначення типів вулиць — відкидаємо в запитах
 * («Porohy St» → «Porohy», «Shevchenka Street» → «Shevchenka»).
 */
const EN_TYPE_TOKEN_RE =
  /^(st|street|str|ave|avenue|av|blvd|boulevard|rd|road|ln|lane|dr|drive|way|ct|court)$/i;

/** Диграфи — перевіряємо до одиночних літер (shch→щ раніше за sh→ш). */
const TRANSLIT_DIGRAPHS: ReadonlyArray<readonly [string, string]> = [
  ['shch', 'щ'],
  ['zh', 'ж'],
  ['kh', 'х'],
  ['ts', 'ц'],
  ['ch', 'ч'],
  ['sh', 'ш'],
];

/** Одиночні літери (спрощена транслітерація: h→г, kh→х, i→і, y→и…). */
const TRANSLIT: Record<string, string> = {
  a: 'а', b: 'б', v: 'в', h: 'г', d: 'д', e: 'е', f: 'ф', g: 'г',
  i: 'і', j: 'дж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п',
  r: 'р', s: 'с', t: 'т', u: 'у', w: 'в', y: 'и', z: 'з',
};

const TRANSLIT_CONSONANTS = 'бвгґдджжзйклмнпрстфхцчшщ';
const APOSTROPHES = "[`'’‘ʻʼ´]";

/**
 * Транслітерація латинки: «Dniprovs'ki Porohy» → «дніпровські пороги».
 * Апостроф між приголосними читаємо як м'який знак («s'k» → «ськ»);
 * нерозпізнані літери лишаємо як є — далі спрацює нечіткий пошук.
 */
function transliterateLatin(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; ) {
    const pair = s.slice(i, i + 2).toLowerCase();
    const dg = TRANSLIT_DIGRAPHS.find(([d]) => d === pair);
    if (dg) {
      out += dg[1];
      i += 2;
      continue;
    }
    const mapped = TRANSLIT[s[i]!.toLowerCase()];
    out += mapped ?? s[i];
    i += 1;
  }
  return out.replace(
    new RegExp(
      `([${TRANSLIT_CONSONANTS}])${APOSTROPHES}([${TRANSLIT_CONSONANTS}])`,
      'g',
    ),
    '$1ь$2',
  );
}

// ---------- запит користувача (ТЗ §8.1) ----------

const CITY_MARKER_RE = /^(?:м\.|місто|с\.|село|смт|селище)\.?\s+/i;
// Маркер «буд.» — опційний: «Шевченка 49» теж адреса (ТЗ §8.1).
const HOUSE_TAIL_RE =
  /(?:^|\s)(?:(?:буд|будинок|б)\.?)?\s*(\d{1,4}(?:\s*\/\s*\d{1,4})?(?:\s*[абвгґдежзйклмнопрстуфхцчшщъьюя])?(?:\s*(?:к|корп|корпус)\.?\s*\d+)?)\s*$/i;
const SUB_ENTRANCE_RE = /\s+п\.\s*[\d–—-]+\s*$/i;
const LITERA_TAIL_RE =
  /\s+(?:літера|л)\.?\s*([абвгґдежзйклмнопрстуфхцчшщъьюя]|[a-z])\s*$/i;

/**
 * «бул. Шевченка 10А» → { street:'шевченка', house:'10а', houseNum:10, … };
 * «Вільнянськ, 12 Квітня 5» → { village:'Вільнянськ', street:'12 квітня', house:'5' }.
 * null — якщо це не адреса (немає номера будинку).
 */
export function parseAddressQuery(text: string): ParsedAddressQuery | null {
  let s = text.replace(/\s+/g, ' ').trim();
  if (!s) return null;

  // «Село, вулиця N» / «м. Місто, вулиця N» — розділяємо префікс.
  let village: string | null = null;
  const comma = s.indexOf(',');
  if (comma !== -1) {
    const head = s.slice(0, comma).trim();
    const tail = s.slice(comma + 1).trim();
    if (tail && CITY_MARKER_RE.test(head)) {
      s = tail; // «м. Запоріжжя, Мрії 3» — уточнення, не село
    } else if (
      tail &&
      !/[A-Za-z]/.test(head) && // латинка в head — це вулиця, не село
      !PREFIX_RE.test(head) &&
      !/\d/.test(head)
    ) {
      village = head; // «Вільнянськ, 12 Квітня 5»
      s = tail;
    }
    // head — вулиця («просп. Гагаріна, буд. 15/2») → лишаємо весь рядок.
  }

  // Запити латинкою (ТЗ §8.1): «Dniprovs'ki Porohy St, 15».
  // 1) відкидаємо англомовні тип-токени (st/street/ave/rd/…);
  // 2) латинку біля цифр читаємо голмографіями («10H»→«10н», «15V»→«15в»);
  // 3) решту латини — транслітерацією («Porohy»→«пороги»).
  s = s
    .split(' ')
    .filter((w) => !EN_TYPE_TOKEN_RE.test(w.replace(/[.,;:!?]+$/, '')))
    .join(' ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/(\d)\s*([a-z])/gi, (m, d: string, l: string) => {
    const mapped = LATIN_LETTER_MAP[l.toLowerCase()];
    return mapped ? d + mapped : m;
  });
  s = transliterateLatin(s);

  s = s.replace(CITY_MARKER_RE, '').trim();

  // «Мрії 3 п. 1–3» — відкидаємо під'їзд (частина будинку).
  s = s.replace(SUB_ENTRANCE_RE, '').trim();
  // «10 літера А» → «10 А» (далі літера приліпиться до числа).
  s = s.replace(LITERA_TAIL_RE, (_m: string, l: string) => {
    const mapped = LATIN_LETTER_MAP[l.toLowerCase()] ?? l.toLowerCase();
    return ` ${mapped}`;
  });

  const hm = HOUSE_TAIL_RE.exec(s);
  if (!hm) return null;
  const houseRaw = hm[1]!.trim();
  const streetRaw = s.slice(0, hm.index).trim();
  if (!streetRaw) return null;

  const house = normalizeHouseToken(houseRaw);
  if (!house) return null;

  const street = normalizeStreetName(streetRaw);
  if (!street.suffix) return null;

  return {
    village,
    street: street.suffix,
    streetRaw,
    house: house.norm,
    houseRaw,
    houseNum: house.num,
    prefix: street.prefix,
  };
}

// ---------- індекс ----------

export type AddressIndexRow = {
  /** 'вул шевченка' | 'шевченка' (аліас) — з префіксом або без. */
  streetNorm: string;
  houseNorm: string;
  queue: QueueId;
  city: string;
  /** Оригінал для показу; якщо порожній — formatStreet(streetNorm). */
  streetRaw: string;
  houseRaw: string;
};

export type IndexBuildResult = {
  rows: AddressIndexRow[];
  /** Конфлікти PK: та сама пара (вулиця, будинок) → інша черга (сміття в джерелі). */
  conflicts: Array<{
    streetNorm: string;
    houseNorm: string;
    kept: QueueId;
    dropped: QueueId;
  }>;
};

/**
 * Рядки sheets → правила індексу (ТЗ §3.5). Кожна вулиця індексується і
 * під сучасною, і під старою назвою з дужок; діапазони розкриті в будинки.
 */
export function buildIndexRows(sheetRows: SheetAddressRow[]): IndexBuildResult {
  const byKey = new Map<string, AddressIndexRow>();
  const conflicts: IndexBuildResult['conflicts'] = [];

  for (const r of sheetRows) {
    const st = normalizeStreetName(r.streetRaw);
    if (!st.suffix) continue;
    const mainNorm = st.prefix ? `${st.prefix} ${st.suffix}` : st.suffix;
    const keys = [mainNorm, ...st.aliases];

    for (const entry of splitHouseEntries(r.housesCell)) {
      for (const expanded of expandHouseEntry(entry)) {
        const token = normalizeHouseToken(expanded);
        if (!token) continue;
        for (const key of keys) {
          const mapKey = `${key}|${token.norm}`;
          const existing = byKey.get(mapKey);
          if (existing) {
            if (existing.queue !== r.queue) {
              conflicts.push({
                streetNorm: key,
                houseNorm: token.norm,
                kept: existing.queue,
                dropped: r.queue,
              });
            }
            continue;
          }
          byKey.set(mapKey, {
            streetNorm: key,
            houseNorm: token.norm,
            queue: r.queue,
            city: 'Запоріжжя',
            streetRaw: r.streetRaw,
            houseRaw: expanded,
          });
        }
      }
    }
  }

  return { rows: [...byKey.values()], conflicts };
}

type HouseEntry = { norm: string; num: number; queue: QueueId };

type StreetEntry = {
  prefix: string | null;
  suffix: string;
  display: string;
  city: string;
  houses: Map<string, HouseEntry>;
  byNum: HouseEntry[];
  /** Найпоширеніша черга вулиці — етап 4 пошуку (ТЗ §3.5). */
  modeQueue: QueueId | null;
};

/**
 * Побудувати індекс із рядків (свіжих або з БД) → контракт `AddressIndex`
 * (ТЗ §1.1 protocol/).
 */
export function buildAddressIndex(rows: AddressIndexRow[]): AddressIndex {
  // Один StreetEntry на distinct street_norm.
  const byNorm = new Map<string, StreetEntry>();
  for (const row of rows) {
    let entry = byNorm.get(row.streetNorm);
    if (!entry) {
      entry = {
        prefix: streetPrefixOf(row.streetNorm),
        suffix: streetSuffixOf(row.streetNorm),
        display: row.streetRaw || formatStreet(row.streetNorm),
        city: row.city || 'Запоріжжя',
        houses: new Map(),
        byNum: [],
        modeQueue: null,
      };
      byNorm.set(row.streetNorm, entry);
    }
    if (entry.houses.has(row.houseNorm)) continue;
    const numMatch = /^(\d+)/.exec(row.houseNorm);
    const house: HouseEntry = {
      norm: row.houseNorm,
      num: numMatch ? parseInt(numMatch[1]!, 10) : Number.MAX_SAFE_INTEGER,
      queue: row.queue,
    };
    entry.houses.set(row.houseNorm, house);
    entry.byNum.push(house);
  }

  // Мода черги вулиці + сортування будинків за номером.
  for (const e of byNorm.values()) {
    const counts = new Map<QueueId, number>();
    for (const h of e.houses.values()) {
      counts.set(h.queue, (counts.get(h.queue) ?? 0) + 1);
    }
    let best: QueueId | null = null;
    let bestCount = 0;
    for (const [q, c] of counts) {
      if (c > bestCount || (c === bestCount && best !== null && q < best)) {
        best = q;
        bestCount = c;
      }
    }
    e.modeQueue = best;
    e.byNum.sort((a, b) => a.num - b.num);
  }

  const allEntries = [...byNorm.values()];

  return {
    lookup(query: ParsedAddressQuery): AddressMatch[] {
      return lookupIn(allEntries, query);
    },
  };
}

/** Варіанти назви вулиці для пошуку: сама + аліаси (статичні + з дужок). */
function streetVariants(street: string): string[] {
  const out = new Set<string>([street]);
  for (const alias of ALIAS_INDEX.get(street) ?? []) out.add(alias);
  return [...out];
}

/**
 * Відстань Дамерава–Левенштейна (OSA): підстановка, вставка, видалення
 * та транспозиція сусідніх літер («поррги» → «пороги» = 1).
 */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99; // поріг ≤ 2 — далі порівнювати немає сенсу
  let prev2: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur: number[] = new Array(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        best = Math.min(best, prev2[j - 2]! + 1); // транспозиція
      }
      cur[j] = best;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[n]!;
}

/** Нечітка рівність слів: ≤1 помилки (короткі) або ≤2 (довгі); <4 символів — ні. */
function fuzzyEquals(a: string, b: string): boolean {
  if (a === b) return true;
  const len = Math.max(a.length, b.length);
  if (len < 4) return false; // короткі слова не «лікуємо» — захист від сміття
  return editDistance(a, b) <= (len >= 8 ? 2 : 1);
}

/**
 * Нечіткий збіг назв вулиць з опечатками: кількість слів має збігатися,
 * кожне слово — точним або нечітким («дніпровські поррги» ≈ «дніпровські пороги»).
 */
function streetFuzzyMatches(entrySuffix: string, variants: string[]): boolean {
  const words = entrySuffix.split(' ');
  for (const v of variants) {
    const qw = v.split(' ');
    if (qw.length !== words.length) continue;
    if (qw.every((w, i) => fuzzyEquals(w, words[i]!))) return true;
  }
  return false;
}

function streetMatches(entrySuffix: string, variants: string[]): boolean {
  for (const v of variants) {
    if (v === entrySuffix) return true;
    if (
      v.length >= 4 &&
      entrySuffix.length >= 4 &&
      (entrySuffix.includes(v) || v.includes(entrySuffix))
    ) {
      return true;
    }
  }
  return streetFuzzyMatches(entrySuffix, variants);
}

type Candidate = { match: AddressMatch; stage: number; dist: number };

function lookupIn(
  entries: StreetEntry[],
  query: ParsedAddressQuery,
): AddressMatch[] {
  // Села поки не покриті міськими списками ЗОЕ (ТЗ §3.5): повертаємо порожньо,
  // бот покаже §8.2.3 із підказкою про село.
  if (query.village) return [];

  const variants = streetVariants(query.street);
  const candidates = entries.filter((e) => streetMatches(e.suffix, variants));
  if (candidates.length === 0) return [];

  // Вулиці з тим самим префіксом у запиті — спершу (ТЗ §8.2.2: бул vs вул).
  if (query.prefix) {
    candidates.sort(
      (a, b) =>
        Number(b.prefix === query.prefix) - Number(a.prefix === query.prefix),
    );
  }

  const found: Candidate[] = [];
  for (const entry of candidates) {
    // Етап 1: точний збіг будинку.
    const exact = entry.houses.get(query.house);
    if (exact) {
      found.push({ stage: 1, dist: 0, match: toMatch(entry, exact, true) });
      continue;
    }
    // Етап 2: та сама вулиця + корпус/літера (той самий номер).
    const sameNum = entry.byNum.filter((h) => h.num === query.houseNum);
    if (sameNum.length > 0) {
      found.push({
        stage: 2,
        dist: 0,
        match: toMatch(entry, sameNum[0]!, false),
      });
      continue;
    }
    // Етап 3: найближчий номер будинок на цій вулиці.
    let nearest: HouseEntry | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const h of entry.byNum) {
      const d = Math.abs(h.num - query.houseNum);
      if (d < bestDist) {
        bestDist = d;
        nearest = h;
      }
    }
    if (nearest) {
      found.push({
        stage: 3,
        dist: bestDist,
        match: toMatch(entry, nearest, false),
      });
      continue;
    }
    // Етап 4: найпоширеніша черга вулиці.
    if (entry.modeQueue) {
      found.push({
        stage: 4,
        dist: 0,
        match: {
          queue: entry.modeQueue,
          exact: false,
          street: entry.display,
          house: query.houseRaw,
          city: entry.city,
        },
      });
    }
  }

  // Є точні збіги — показуємо лише їх (кілька = «оберіть свою», §8.2.2).
  const exactOnly = found.filter((c) => c.stage === 1);
  const result = exactOnly.length > 0 ? exactOnly : found;
  result.sort((a, b) => a.stage - b.stage || a.dist - b.dist);
  return result.slice(0, 8).map((c) => c.match);
}

function toMatch(entry: StreetEntry, house: HouseEntry, exact: boolean): AddressMatch {
  return {
    queue: house.queue,
    exact,
    street: entry.display,
    house: house.norm,
    city: entry.city,
  };
}

// ---------- перерахунок збережених адрес ----------

/** Збережена адреса (як у storage/addresses.ts; core не імпортує storage). */
export type SavedAddressLike = {
  id: number;
  userId: number | null;
  chatId: number | null;
  label: string;
  city: string;
  street: string;
  house: string;
  queue: QueueId | null;
  exact: boolean;
};

export type RecheckResult = {
  id: number;
  userId: number | null;
  chatId: number | null;
  label: string;
  city: string;
  street: string;
  house: string;
  oldQueue: QueueId | null;
  newQueue: QueueId;
  newExact: boolean;
  /** Черга змінилась → потрібне сповіщення (§8.5). */
  queueChanged: boolean;
  /** Змінився лише статус exact (точний → наближений і т.д.). */
  exactChanged: boolean;
};

/**
 * Перерахувати черги збережених адрес після оновлення індексу (ТЗ §8.5).
 * Сільські адреси та ті, що зникли зі sheets, лишаємо як є — індекс їх не
 * покриває, «перерахунок» тільки нашкодив би.
 */
export function recheckAddresses(
  saved: SavedAddressLike[],
  index: AddressIndex,
): RecheckResult[] {
  const out: RecheckResult[] = [];
  for (const a of saved) {
    if (a.city !== 'Запоріжжя') continue; // села індексом не покриті
    const query = parseAddressQuery(`${a.street} ${a.house}`);
    if (!query) continue;
    const matches = index.lookup(query);
    if (matches.length === 0) continue; // адреси більше немає в індексі
    const m = matches[0]!;
    out.push({
      id: a.id,
      userId: a.userId,
      chatId: a.chatId,
      label: a.label,
      city: a.city,
      street: a.street,
      house: a.house,
      oldQueue: a.queue,
      newQueue: m.queue,
      newExact: m.exact,
      queueChanged: a.queue !== null && a.queue !== m.queue,
      exactChanged: a.queue === m.queue && a.exact !== m.exact,
    });
  }
  return out;
}
