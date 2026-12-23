// Публічний сайт «Світло Київ» (окремий контейнер, без акаунтів):
// серверний рендер HTML + невеликий клієнтський скрипт для статусу «зараз».

import type { DaySchedule, TimeRange } from '../model/types.js';

export const SITE_CSS = `
:root{--bg:#0f1115;--card:#171a21;--line:#262b36;--text:#e8ecf3;--muted:#8b95a7;
--accent:#ffd166;--red:#ff5a5a;--green:#3ddc84;--blue:#38bdf8;--bar:#252c3a;--bar-ok:#173023}
*{box-sizing:border-box}
html{max-width:100%;background:var(--bg)}
body{margin:0;min-width:0;max-width:100%;overflow-x:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
background:var(--bg);color:var(--text);line-height:1.4}
button,input{font:inherit}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
header{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding:14px 18px;
border-bottom:1px solid var(--line);background:#12151b;position:sticky;top:0;z-index:5;min-width:0}
.brand{font-size:18px;margin:0;font-weight:700;white-space:nowrap}
header nav{display:flex;flex-wrap:wrap;gap:10px 14px;font-size:14px;margin-left:auto;min-width:0}
main{width:100%;max-width:1400px;min-width:0;margin:0 auto;padding:16px}
.page-heading{display:flex;flex-wrap:wrap;align-items:end;gap:8px 20px;margin-bottom:10px;min-width:0}
.page-heading h1{font-size:clamp(20px,3vw,32px);line-height:1.2;margin:0;font-weight:750;min-width:0}
.meta{color:var(--muted);font-size:14px;margin:6px 0 14px;overflow-wrap:anywhere}
.page-heading .meta{margin:0;flex:1 1 280px}
.legend{display:flex;flex-wrap:wrap;gap:12px;color:var(--muted);font-size:13px;align-items:center}
.legend-item{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.legend-swatch{display:inline-block;width:25px;height:14px;border-radius:4px;background:var(--red)}
.legend-swatch.ok{background:var(--green)}
.legend-swatch.now{width:3px;height:17px;border-radius:2px;background:var(--accent);box-shadow:0 0 5px rgba(255,209,102,.8)}
.summary{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0 16px}
.pill{padding:6px 12px;border-radius:999px;background:var(--card);border:1px solid var(--line);font-size:14px}
.pill.bad{border-color:#7f1d1d;color:#fca5a5}.pill.ok{border-color:#14532d;color:#86efac}
.search-wrap{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0;min-width:0}
.search-wrap label{font-size:14px;color:var(--muted)}
.search-wrap input{display:block;width:min(100%,340px);max-width:100%;min-width:0;margin:0;box-sizing:border-box;padding:10px 12px;border-radius:10px;
border:1px solid var(--line);background:#0f1218;color:var(--text);font-size:16px;outline:none;-webkit-appearance:none;appearance:none}
.search-wrap input:focus{border-color:var(--accent);box-shadow:0 0 0 2px rgba(255,209,102,.18)}
.tabs{display:flex;gap:8px;margin:12px 0;min-width:0}
.tabs button{flex:1;min-width:0;padding:10px;border-radius:10px;border:1px solid var(--line);
background:var(--card);color:var(--text);font-size:15px;cursor:pointer}
.tabs button.active{border-color:var(--accent);color:var(--accent)}
.tabs button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.day[hidden],[hidden]{display:none!important}
.day-summary{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.day-summary .pill{font-size:12px;padding:4px 10px}
.schedule-grid{--cols:2;display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:14px;align-items:start;min-width:0}
.schedule-grid.cols-1{--cols:1}
.schedule-column{--label-w:52px;--badge-w:88px;--grid-gap:6px;--row-pad:4px;min-width:0;background:#131820;border:1px solid var(--line);border-radius:12px;padding:8px;overflow:hidden}
.axis{display:grid;grid-template-columns:var(--label-w) minmax(0,1fr) var(--badge-w);column-gap:var(--grid-gap);padding:0 var(--row-pad);height:25px;color:var(--muted);font-size:10px;min-width:0}
.axis-spacer{width:auto;min-width:0}
.axis-badge-spacer{display:block;min-width:0}
.axis-track{position:relative;min-width:0;height:25px;border-bottom:1px solid var(--line);
background-image:linear-gradient(to right,rgba(255,255,255,.16) 1px,transparent 1px);background-size:12.5% 100%}
.axis-track span{position:absolute;top:2px;transform:translateX(-50%);white-space:nowrap;font-variant-numeric:tabular-nums}
.axis-track span:first-child{transform:none}.axis-track span:last-child{transform:translateX(-100%)}
.column-rows{position:relative;min-width:0;padding-top:3px}
.grid-lines{position:absolute;top:3px;bottom:0;left:calc(var(--row-pad) + var(--label-w) + var(--grid-gap));right:calc(var(--row-pad) + var(--badge-w) + var(--grid-gap));z-index:3;pointer-events:none;opacity:.5;
background-image:linear-gradient(to right,rgba(255,255,255,.15) 1px,transparent 1px);background-size:12.5% 100%}
.group{position:relative;z-index:1;display:grid;grid-template-columns:var(--label-w) minmax(0,1fr) var(--badge-w);align-items:center;gap:var(--grid-gap);
min-width:0;min-height:32px;padding:3px var(--row-pad);border-radius:7px;color:var(--text);text-decoration:none}
.group:hover{text-decoration:none;background:rgba(56,189,248,.09)}
.group.zebra{background:rgba(255,255,255,.028)}
.group-name{font-weight:750;font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
.badge{display:inline-block;justify-self:end;font-size:10px;line-height:1.2;padding:3px 6px;border-radius:999px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.badge.off{background:#3b1111;border-color:#7f1d1d;color:#fca5a5}
.badge.on{background:#0f2a1a;border-color:#14532d;color:#86efac}
.bar{position:relative;display:block;height:22px;min-width:0;border-radius:6px;background-color:var(--bar);
border:1px solid #3a4352;overflow:hidden;container-type:inline-size}
.group.no-out .bar{background-color:var(--bar-ok);border-color:#245c3a}
.bar-grid{position:absolute;inset:0;z-index:2;pointer-events:none;opacity:.55;
background-image:linear-gradient(to right,rgba(255,255,255,.18) 1px,transparent 1px);background-size:12.5% 100%}
.seg{position:absolute;top:0;bottom:0;z-index:1;display:flex;align-items:center;justify-content:center;min-width:2px;
background:var(--red);border-radius:5px;overflow:hidden;container-type:inline-size;color:#2a0b0b}
.seg.cancel{background:#64748b;opacity:.65;color:#e2e8f0}
.seg-label{display:none;font-size:10px;font-weight:750;line-height:1;white-space:nowrap;pointer-events:none;font-variant-numeric:tabular-nums}
@container (min-width:105px){.seg-label{display:block}}
.nowline{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--accent);z-index:4;pointer-events:none;box-shadow:0 0 5px rgba(255,209,102,.8)}
.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
.empty{color:var(--muted);padding:24px;text-align:center;overflow-wrap:anywhere}
.hint{color:var(--muted);font-size:13px;overflow-wrap:anywhere}
.map-box{width:100%;min-width:0;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px;overflow-wrap:anywhere}
.map-box label{display:block;margin-bottom:7px}
.map-box input{display:block;box-sizing:border-box;margin:0;width:100%;max-width:100%;min-width:0;padding:12px;border-radius:10px;border:1px solid var(--line);
background:#0f1218;color:var(--text);font-size:16px;-webkit-appearance:none;appearance:none}
ul{list-style:none;margin:8px 0 0;padding:0;width:100%;max-width:100%;min-width:0}
li{min-width:0;max-width:100%}
li button{display:block;width:100%;max-width:100%;min-width:0;height:auto;white-space:normal;overflow-wrap:anywhere;word-break:break-word;text-align:left;padding:11px 12px;margin-top:6px;border-radius:10px;
border:1px solid var(--line);background:#12151b;color:var(--text);font-size:15px;cursor:pointer}
li button:hover{border-color:var(--accent)}
.house{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0;max-width:100%;padding:10px 12px;margin-top:6px;
border-radius:10px;border:1px solid var(--line);background:#12151b;overflow-wrap:anywhere}
.house .h-name{font-weight:600;min-width:64px;max-width:100%}
.house .h-group{color:var(--muted);font-size:13px;min-width:0}
.house .h-times{margin-left:auto;font-size:13px;text-align:right;min-width:0;max-width:100%;overflow-wrap:anywhere}
.btn{display:inline-block;padding:10px 14px;border-radius:10px;background:var(--accent);
color:#1a1300;font-weight:600;margin-top:10px}
footer{color:var(--muted);font-size:13px;text-align:center;padding:24px 12px;overflow-wrap:anywhere}
@media(max-width:760px){.schedule-grid{grid-template-columns:minmax(0,1fr)}.schedule-column{--label-w:44px;--badge-w:0px;--grid-gap:5px;padding:6px}.axis{grid-template-columns:var(--label-w) minmax(0,1fr)}.axis-badge-spacer{display:none}.grid-lines{right:var(--row-pad)}.page-heading{display:block}.page-heading .meta{margin-top:7px}.legend{margin-top:9px}.group{grid-template-columns:var(--label-w) minmax(0,1fr);min-height:40px;column-gap:var(--grid-gap);row-gap:3px}.badge{grid-column:2;grid-row:2;justify-self:start;font-size:9px;padding:1px 5px}.bar{height:21px}.axis-track span{font-size:9px}}
@media(max-width:560px){header{padding:11px 12px;position:static}header nav{margin-left:0;width:100%;gap:8px 12px}main{padding:11px}.brand{font-size:17px}.search-wrap{align-items:stretch;flex-direction:column;gap:5px}.search-wrap input{width:100%}.tabs button{font-size:14px;padding:9px 6px}.summary{gap:7px}.pill{font-size:12px;padding:5px 9px}.map-box{padding:11px}.house{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);align-items:start}.house .h-name{min-width:0}.house .h-group{text-align:right}.house .h-times{grid-column:1/-1;margin-left:0;text-align:left}.day-summary .pill{font-size:11px}}
`;

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function clampMinute(minute: number): number {
  return Math.max(0, Math.min(1440, minute));
}

