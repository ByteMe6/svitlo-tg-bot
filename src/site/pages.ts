// Публічний сайт «Світло Київ» (окремий контейнер, без акаунтів):
// серверний рендер HTML + невеликий клієнтський скрипт для статусу «зараз».

import type { DaySchedule, TimeRange } from '../model/types.js';

export const SITE_CSS = `
:root{--bg:#0f1115;--card:#171a21;--line:#262b36;--text:#e8ecf3;--muted:#8b95a7;
--accent:#ffd166;--red:#ef4444;--green:#22c55e;--blue:#38bdf8}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
background:var(--bg);color:var(--text);line-height:1.4}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
header{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding:14px 18px;
border-bottom:1px solid var(--line);background:#12151b;position:sticky;top:0;z-index:5}
header h1{font-size:18px;margin:0;font-weight:700}
header nav{display:flex;gap:14px;font-size:14px;margin-left:auto}
main{max-width:1100px;margin:0 auto;padding:16px}
.meta{color:var(--muted);font-size:14px;margin:6px 0 14px}
.summary{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0 16px}
.pill{padding:6px 12px;border-radius:999px;background:var(--card);border:1px solid var(--line);font-size:14px}
.pill.bad{border-color:#7f1d1d;color:#fca5a5}.pill.ok{border-color:#14532d;color:#86efac}
.tabs{display:flex;gap:8px;margin:12px 0}
.tabs button{flex:1;padding:10px;border-radius:10px;border:1px solid var(--line);
background:var(--card);color:var(--text);font-size:15px;cursor:pointer}
.tabs button.active{border-color:var(--accent);color:var(--accent)}
.day[hidden]{display:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px}
.group{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.group-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.group-name{font-weight:700;font-size:15px}
.group-name a{color:var(--text)}
.badge{margin-left:auto;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.badge.off{background:#3b1111;border-color:#7f1d1d;color:#fca5a5}
.badge.on{background:#0f2a1a;border-color:#14532d;color:#86efac}
.bar{position:relative;height:22px;border-radius:6px;background:#10131a;
border:1px solid var(--line);overflow:hidden}
.seg{position:absolute;top:0;bottom:0;background:var(--red);opacity:.85}
.seg.cancel{background:#475569;opacity:.6}
.nowline{position:absolute;top:0;bottom:0;width:2px;background:var(--accent);z-index:2}
.axis{position:relative;height:14px;color:var(--muted);font-size:10px;margin-top:2px}
.axis span{position:absolute;transform:translateX(-50%)}
.times{font-size:12px;color:var(--muted);margin-top:4px}
.times b{color:#fca5a5;font-weight:600}
.empty{color:var(--muted);padding:24px;text-align:center}
.map-box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px}
.map-box input{width:100%;padding:12px;border-radius:10px;border:1px solid var(--line);
background:#0f1218;color:var(--text);font-size:16px}
ul{list-style:none;margin:8px 0 0;padding:0}
li button{width:100%;text-align:left;padding:11px 12px;margin-top:6px;border-radius:10px;
border:1px solid var(--line);background:#12151b;color:var(--text);font-size:15px;cursor:pointer}
li button:hover{border-color:var(--accent)}
.house{display:flex;align-items:center;gap:10px;padding:10px 12px;margin-top:6px;
border-radius:10px;border:1px solid var(--line);background:#12151b}
.house .h-name{font-weight:600;min-width:64px}
.house .h-group{color:var(--muted);font-size:13px}
.house .h-times{margin-left:auto;font-size:13px;text-align:right}
.hint{color:var(--muted);font-size:13px}
.btn{display:inline-block;padding:10px 14px;border-radius:10px;background:var(--accent);
color:#1a1300;font-weight:600;margin-top:10px}
footer{color:var(--muted);font-size:13px;text-align:center;padding:24px 12px}
@media(max-width:560px){main{padding:12px}.grid{grid-template-columns:1fr}}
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

function segmentHtml(r: TimeRange, cancelled: boolean): string {
  const start = Math.max(0, Math.min(1440, minutesOf(r.start)));
  const end = Math.max(start, Math.min(1440, minutesOf(r.end)));
  const left = (start / 1440) * 100;
  const width = ((end - start) / 1440) * 100;
  return `<div class="seg${cancelled ? ' cancel' : ''}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(r.start)}–${esc(r.end)}"></div>`;
}

function axisHtml(): string {
  const ticks = [0, 6, 12, 18, 24];
  return `<div class="axis">${ticks
    .map((h) => `<span style="left:${((h / 24) * 100).toFixed(2)}%">${h}:00</span>`)
    .join('')}</div>`;
}

function groupCardHtml(
  group: string,
  ranges: TimeRange[],
  cancelled: TimeRange[],
  botUsername: string,
): string {
  const segs = ranges.map((r) => segmentHtml(r, false)).join('');
  const cancelSegs = cancelled
    .filter((c) => !ranges.some((r) => r.start === c.start && r.end === c.end))
    .map((r) => segmentHtml(r, true))
    .join('');
  const times =
    ranges.length > 0
      ? `<b>${esc(ranges.map((r) => `${r.start}–${r.end}`).join(', '))}</b>`
      : '🟢 без відключень';
  return `<div class="group" data-group="${esc(group)}">
  <div class="group-head">
    <span class="group-name"><a href="https://t.me/${esc(botUsername)}?start=${encodeURIComponent(group)}">Група ${esc(group)}</a></span>
    <span class="badge" data-badge>—</span>
  </div>
  <div class="bar" data-bar>${segs}${cancelSegs}<div class="nowline" data-now style="display:none"></div></div>
  ${axisHtml()}
  <div class="times">${times}</div>
