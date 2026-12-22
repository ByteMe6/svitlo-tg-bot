// Рішення замовника №4 (п. 4.5): картинка-графік до поста каналу і до
// відповідей бота. Повноцінна діаграма-таймлайн: один рядок на групу,
// смуга доби 00–24 з червоними інтервалами відключень, годинна сітка.
// Чиста функція: дані → PNG Buffer.

import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import type { TimeRange } from '../model/types.js';

const FONT_DIR = new URL('../../assets/fonts/', import.meta.url);
void GlobalFonts.registerFromPath(
  new URL('NotoSans-Regular.ttf', FONT_DIR).pathname,
  'NotoSansImg',
);
void GlobalFonts.registerFromPath(
  new URL('NotoSans-Bold.ttf', FONT_DIR).pathname,
  'NotoSansImgBold',
);

const WIDTH = 1200;
const PAD = 32;
const HEADER_H = 150;
const AXIS_H = 34;
const ROW_H = 46;
const FOOTER_H = 56;
const LABEL_W = 86;
const COL_GAP = 28;

const BG = '#11151c';
const CARD = '#1b212c';
const BAR = '#252c3a';
const BAR_OK = '#173023';
const TEXT = '#f1f3f6';
const MUTED = '#8d96a6';
const OUT = '#ff5a5a';
const OK = '#3ddc84';
const NOW = '#ffd166';

export type KyivDayImageInput = {
  /** «Графік відключень на сьогодні» */
  title: string;
  /** «22 грудня · оновлено 20:45» */
  subtitle: string;
  /** Ключ групи → інтервали відключень. */
  ranges: Partial<Record<string, TimeRange[]>>;
  /** 'HH:MM' поточного часу — жовта лінія «зараз» (необовʼязково). */
  nowHhmm?: string;
};

function groupOrder(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  return pa[0]! - pb[0]! || pa[1]! - pb[1]!;
}