function isOff(ranges: TimeRange[], minute: number): boolean {
  return ranges.some((r) => minute >= minutesOf(r.start) && minute < minutesOf(r.end));
}

/** Ключі груп у природному порядку (1.1, 2.1, … 60.1). */
export function sortGroupKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => {
    const [an, am] = a.split('.').map(Number);
    const [bn, bm] = b.split('.').map(Number);
    return (an || 0) - (bn || 0) || (am || 0) - (bm || 0);
  });
}

export function fmtDateHuman(date: string): string {
  const months = [
    'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
    'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
  ];
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return `${d} ${months[m - 1] ?? ''} ${y}`;
}

export function fmtRangesText(ranges: TimeRange[]): string {
  if (ranges.length === 0) return 'відключень немає';
  return ranges.map((r) => `${r.start}–${r.end}`).join(', ');
}

/** Формат відповіді /api/day: дати серіалізуються явно, без залежності від Express. */
export type PublicDaySchedule = {
  date: string;
  updatedAt: string | null;
  ranges: Partial<Record<string, TimeRange[]>>;
  cancelled: Partial<Record<string, TimeRange[]>>;
  source: string;
  fetchedAt: string;
};

export function serializeDaySchedule(day: DaySchedule | null): PublicDaySchedule | null {
  if (!day) return null;
  return {
    date: day.date,
    updatedAt: day.updatedAt,
    ranges: day.ranges,
    cancelled: day.cancelled ?? {},
    source: day.source,
    fetchedAt: day.fetchedAt.toISOString(),
  };
}

