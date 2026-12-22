// Рішення замовника №4 (п. 4.5): картинка-графік до поста каналу.
// 60 груп Ясно текстом читається важко — малюємо сітку «група → інтервали»
// як PNG і надсилаємо під постом. Чиста функція: дані → Buffer.

import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import type { TimeRange } from '../model/types.js';

const FONT_DIR = new URL('../../assets/fonts/', import.meta.url);
void GlobalFonts.registerFromPath(new URL('NotoSans-Regular.ttf', FONT_DIR).pathname, 'NotoSansImg');
void GlobalFonts.registerFromPath(new URL('NotoSans-Bold.ttf', FONT_DIR).pathname, 'NotoSansImgBold');

const WIDTH = 1200;
const COLS = 6;
const PAD = 28;
const GAP = 12;
const CELL_H = 176;
const HEADER_H = 150;
const ROWS = 10;

const BG = '#14181f';
const CELL = '#1f2430';
const CELL_OK = '#152a20';
const TEXT = '#f1f3f6';
const MUTED = '#9aa3b0';
const OUT = '#ff6b6b';
const OK = '#3ddc84';

export type KyivDayImageInput = {
  /** «Графік на сьогодні» / «Графік на завтра */
  title: string;
  /** «22 грудня · оновлено 20:45 */
  subtitle: string;
  /** Ключ групи → інтервали відключень. */
  ranges: Partial<Record<string, TimeRange[]>>;
};

/** Числовий порядок «N.M» (спільний з текстовим постом). */
function groupOrder(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  return (pa[0]! - pb[0]!) || (pa[1]! - pb[1]!);
}

export function renderKyivDayImage(input: KyivDayImageInput): Buffer {
  const groups = Object.keys(input.ranges).sort(groupOrder);
  const rows = Math.max(1, Math.min(ROWS, Math.ceil(groups.length / COLS)));
  const cellW = Math.floor((WIDTH - PAD * 2 - GAP * (COLS - 1)) / COLS);
  const height = HEADER_H + rows * CELL_H + (rows - 1) * GAP + PAD;

  const canvas = createCanvas(WIDTH, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, height);

  // Заголовок
  ctx.fillStyle = TEXT;
  ctx.font = `700 44px NotoSansImgBold`;
  ctx.fillText(input.title, PAD, 66);
  ctx.fillStyle = MUTED;
  ctx.font = `400 28px NotoSansImg`;
  ctx.fillText(input.subtitle, PAD, 112);

  groups.forEach((g, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = PAD + col * (cellW + GAP);
    const y = HEADER_H + row * (CELL_H + GAP);
    const ranges = input.ranges[g] ?? [];
    const hasOut = ranges.length > 0;

    // Картка групи: колірна смуга зліва — червона за відключень, зелена без.
    ctx.fillStyle = hasOut ? CELL : CELL_OK;
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, CELL_H, 14);
    ctx.fill();
    ctx.fillStyle = hasOut ? OUT : OK;
    ctx.beginPath();
    ctx.roundRect(x, y, 10, CELL_H, [14, 0, 0, 14]);
    ctx.fill();

    // Номер групи + кількість годин
    ctx.fillStyle = TEXT;
    ctx.font = `700 34px NotoSansImgBold`;
    ctx.fillText(g, x + 28, y + 44);
    const mins = ranges.reduce((s, r) => s + minutes(r), 0);
    const hours = Math.round((mins / 60) * 10) / 10;
    ctx.fillStyle = hasOut ? OUT : OK;
    ctx.font = `400 23px NotoSansImg`;
    ctx.fillText(hasOut ? `${hours} год` : 'Без відключень', x + 26, y + 78);

    // Інтервали
    ctx.fillStyle = TEXT;
    ctx.font = `400 24px NotoSansImg`;
    ranges.slice(0, 4).forEach((r, k) => {
      ctx.fillText(`${r.start} – ${r.end}`, x + 26, y + 118 + k * 36);
    });
    if (ranges.length > 4) {
      ctx.fillStyle = MUTED;
      ctx.fillText(`+${ranges.length - 4}`, x + cellW - 56, y + CELL_H - 14);
    }
    if (!hasOut) {
      ctx.fillStyle = MUTED;
      ctx.font = `400 24px NotoSansImg`;
      ctx.fillText('Світло ввесь день', x + 26, y + 118);
    }
  });

  return Buffer.from(canvas.toBuffer('image/png'));
}

function minutes(r: TimeRange): number {
  return toM(r.end) - toM(r.start);
}

function toM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
