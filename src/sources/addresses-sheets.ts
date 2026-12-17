// Джерело адресних списків ЗОЕ (ТЗ §3.5): 11 публічних Google Sheets,
// по одній на підчергу. 2.1 — переважно юр. особи, виключено (ТЗ §3.5).
// Читаємо CSV через gviz-ендпоінт (працює без gid — перевірено 14.12.2026).

import type { QueueId } from '../model/types.js';
import { fetchText } from './http.js';

/** queue → id таблиці; null = виключена (ТЗ §3.5 про 2.1). */
export const ADDRESS_SHEET_IDS: Partial<Record<QueueId, string>> = {
  '1.1': '1JxeTi3tR7vRLPIhM6v32W3C_0-Ig28sjT--3wECuw9M',
  '1.2': '19q7Gj5qW6k6GMixakc7cuUAxqyCW5x8cr-tViD3xIQw',
  // '2.1': виключена — переважно юр. особи (ТЗ §3.5)
  '2.2': '1BPbAd3VV4h8Hkle1Cczi4GCt2EggmbPhh396MxBz3hU',
  '3.1': '1tiInJeUJrAS0jy-v_Pad4YIa6LEF2vOfVH_m0hGsil8',
  '3.2': '1WeC9RtYQWb3y8Xy7oacB_WUl743ynT6IuqAj9WdOffI',
  '4.1': '1kIS8FDTLvfq1eZTcaiuSJwHippVKlsO-N_a10FAyksA',
  '4.2': '1MvwotnCvVA7BzYERRQ_CES80LWVbbEwE5DTfrm9D-jA',
  '5.1': '1ecxXysI0ls1ztebMuF1ZERWzt9lV84fUO-UxAhMG7SY',
  '5.2': '19kPmcvFtFDJSre-HiiV0Xs607CURnN4fHV_L-p6K4P0',
  '6.1': '1CSl6docaZLiCNDQNjoQuRWFpK_OdkNCJRF7H0oACycA',
  '6.2': '1Isd584TNNw5k0vhrate9kR9z-52LMnFjU24MIkaexkg',
};

export function sheetCsvUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv`;
}

export async function fetchAddressSheetCsv(
  queue: QueueId,
  timeoutMs: number,
): Promise<string> {
  const id = ADDRESS_SHEET_IDS[queue];
  if (!id) throw new Error(`немає таблиці для черги ${queue}`);
  return await fetchText(sheetCsvUrl(id), { timeoutMs });
}

/** Рядок адресного списку: вулиця як у джерелі + комірка будинків. */
export type SheetAddressRow = {
  queue: QueueId;
  streetRaw: string;
  /** Комірка будинків як у CSV: '1–39|12–18|22–32|8' (може бути порожнім). */
  housesCell: string;
};

/**
 * Міні-парсер CSV ( лапкові поля, подвійні лапки всередині, CRLF ).
 * Повний csv-рушій не потрібен: формати ЗОЕ прості, але лапки трапляються.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

/**
 * Чиста функція: CSV-текст таблиці → рядки адрес.
 * Формат (перевірено на живих таблицях 14.12.2026):
 *   рядок 1: «"5 черга 2 підчерга населення м.Запоріжжя",""» — заголовок;
 *   рядок 2: «Вулиця»,«Будинок» — колонки;
 *   далі:    «вул. Айвазовського»,«7|9».
 * Рядки до заголовка пропускаємо; очікуємо колонки [вулиця, будинки].
 */
export function parseAddressSheetCsv(csv: string, queue: QueueId): SheetAddressRow[] {
  const rows = parseCsv(csv);
  const headerIdx = rows.findIndex((r) =>
    /^(вулиця|вул\.?)\s*$/i.test((r[0] ?? '').trim()),
  );
  if (headerIdx === -1) return [];

  const out: SheetAddressRow[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const street = (r[0] ?? '').trim();
    const houses = (r[1] ?? '').trim();
    if (!street) continue;
    // Пропускаємо випадкові підсумкові/порожні рядки.
    if (/^(всього|разом|усього)\b/i.test(street)) continue;
    out.push({ queue, streetRaw: street, housesCell: houses });
  }
  return out;
}

/**
 * Завантажити всі таблиці. Часткові невдачі не топлять все оновлення:
 * повертаємо те, що вдалося (краще частковий індекс, ніж нуль).
 */
export async function fetchAllAddressSheets(
  timeoutMs: number,
  onError?: (queue: QueueId, err: unknown) => void,
): Promise<SheetAddressRow[]> {
  const queues = Object.keys(ADDRESS_SHEET_IDS) as QueueId[];
  const results = await Promise.allSettled(
    queues.map((q) => fetchAddressSheetCsv(q, timeoutMs)),
  );
  const out: SheetAddressRow[] = [];
  results.forEach((res, i) => {
    const queue = queues[i]!;
    if (res.status === 'fulfilled') {
      out.push(...parseAddressSheetCsv(res.value, queue));
    } else {
      onError?.(queue, res.reason);
    }
  });
  return out;
}