function segmentHtml(r: TimeRange, cancelled: boolean): string {
  const start = clampMinute(minutesOf(r.start));
  const end = clampMinute(minutesOf(r.end));
  if (end <= start) return '';
  const left = (start / 1440) * 100;
  const width = ((end - start) / 1440) * 100;
  const label = `${r.start}–${r.end}`;
  // Підпис завжди є в DOM; CSS container query показує його лише коли сегмент широкий.
  // Для вузьких сегментів той самий час доступний у title рядка й сегмента.
  return `<span class="seg${cancelled ? ' cancel' : ''}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(label)}"><span class="seg-label">${esc(label)}</span></span>`;
}

function axisHtml(): string {
  const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24];
  return `<div class="axis" aria-hidden="true"><span class="axis-spacer"></span><div class="axis-track">${ticks
    .map((h) => `<span style="left:${((h / 24) * 100).toFixed(2)}%">${h === 24 ? '24' : String(h).padStart(2, '0')}</span>`)
    .join('')}</div><span class="axis-badge-spacer"></span></div>`;
}

function groupRowHtml(
  group: string,
  ranges: TimeRange[],
  cancelled: TimeRange[],
  botUsername: string,
  which: 'today' | 'tomorrow',
  nowMinute: number,
  zebra: boolean,
): string {
  const segs = ranges.map((r) => segmentHtml(r, false)).join('');
  const cancelSegs = cancelled
    .filter((c) => !ranges.some((r) => r.start === c.start && r.end === c.end))
    .map((r) => segmentHtml(r, true))
    .join('');
  const rangesText = fmtRangesText(ranges);
  const off = which === 'today' && isOff(ranges, nowMinute);
  const badge = which === 'today'
    ? `<span class="badge ${off ? 'off' : 'on'}" data-badge>${off ? '🔴 немає світла' : '🟢 світло є'}</span>`
    : '<span class="badge" data-badge>завтра</span>';
  const nowLeft = (clampMinute(nowMinute) / 1440) * 100;
  const nowline = `<span class="nowline" data-now style="left:${nowLeft.toFixed(2)}%;${which === 'today' ? '' : 'display:none'}" title="зараз" aria-hidden="true"></span>`;
  const label = `Група ${group}`;
  const description = `${label}: ${rangesText}`;
  const href = `https://t.me/${esc(botUsername)}?start=${encodeURIComponent(group)}`;
  return `<a class="group${zebra ? ' zebra' : ''}${ranges.length ? ' has-out' : ' no-out'}" data-group="${esc(group)}" href="${href}" title="${esc(description)}" aria-label="${esc(description)}">
  <span class="group-name" aria-hidden="true">${esc(group)}</span>
  <span class="bar" data-bar title="${esc(rangesText)}">${segs}${cancelSegs}<span class="bar-grid" aria-hidden="true"></span>${nowline}</span>
  ${badge}
  <span class="times sr-only">${esc(description)}</span>
</a>`;
}