</div>`;
}

function dayHtml(day: DaySchedule | null, which: 'today' | 'tomorrow', botUsername: string): string {
  if (!day) {
    return `<div class="empty">${
      which === 'tomorrow'
        ? 'Графік на завтра ще не опубліковано (зазвичай з’являється після 18:00).'
        : 'Графік на сьогодні ще не опубліковано.'
    }</div>`;
  }
  const keys = sortGroupKeys(Object.keys(day.ranges));
  if (keys.length === 0) return '<div class="empty">Графік порожній.</div>';
  const cards = keys
    .map((g) =>
      groupCardHtml(
        g,
        day.ranges[g] ?? [],
        day.cancelled?.[g] ?? [],
        botUsername,
      ),
    )
    .join('\n');
  return `<div class="grid">${cards}</div>`;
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
    today: today ? { date: today.date, ranges: today.ranges } : null,
    tomorrow: tomorrow ? { date: tomorrow.date, ranges: tomorrow.ranges } : null,
  }).replace(/</g, '\\u003c');
  const updated = today?.updatedAt ? ` · оновлено ${esc(today.updatedAt)}` : '';
  const todayOff = today ? countOutputagesNow(today, minutesOf(nowHhmm)) : 0;
  const todayTotal = today ? Object.keys(today.ranges).length : 0;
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
  <h1>⚡ Світло Київ</h1>
  <nav>
    <a href="/">Графік</a>
    <a href="/map">Карта / адреса</a>
    <a href="${esc(channelUrl)}" target="_blank" rel="noopener">Канал</a>
    <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">Бот</a>
  </nav>
</header>
<main>
  <div class="meta">${today ? `Графік на ${esc(fmtDateHuman(today.date))}${updated}` : 'Графік на сьогодні ще не завантажено'}</div>
  <div class="summary">
    <span class="pill bad" id="sumOff">🔴 зараз без світла: ${todayOff}${todayTotal ? ` з ${todayTotal}` : ''}</span>
    <span class="pill ok" id="sumOn">🟢 зі світлом: ${todayTotal - todayOff}${todayTotal ? ` з ${todayTotal}` : ''}</span>
  </div>
  <div class="tabs">
    <button type="button" data-tab="today" class="active">Сьогодні</button>
    <button type="button" data-tab="tomorrow">Завтра</button>
  </div>
  <section class="day" data-day="today">${dayHtml(today, 'today', botUsername)}</section>
  <section class="day" data-day="tomorrow" hidden>${dayHtml(tomorrow, 'tomorrow', botUsername)}</section>
  <p class="hint">Час на шкалі — київський. Натисніть на номер групи, щоб відкрити бота з графіком вашої групи. Свою групу можна дізнатися за адресою на сторінці <a href="/map">Карта / адреса</a>.</p>
</main>
<footer>Світло Київ · дані Yasno/ДТЕК · <a href="https://t.me/${esc(botUsername)}" target="_blank" rel="noopener">@${esc(botUsername)}</a></footer>
<script>
const DATA = ${data};
const NOW = ${JSON.stringify(nowHhmm)};
function toMin(s){const p=s.split(':').map(Number);return (p[0]||0)*60+(p[1]||0);}
function nowMin(){return toMin(NOW);}
function isOff(ranges,m){return ranges.some(r=>m>=toMin(r.start)&&m<toMin(r.end));}
function applyDay(dayKey){
  const sec=document.querySelector('[data-day="'+dayKey+'"]');
  const day=DATA[dayKey];
  if(!sec||!day)return;
  const m=nowMin();
  let off=0,total=0;
  sec.querySelectorAll('.group').forEach(el=>{
    const g=el.dataset.group;
    const ranges=(day.ranges&&day.ranges[g])||[];
    const badge=el.querySelector('[data-badge]');
    const bar=el.querySelector('[data-bar]');
    const nowline=el.querySelector('[data-now]');
    const active=dayKey==='today';
    if(badge){badge.classList.remove('off','on');if(active){const o=isOff(ranges,m);badge.textContent=o?'🔴 немає світла':'🟢 світло є';badge.classList.add(o?'off':'on');}else{badge.textContent='завтра';}}
    if(nowline&&active){nowline.style.display=bar?'block':'none';nowline.style.left=(m/1440*100).toFixed(2)+'%';}
    if(active){total++;if(isOff(ranges,m))off++;}
  });
  if(dayKey==='today'){const so=document.getElementById('sumOff');const sn=document.getElementById('sumOn');if(so)so.textContent='🔴 зараз без світла: '+off+(total?' з '+total:'');if(sn)sn.textContent='🟢 зі світлом: '+(total-off)+(total?' з '+total:'');}
}
document.querySelectorAll('[data-tab]').forEach(btn=>btn.addEventListener('click',()=>{
  const t=btn.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b===btn));
  document.querySelectorAll('[data-day]').forEach(s=>{s.hidden=s.dataset.day!==t;});
}));
applyDay('today');
document.querySelectorAll('[data-day="tomorrow"] [data-badge]').forEach(b=>b.textContent='завтра');
</script>
</body>
</html>`;
}

function countOutputagesNow(day: DaySchedule, minute: number): number {
  let off = 0;
  for (const ranges of Object.values(day.ranges)) {
    const list = ranges ?? [];
    if (list.some((r) => minute >= minutesOf(r.start) && minute < minutesOf(r.end))) off++;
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
  <h1>⚡ Світло Київ</h1>
  <nav>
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