function toM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function renderKyivDayImage(input: KyivDayImageInput): Buffer {
  const groups = Object.keys(input.ranges).sort(groupOrder);
  // Мало груп (свої адреси в боті) — одна широка колонка; 60 груп каналу —
  // дві колонки, щоб картинка не була надто високою.
  const cols = groups.length <= 14 ? 1 : 2;
  const rows = Math.max(1, Math.ceil(groups.length / cols));
  const colW = Math.floor((WIDTH - PAD * 2 - (cols - 1) * COL_GAP) / cols);
  const barX0 = PAD + LABEL_W;
  const barW = colW - LABEL_W - 6;
  const gridH = rows * ROW_H;
  const height = HEADER_H + AXIS_H + gridH + FOOTER_H;
  const nowMin = input.nowHhmm ? toM(input.nowHhmm) : null;

  const canvas = createCanvas(WIDTH, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, height);

  // --- Заголовок -----------------------------------------------------------------
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = TEXT;
  ctx.font = '700 46px NotoSansImgBold';
  ctx.fillText(input.title, PAD, 70);
  ctx.fillStyle = MUTED;
  ctx.font = '400 28px NotoSansImg';
  ctx.fillText(input.subtitle, PAD, 114);
  // Легенда праворуч у заголовку
  const legendY = 96;
  const lx = WIDTH - PAD - 390;
  ctx.fillStyle = OUT;
  ctx.beginPath();
  ctx.roundRect(lx, legendY, 26, 16, 5);
  ctx.fill();
  ctx.fillStyle = MUTED;
  ctx.font = '400 22px NotoSansImg';
  ctx.fillText('відключення', lx + 34, legendY + 15);
  ctx.fillStyle = OK;
  ctx.beginPath();
  ctx.roundRect(lx + 196, legendY, 26, 16, 5);
  ctx.fill();
  ctx.fillStyle = MUTED;
  ctx.fillText('світло', lx + 230, legendY + 15);

  // --- Сітка й підписи годин по колонках -------------------------------------------
  for (let c = 0; c < cols; c++) {
    const colX = PAD + c * (colW + COL_GAP);
    const bx = colX + LABEL_W;
    const top = HEADER_H + AXIS_H - 8;
    for (let h = 0; h <= 24; h++) {
      const x = bx + (barW * h) / 24;
      const major = h % 3 === 0;
      ctx.strokeStyle = major ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.05)';
      ctx.lineWidth = major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + gridH);
      ctx.stroke();
      if (h % 3 === 0) {
        ctx.fillStyle = MUTED;
        ctx.font = '400 21px NotoSansImg';
        const label = h === 24 ? '24' : String(h).padStart(2, '0');
        const tw = ctx.measureText(label).width;
        const tx = Math.min(WIDTH - PAD - tw, Math.max(colX, x - tw / 2));
        ctx.fillText(label, tx, HEADER_H + 14);
      }
    }
  }

  // --- Рядки груп ----------------------------------------------------------------
  groups.forEach((g, i) => {
    const c = Math.floor(i / rows);
    const r = i % rows;
    const colX = PAD + c * (colW + COL_GAP);
    const bx = colX + LABEL_W;
    const y = HEADER_H + AXIS_H + r * ROW_H;
    const ranges = input.ranges[g] ?? [];
    const hasOut = ranges.length > 0;

    // Зебра-фон рядка
    if (r % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.025)';
      ctx.beginPath();
      ctx.roundRect(colX - 6, y + 2, colW + 12, ROW_H - 4, 8);
      ctx.fill();
    }

    // Підпис групи
    ctx.fillStyle = TEXT;
    ctx.font = '700 25px NotoSansImgBold';
    ctx.fillText(g, colX + 2, y + 31);

    // Смуга доби
    const barY = y + 10;
    const barH = 26;
    ctx.fillStyle = hasOut ? BAR : BAR_OK;
    ctx.beginPath();
    ctx.roundRect(bx, barY, barW, barH, 8);
    ctx.fill();

    // Інтервали відключень
    for (const rg of ranges) {
      const start = Math.max(0, Math.min(1440, toM(rg.start)));
      const end = Math.max(0, Math.min(1440, toM(rg.end)));
      if (end <= start) continue;
      const x1 = bx + (barW * start) / 1440;
      const x2 = bx + (barW * end) / 1440;
      ctx.fillStyle = OUT;
      ctx.beginPath();
      ctx.roundRect(x1, barY, Math.max(6, x2 - x1), barH, 6);
      ctx.fill();
      // Підпис часу всередині сегмента, якщо влазить
      const segW = x2 - x1;
      const label = `${rg.start}–${rg.end}`;
      ctx.font = '700 17px NotoSansImgBold';
      const tw = ctx.measureText(label).width;
      if (segW > tw + 14 && segW > 90) {
        ctx.fillStyle = '#2a0b0b';
        ctx.fillText(label, x1 + (segW - tw) / 2, barY + 19);
      }
    }
  });

  // --- Лінія «зараз» --------------------------------------------------------------
  if (nowMin !== null) {
    const colX = PAD;
    const bx = colX + LABEL_W;
    const top = HEADER_H + AXIS_H - 8;
    const x = bx + (barW * Math.max(0, Math.min(1440, nowMin))) / 1440;
    ctx.strokeStyle = NOW;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + gridH);
    ctx.stroke();
    ctx.fillStyle = NOW;
    ctx.beginPath();
    ctx.roundRect(Math.max(PAD, x - 30), HEADER_H + AXIS_H - 30, 60, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#1b1408';
    ctx.font = '700 18px NotoSansImgBold';
    ctx.fillText(input.nowHhmm!, Math.max(PAD, x - 30) + 12, HEADER_H + AXIS_H - 12);
  }

  // --- Підвал --------------------------------------------------------------------
  ctx.fillStyle = MUTED;
  ctx.font = '400 21px NotoSansImg';
  const totalOut = groups.reduce((n, g) => n + (input.ranges[g] ?? []).length, 0);
  const summary =
    totalOut === 0
      ? 'Відключень у цьому графіку немає — світло є ввесь день'
      : `Груп: ${groups.length} · інтервалів відключень: ${totalOut}`;
  ctx.fillText(summary, PAD, height - 20);

  return Buffer.from(canvas.toBuffer('image/png'));
}