function dayHtml(
  day: DaySchedule | null,
  which: 'today' | 'tomorrow',
  botUsername: string,
  nowMinute: number,
): string {
  if (!day) {
    return `<div class="empty">${
      which === 'tomorrow'
        ? 'Графік на завтра ще не опубліковано (зазвичай з’являється після 18:00).'
        : 'Графік на сьогодні ще не опубліковано.'
    }</div>`;
  }
  const keys = sortGroupKeys(Object.keys(day.ranges));
  if (keys.length === 0) return '<div class="empty">Графік порожній.</div>';
  const withOutages = keys.filter((g) => (day.ranges[g] ?? []).length > 0).length;
  const withoutOutages = keys.length - withOutages;
  const summary = `<div class="day-summary" data-day-summary>
    <span class="pill bad">Груп з відключеннями: ${withOutages}</span>
    <span class="pill ok">Груп без відключень: ${withoutOutages}</span>
    <span class="pill">Усього груп: ${keys.length}</span>
  </div>`;
  // Як і в renderKyivDayImage: при великій кількості груп заповнюємо спочатку
  // першу колонку, потім другу; для невеликого списку лишаємо одну широку.
  const cols = keys.length <= 14 ? 1 : 2;
  const rows = Math.max(1, Math.ceil(keys.length / cols));
  const columns = Array.from({ length: cols }, (_, column) => {
    const columnKeys = keys.slice(column * rows, (column + 1) * rows);
    const rowsHtml = columnKeys
      .map((g, row) => groupRowHtml(
        g,
        day.ranges[g] ?? [],
        day.cancelled?.[g] ?? [],
        botUsername,
        which,
        nowMinute,
        row % 2 === 0,
      ))
      .join('\n');
    return `<div class="schedule-column">${axisHtml()}<div class="column-rows"><span class="grid-lines" aria-hidden="true"></span>${rowsHtml}</div></div>`;
  }).join('\n');
  return `${summary}<div class="grid schedule-grid cols-${cols}" style="--cols:${cols}">${columns}</div>`;
}

export type SitePageOpts = {
  botUsername: string;
  channelUrl: string;
  supportUrl?: string;
  today: DaySchedule | null;
  tomorrow: DaySchedule | null;
  nowHhmm: string;
  nowDate: string;
};

export function renderHomePage(opts: SitePageOpts): string {
  const { today, tomorrow, nowHhmm, botUsername, channelUrl } = opts;
  const data = JSON.stringify({
    nowDate: opts.nowDate,
    nowHhmm,
    today: serializeDaySchedule(today),
    tomorrow: serializeDaySchedule(tomorrow),
  }).replace(/</g, '\\u003c');
  const updated = today?.updatedAt ? ` · оновлено ${esc(today.updatedAt)}` : '';
  const todayOff = today ? countOutagesNow(today, minutesOf(nowHhmm)) : 0;
  const todayTotal = today ? Object.keys(today.ranges).length : 0;
  const headerMeta = today
    ? `Графік на ${esc(fmtDateHuman(today.date))}${updated}`
    : 'Графік на сьогодні ще не опубліковано';
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>⚡ Світло Київ — графік відключень</title>
<meta name="description" content="Графік відключень світла в Києві на сьогодні та завтра для всіх 60 груп. Без реєстрації.">
<style>${SITE_CSS}</style>
</head>
<body>
<header>
  <div class="brand">⚡ Світло Київ</div>
  <nav aria-label="Основна навігація">
    <a href="/">Графік</a>
    <a href="/map">Карта / адреса</a>
    <a href="${esc(channelUrl)}" target="_blank" rel="noopener">Канал</a>
    <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">Бот</a>
  </nav>
</header>
<main>
  <div class="page-heading">
    <h1 id="pageTitle">⚡ Графік відключень на сьогодні</h1>
    <div class="meta" id="dayMeta" aria-live="polite">${headerMeta}</div>
    <div class="legend" aria-label="Легенда">
      <span class="legend-item"><span class="legend-swatch" aria-hidden="true"></span>відключення</span>
      <span class="legend-item"><span class="legend-swatch ok" aria-hidden="true"></span>світло</span>
      <span class="legend-item"><span class="legend-swatch now" aria-hidden="true"></span>зараз</span>
    </div>
  </div>
  <div class="summary" aria-live="polite" aria-atomic="true">
    <span class="pill bad" id="sumOff">🔴 зараз без світла: ${todayOff}${todayTotal ? ` з ${todayTotal}` : ''}</span>
    <span class="pill ok" id="sumOn">🟢 зі світлом: ${todayTotal - todayOff}${todayTotal ? ` з ${todayTotal}` : ''}</span>
  </div>
  <div class="search-wrap">
    <label for="groupSearch">Пошук групи</label>
    <input id="groupSearch" type="search" placeholder="Пошук групи: 20.1" autocomplete="off" inputmode="decimal">
  </div>
  <div class="tabs" role="tablist" aria-label="День графіка">
    <button type="button" role="tab" id="tab-today" aria-controls="day-today" aria-selected="true" data-tab="today" class="active">Сьогодні</button>
    <button type="button" role="tab" id="tab-tomorrow" aria-controls="day-tomorrow" aria-selected="false" data-tab="tomorrow" tabindex="-1">Завтра</button>
  </div>
  <section class="day" id="day-today" role="tabpanel" aria-labelledby="tab-today" data-day="today">${dayHtml(today, 'today', botUsername, minutesOf(nowHhmm))}</section>
  <section class="day" id="day-tomorrow" role="tabpanel" aria-labelledby="tab-tomorrow" data-day="tomorrow" hidden>${dayHtml(tomorrow, 'tomorrow', botUsername, minutesOf(nowHhmm))}</section>
  <div class="empty" data-search-empty hidden>Групу не знайдено.</div>
  <p class="hint">Час на шкалі — київський. Натисніть на рядок групи, щоб відкрити бота з графіком вашої групи. Свою групу можна дізнатися за адресою на сторінці <a href="/map">Карта / адреса</a>.</p>
</main>
<footer>Світло Київ · дані Yasno/ДТЕК · <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">@${esc(botUsername)}</a></footer>
<script>
const DATA = ${data};
let activeDay = 'today';
const loadedAt = Date.now();
const initialNow = DATA.nowHhmm || '00:00';
function toMin(s){const p=String(s||'00:00').split(':').map(Number);return (p[0]||0)*60+(p[1]||0);}
function fromMin(m){m=((m%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');}
function currentNow(){
  try{
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Kyiv',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    const h=parts.find(p=>p.type==='hour');const m=parts.find(p=>p.type==='minute');
    if(h&&m)return h.value+':'+m.value;
  }catch(e){}
  return fromMin(toMin(initialNow)+Math.floor((Date.now()-loadedAt)/60000));
}
function nowMin(){return toMin(currentNow());}
function isOff(ranges,m){return (ranges||[]).some(r=>m>=toMin(r.start)&&m<toMin(r.end));}
function humanDate(date){
  const months=['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
  const p=String(date||'').split('-').map(Number);
  return p[0]&&p[1]&&p[2]?p[2]+' '+(months[p[1]-1]||'')+' '+p[0]:String(date||'');
}
function updateHeader(){
  const day=DATA[activeDay];
  const title=document.getElementById('pageTitle');const meta=document.getElementById('dayMeta');
  if(title)title.textContent='⚡ Графік відключень на '+(activeDay==='today'?'сьогодні':'завтра');
  if(meta){
    if(day)meta.textContent='Графік на '+humanDate(day.date)+(day.updatedAt?' · оновлено '+day.updatedAt:'');
    else meta.textContent=activeDay==='today'?'Графік на сьогодні ще не опубліковано':'Графік на завтра ще не опубліковано';
  }
}
function applyDay(dayKey){
  const sec=document.querySelector('[data-day="'+dayKey+'"]');
  const day=DATA[dayKey];
  if(!sec)return;
  const m=nowMin();const active=dayKey==='today';
  sec.querySelectorAll('.group').forEach(el=>{
    const g=el.dataset.group||'';const ranges=(day&&day.ranges&&day.ranges[g])||[];
    const badge=el.querySelector('[data-badge]');const nowline=el.querySelector('[data-now]');
    if(badge){badge.classList.remove('off','on');if(active){const o=isOff(ranges,m);badge.textContent=o?'🔴 немає світла':'🟢 світло є';badge.classList.add(o?'off':'on');}else{badge.textContent='завтра';}}
    if(nowline){nowline.style.display=active?'block':'none';if(active)nowline.style.left=(Math.max(0,Math.min(1440,m))/1440*100).toFixed(2)+'%';}
  });
  if(active){
    const groups=day&&day.ranges?Object.keys(day.ranges):[];
    const off=groups.filter(g=>isOff((day.ranges&&day.ranges[g])||[],m)).length;const total=groups.length;
    const so=document.getElementById('sumOff');const sn=document.getElementById('sumOn');
    if(so)so.textContent='🔴 зараз без світла: '+off+(total?' з '+total:'');
    if(sn)sn.textContent='🟢 зі світлом: '+(total-off)+(total?' з '+total:'');
  }
}
function filterGroups(){
  const input=document.getElementById('groupSearch');const q=(input?input.value:'').trim().toLowerCase();
  let visible=0;
  document.querySelectorAll('[data-day]').forEach(sec=>{
    sec.querySelectorAll('.group').forEach(el=>{
      const match=!q||(el.dataset.group||'').toLowerCase().indexOf(q)!==-1;
      el.hidden=!match;
      if(match&&sec.dataset.day===activeDay)visible++;
    });
  });
  const empty=document.querySelector('[data-search-empty]');if(empty)empty.hidden=!q||visible>0;
}
function selectTab(tab){
  activeDay=tab==='tomorrow'?'tomorrow':'today';
  document.querySelectorAll('[data-tab]').forEach(btn=>{
    const selected=btn.dataset.tab===activeDay;btn.classList.toggle('active',selected);btn.setAttribute('aria-selected',String(selected));btn.tabIndex=selected?0:-1;
  });
  document.querySelectorAll('[data-day]').forEach(sec=>{sec.hidden=sec.dataset.day!==activeDay;});
  updateHeader();applyDay(activeDay);filterGroups();
}
document.querySelectorAll('[data-tab]').forEach(btn=>btn.addEventListener('click',()=>selectTab(btn.dataset.tab)));
const searchInput=document.getElementById('groupSearch');if(searchInput)searchInput.addEventListener('input',filterGroups);
async function refreshDay(){
  try{
    const response=await fetch('/api/day',{cache:'no-store',headers:{Accept:'application/json'}});
    if(!response.ok)return;
    const next=await response.json();
    if(!next||!Object.prototype.hasOwnProperty.call(next,'today')||!Object.prototype.hasOwnProperty.call(next,'tomorrow'))return;
    DATA.today=next.today;DATA.tomorrow=next.tomorrow;
    applyDay('today');applyDay('tomorrow');updateHeader();
  }catch(e){/* Мережева помилка не повинна зупиняти локальний рух лінії «зараз». */}
}
updateHeader();applyDay('today');applyDay('tomorrow');filterGroups();
setInterval(()=>{applyDay('today');applyDay('tomorrow');refreshDay();},60000);
</script>
</body>
</html>`;
}

function countOutagesNow(day: DaySchedule, minute: number): number {
  let off = 0;
  for (const ranges of Object.values(day.ranges)) {
    const list = ranges ?? [];
    if (isOff(list, minute)) off++;
  }
  return off;
}

export function renderMapPage(opts: { botUsername: string }): string {
  const { botUsername } = opts;
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>🗺 Карта відключень Києва — за адресою</title>
<meta name="description" content="Дізнайтеся групу та графік відключення світла за адресою в Києві. Без реєстрації.">
<style>${SITE_CSS}</style>
</head>
<body>
<header>
  <div class="brand">⚡ Світло Київ</div>
  <nav aria-label="Основна навігація">
    <a href="/">Графік</a>
    <a href="/map">Карта / адреса</a>
    <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">Бот</a>
  </nav>
</header>
<main>
  <div class="map-box">
    <label for="q"><strong>Введіть адресу</strong></label>
    <input id="q" type="search" placeholder="Наприклад: Хрещатик 22" autocomplete="off">
    <div class="hint" id="hint">Почніть вводити назву вулиці — з’являться підказки.</div>
    <ul id="suggest"></ul>
  </div>
  <div id="streetBox" hidden>
    <div class="map-box" id="streetHead"></div>
    <ul id="houses"></ul>
  </div>
  <p class="hint">Група визначається автоматично за адресою через довідник ДТЕК «Київські електромережі».</p>
</main>
<footer>Світло Київ · дані Yasno/ДТЕК · <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">@${esc(botUsername)}</a></footer>
<script>
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qEl=document.getElementById('q');
const hint=document.getElementById('hint');
const sug=document.getElementById('suggest');
const streetBox=document.getElementById('streetBox');
const streetHead=document.getElementById('streetHead');
const housesEl=document.getElementById('houses');
let seq=0,timer=null;
function splitHouse(q){const m=/^(.*?)[\\s,]+(\\d[^\\s,;]*)$/.exec(q.trim());return {street:(m?m[1]:q).trim(),house:m?m[2]:''};}
function toMin(s){const p=String(s).split(':').map(Number);return (p[0]||0)*60+(p[1]||0);}
function isOff(ranges,m){return (ranges||[]).some(r=>m>=toMin(r.start)&&m<toMin(r.end));}
let localItems=[];
async function loadLocalStreet(street){
  streetBox.hidden=false;
  streetHead.innerHTML='<strong>'+esc(street)+'</strong>';
  housesEl.innerHTML='<li class="hint">Завантаження…</li>';
  try{
    const [r,s]=await Promise.all([
      fetch('/api/map/search?q='+encodeURIComponent(street)),
      fetch('/api/map/schedule')
    ]);
    const j=await r.json();const sch=await s.json();
    const items=(j.items||[]).filter(x=>x.street===street);
    if(!items.length){housesEl.innerHTML='<li class="hint">Будинків не знайдено.</li>';return;}
    const m=sch.minute||0;const ranges=sch.ranges||{};
    const offNow=items.filter(h=>isOff(ranges[h.groupKey],m)).length;
    streetHead.innerHTML='<strong>'+esc(street)+'</strong><div class="hint">Будинків: '+items.length+' · зараз без світла: '+offNow+' · дані зі снімка</div>';
    housesEl.innerHTML=items.map(h=>{
      const rs=ranges[h.groupKey]||[];
      return '<li class="house"><span class="h-name">'+esc(h.house)+'</span><span class="h-group">'+(h.groupKey?'група '+esc(h.groupKey):'група невідома')+'</span><span class="h-times">'+(isOff(rs,m)?'🔴 ':'🟢 ')+(rs.length?esc(rs.map(x=>x.start+'–'+x.end).join(', ')):'без відключень')+'</span></li>';
    }).join('');
  }catch(e){housesEl.innerHTML='<li class="hint">Помилка завантаження.</li>';}
}
async function searchStreets(){
  const st=splitHouse(qEl.value).street;
  if(st.length<2){sug.innerHTML='';return;}
  const my=++seq;
  // 1) Локальний снімок адрес (без звернень до ДТЕК)
  try{
    const lr=await fetch('/api/map/search?q='+encodeURIComponent(qEl.value.trim()));
    const lj=await lr.json();
    if(my!==seq)return;
    localItems=lj.items||[];
    if(localItems.length){
      sug.innerHTML=localItems.map((it,i)=>'<li><button type="button" data-local="'+i+'">'+esc(it.street)+', '+esc(it.house)+(it.groupKey?' · група '+esc(it.groupKey):'')+'</button></li>').join('');
      hint.textContent='Оберіть адресу:';
      return;
    }
  }catch(e){}
  // 2) Резерв: живий довідник ДТЕК (якщо адреси ще немає у снімку)
  try{
    const r=await fetch('/api/streets?q='+encodeURIComponent(st));
    const j=await r.json();
    if(my!==seq)return;
    sug.innerHTML=(j.streets||[]).map(s=>'<li><button type="button" data-id="'+s.id+'" data-name="'+esc(s.name)+'">'+esc(s.name)+'</button></li>').join('');
    hint.textContent=(j.streets||[]).length?'Оберіть вулицю:':'Нічого не знайдено.';
  }catch(e){if(my===seq){hint.textContent='Довідник тимчасово недоступний, спробуйте пізніше.';}}
}
qEl.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(searchStreets,300);});
sug.addEventListener('click',e=>{
  const bl=e.target.closest('button[data-local]');
  if(bl){
    const it=localItems[Number(bl.dataset.local)];if(!it)return;
    sug.innerHTML='';
    loadLocalStreet(it.street);
    return;
  }
  const b=e.target.closest('button[data-id]');if(!b)return;
  sug.innerHTML='';
  loadHouses(Number(b.dataset.id),b.dataset.name,splitHouse(qEl.value).house);
});
async function loadHouses(streetId,name,house){
  streetBox.hidden=false;
  streetHead.innerHTML='<strong>'+esc(name)+'</strong>';
  housesEl.innerHTML='<li class="hint">Завантаження…</li>';
  try{
    const r=await fetch('/api/houses?streetId='+streetId+(house?'&q='+encodeURIComponent(house):''));
    const j=await r.json();
    if(!j.houses||j.houses.length===0){housesEl.innerHTML='<li class="hint">Будинків не знайдено.</li>';return;}
    const offNow=j.houses.filter(h=>h.outNow).length;
    streetHead.innerHTML='<strong>'+esc(name)+'</strong><div class="hint">Будинків: '+j.houses.length+' · зараз без світла: '+offNow+'</div>';
    housesEl.innerHTML=j.houses.map(h=>'<li class="house"><span class="h-name">'+esc(h.house)+'</span><span class="h-group">група '+esc(h.group)+'</span><span class="h-times">'+(h.outNow?'🔴 ':'🟢 ')+(h.ranges.length?esc(h.ranges.map(x=>x.start+'–'+x.end).join(', ')):'без відключень')+'</span></li>').join('');
  }catch(e){housesEl.innerHTML='<li class="hint">Помилка завантаження.</li>';}
}
</script>
</body>
</html>`;
}
