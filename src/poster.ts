// Етап 10 (ТЗ §11.3): «Оголошення для під'їзду» — публічна SSR-сторінка
// GET /poster/ з аркушем A4 та QR-кодом. Уся логика тут чиста (парсинг
// параметрів, QR-payload, рендер HTML) — тестується офлайн; express-роутери
// монтуються в src/server.ts.
//
// QR генерується сервером як SVG (пакет qrcode, корекція помилок M,
// чорний на прозорому) і кешується за payload'ом: унікальних payload'ів
// мало (12 черг + 'poster' + їх комбінації), а SVG дороге генерувати.

import QRCode from 'qrcode';
import { isQueueId, QUEUE_IDS, type QueueId } from './model/types.js';

/** Усі 12 черг (1.1…6.2) — порядок сітки чекбоксів на сторінці. */
const ALL_QUEUE_IDS = QUEUE_IDS as readonly QueueId[];

/** ТЗ §11.3: адреса в параметрі `a` — до 80 символів. */
export const ADDRESS_MAX = 80;

/** Екранування для вставки в HTML (адреса приходить з query string). */
export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Нормалізовані параметри сторінки постера. */
export type PosterParams = {
  /** Адреса будинку (обрізана до ADDRESS_MAX) або null. */
  address: string | null;
  /** Валідні черги без дублікатів, у порядку згадки. */
  queues: QueueId[];
};

/**
 * ТЗ §11.3: `?a=<адреса>&q=5.2&q=6.1` — `q` повторюваний. Приймає
 * URLSearchParams (express передає те саме в req.query; тут — суто
 * query-рядок, щоб функція була чистою і тестованою).
 */
export function normalizePosterParams(sp: URLSearchParams): PosterParams {
  const rawA = (sp.get('a') ?? '').trim();
  const address = rawA ? rawA.slice(0, ADDRESS_MAX) : null;

  const seen = new Set<QueueId>();
  const queues: QueueId[] = [];
  for (const value of sp.getAll('q')) {
    // Страхуємося і від масивів у query (?q=5.2&q=6.1 уже розкладено),
    // і від сміття на кшталт ?q=5.2,6.1 — розбиваємо по комі.
    for (const part of value.split(',')) {
      const q = part.trim();
      if (!isQueueId(q) || seen.has(q)) continue;
      seen.add(q);
      queues.push(q);
    }
  }
  return { address, queues };
}

/**
 * ТЗ §11.3 (QR-вміст): черги через дефіс (`start=5.2` або `start=5.2-6.1`);
 * для адреси без черг — `start=poster` (вітання + сітка черг, §5.1).
 */
export function qrStartPayload(queues: QueueId[]): string {
  return queues.length > 0 ? queues.join('-') : 'poster';
}

/** Посилання бота з deep-link payload'ом для QR-кода. */
export function qrDeepLink(botUsername: string, queues: QueueId[]): string {
  return `https://t.me/${botUsername}?start=${qrStartPayload(queues)}`;
}

/**
 * Публічний URL сторінки постера (ТЗ §11.3) для web_app-кнопок бота:
 * `${base}/poster/?a=…&q=5.2&q=6.1`. Черги — повторним `q`.
 */
export function posterPageUrl(base: string, address: string | null, queues: QueueId[]): string {
  const sp = new URLSearchParams();
  if (address) sp.set('a', address);
  for (const q of queues) sp.append('q', q);
  const qs = sp.toString();
  return `${base.replace(/\/$/, '')}/poster/${qs ? `?${qs}` : ''}`;
}

// ---------- кеш SVG ---------------------------------------------------------

const qrCache = new Map<string, string>();
const QR_CACHE_MAX = 500;

/**
 * SVG QR-кода (чорний на прозорому, корекція M — ТЗ §11.3). `margin: 2`
 * — модулі тишини достатньо для сканування; розмір на аркуші ~60×60 мм
 * задає CSS. Кеш обмежений, щоб не рости нескінченно.
 */
export async function getQrSvg(payload: string): Promise<string> {
  const cached = qrCache.get(payload);
  if (cached) return cached;
  const svg = await QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
  });
  if (qrCache.size >= QR_CACHE_MAX) qrCache.clear();
  qrCache.set(payload, svg);
  return svg;
}

// ---------- рендер сторінки -------------------------------------------------

export type PosterPageOptions = {
  /** Username бота без @ — для QR та «знайдіть бота вручну». */
  botUsername: string;
  /** Публичний хост сайту для футера (без протоки); порожньо — без посилання. */
  siteUrl?: string;
  address: string | null;
  queues: QueueId[];
  qrSvg: string;
};

/** Смужки для відривання: 8 у ряд (ТЗ §11.3); зайве обріже overflow:hidden. */
const STRIP_COUNT = 48;

/**
 * Повна HTML-сторінка постера (SSR, без JS для вмісту — ТЗ §11.3).
 * JS лише для інтерактиву: друк, beacon-метрика, масштабування на телефоні.
 * Тема Telegram не застосовується — «папір» із фіксованою світлою палетрою.
 */
export function renderPosterPage(opts: PosterPageOptions): string {
  const { botUsername, siteUrl, address, queues, qrSvg } = opts;
  const qList = queues.join(', ');
  const site = (siteUrl ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');

  // Блок будинку/черги (§11.3, п.2): з адресою — великі плашки черг;
  // без адреси — лише обіцянка бота.
  const houseBlock = address
    ? `<div class="house-address">Будинок: ${escapeHtml(address)}</div>
       <div class="house-sub">Наша черга відключень за графіком ЗОЕ</div>
       <div class="plates">${queues
         .map((q) => `<span class="plate">${escapeHtml(q)}</span>`)
         .join('')}</div>`
    : `<div class="house-sub house-sub--alone">Бот підкаже вашу чергу за адресою і стежитиме за графіком ЗОЕ</div>`;

  // «…змінить графік черги 5.2, 6.1», якщо черги задані (§11.3, п.3).
  const benefitQueue =
    queues.length > 0
      ? `🔔 Повідомлення, щойно ЗОЕ змінить графік черги ${escapeHtml(qList)}`
      : '🔔 Повідомлення, щойно ЗОЕ змінить графік вашої черги';

  // Смужки: @бот + другим рядком черги, якщо задані (§11.3, п.5).
  const stripQueueLine = queues.length > 0 ? `<span>черга ${escapeHtml(qList)}</span>` : '';
  const strips = Array.from(
    { length: STRIP_COUNT },
    () =>
      `<div class="strip"><span>@${escapeHtml(botUsername)}</span>${stripQueueLine}</div>`,
  ).join('');

  // Чекбокси черг 1.1…6.2 з поточним станом вибору.
  const checkboxes = ALL_QUEUE_IDS.map(
    (q) =>
      `<label class="qcheck"><input type="checkbox" name="q" value="${q}"${
        queues.includes(q) ? ' checked' : ''
      }><span>${q}</span></label>`,
  ).join('');

  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>Оголошення для під'їзду — графік відключень ЗОЕ</title>
<style>
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background: #e9ebee; color: #1f1f1f;
    font-family: 'Montserrat', -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }

  /* ----- верхня панель і форма: лише на екрані, не друкуються ----- */
  .topbar { max-width: 820px; margin: 0 auto; padding: 20px 16px 4px; }
  .topbar h1 { font-size: 22px; margin: 0 0 6px; }
  .topbar p { font-size: 14px; line-height: 1.45; color: #5b616e; margin: 0; }
  .controls { max-width: 820px; margin: 0 auto; padding: 14px 16px 22px; }
  .controls label.field { display: block; font-size: 14px; font-weight: 600; margin-bottom: 6px; }
  .controls input[name="a"] { width: 100%; max-width: 420px; padding: 10px 12px; font-size: 15px;
    border: 1px solid #c6cbd4; border-radius: 10px; background: #fff; }
  .q-caption { font-size: 13px; color: #5b616e; margin: 14px 0 8px; }
  .qchecks { display: flex; flex-wrap: wrap; gap: 6px; }
  .qcheck { position: relative; }
  .qcheck input { position: absolute; opacity: 0; inset: 0; cursor: pointer; }
  .qcheck span { display: inline-block; padding: 6px 12px; font-size: 14px; font-weight: 600;
    border: 1.5px solid #c6cbd4; border-radius: 10px; background: #fff; cursor: pointer; }
  .qcheck input:checked + span { border-color: #f6c945; background: #fdf3d7;
    box-shadow: 0 0 0 1px #f6c945 inset; }
  .btn-row { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
  .btn { padding: 10px 18px; font-size: 15px; font-weight: 600; border-radius: 12px;
    border: 1px solid #c6cbd4; background: #fff; cursor: pointer; }
  .btn--primary { background: #f6c945; border-color: #f6c945; }
  .hint { font-size: 12.5px; color: #8a8f9c; margin-top: 12px; }
  .hint a { color: #8a8f9c; }

  /* ----- аркуш A4 (ТЗ §11.3) ----- */
  .sheet-wrap { max-width: 820px; margin: 0 auto 40px; padding: 0 16px; overflow: hidden; }
  .sheet { width: 210mm; height: 297mm; overflow: hidden; background: #fff;
    box-shadow: 0 6px 28px rgba(0,0,0,.25); transform-origin: top left;
    display: flex; flex-direction: column; position: relative; }

  .poster-head { background: #141a38; color: #fff; padding: 16mm 16mm 12mm; }
  .kicker { color: #f6c945; font-size: 15px; font-weight: 700; letter-spacing: .4px;
    text-transform: uppercase; margin-bottom: 6mm; }
  .head-title { font-size: 34px; font-weight: 800; line-height: 1.15; }

  .house { padding: 10mm 16mm 6mm; text-align: center; }
  .house-address { font-size: 24px; font-weight: 700; }
  .house-sub { font-size: 15px; color: #5b616e; margin-top: 3mm; }
  .house-sub--alone { font-size: 18px; font-weight: 600; color: #1f1f1f; margin-top: 0; }
  .plates { margin-top: 6mm; display: flex; gap: 5mm; justify-content: center; flex-wrap: wrap; }
  .plate { display: inline-block; background: #f6c945; color: #141a38; font-size: 40px;
    font-weight: 800; padding: 3mm 8mm; border-radius: 6mm; }

  .main { padding: 6mm 16mm; display: flex; gap: 10mm; align-items: flex-start; flex: 1; }
  .qr { width: 60mm; height: 60mm; flex: 0 0 60mm; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .benefits { list-style: none; margin: 0; padding: 0; font-size: 15.5px; line-height: 1.45; }
  .benefits li { margin-bottom: 4.5mm; }
  .benefits li:last-child { color: #5b616e; }

  .poster-foot { border-top: 1px solid #d7dbe2; margin: 0 16mm; padding: 4mm 0;
    display: flex; justify-content: space-between; font-size: 11.5px; color: #8a8f9c; }

  .strips { padding: 4mm 16mm 8mm; display: grid; grid-template-columns: repeat(8, 1fr);
    gap: 2.5mm; }
  .strip { border: 1px dashed #9aa0ad; border-radius: 2mm; padding: 2.5mm 1mm;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 1mm; font-size: 8.5px; text-align: center; color: #1f1f1f; min-height: 14mm; }
  .strip span:first-child { font-weight: 700; }

  /* ----- друк (ТЗ §11.3): без тінь і панелей, саме A4 ----- */
  @page { size: A4; margin: 0; }
  @media print {
    html, body { background: #fff; }
    .topbar, .controls { display: none !important; }
    .sheet-wrap { max-width: none; margin: 0; padding: 0; }
    .sheet { box-shadow: none; transform: none !important; }
  }
</style>
</head>
<body>
<div class="topbar">
  <h1>🖨 Оголошення для під'їзду</h1>
  <p>Аркуш A4 з QR-кодом: сусіди сканують його телефоном і отримують сповіщення про
  світло саме для вашої черги. Роздрукуйте й повісьте біля входу чи ліфта.</p>
</div>

<form class="controls" method="get" action="">
  <label class="field" for="addr">Адреса будинку</label>
  <input id="addr" type="text" name="a" maxlength="${ADDRESS_MAX}"
    placeholder="Наприклад: Шевченка, 49" value="${address ? escapeHtml(address) : ''}">
  <div class="q-caption">Черга (можна кілька, якщо будинок у кількох):</div>
  <div class="qchecks">${checkboxes}</div>
  <div class="btn-row">
    <button class="btn btn--primary" type="submit">Оновити аркуш</button>
    <button class="btn" type="button" id="printBtn">🖨 Друкувати</button>
  </div>
  <div class="hint">Не знаєте черги? <a href="/cherha-za-adresoiu/">Знайдіть її за адресою.</a></div>
</form>

<div class="sheet-wrap" id="sheetWrap">
  <div class="sheet" id="sheet">
    <header class="poster-head">
      <div class="kicker">⚡ Світло в нашому будинку</div>
      <div class="head-title">Дізнавайтеся про відключення вчасно</div>
    </header>

    <section class="house">${houseBlock}</section>

    <section class="main">
      <div class="qr">${qrSvg}</div>
      <ul class="benefits">
        <li>Наведіть камеру телефона на QR-код</li>
        <li>${benefitQueue}</li>
        <li>⏰ Нагадування за 10–60 хвилин до відключення</li>
        <li>💡 Коли світло має повернутися</li>
        <li>📅 Графік на завтра, щойно його опублікують</li>
        <li>Безкоштовно, у Telegram. Або знайдіть бота вручну: @${escapeHtml(botUsername)}</li>
      </ul>
    </section>

    <footer class="poster-foot">
      <span>${site ? `Графік усіх черг: <a href="https://${escapeHtml(site)}">${escapeHtml(site)}</a>` : 'Графік усіх черг: checkenergy.zp.ua'}</span>
      <span>За даними ЗОЕ, оновлюється щохвилини</span>
    </footer>

    <section class="strips">${strips}</section>
  </div>
</div>

<script>
  // Метрика (ТЗ §11.3): один POST /api/hit/poster за відкриття — на клік
  // «Друкувати» або системний beforeprint; помилки ігноруються.
  (function () {
    var sent = false;
    var params = new URLSearchParams(location.search);
    function hit(via) {
      if (sent) return;
      sent = true;
      try {
        var body = JSON.stringify({
          a: params.get('a') || '',
          q: params.getAll('q').join(','),
          u: params.get('u') || '',
          via: via
        });
        navigator.sendBeacon('/api/hit/poster', new Blob([body], { type: 'application/json' }));
      } catch (e) { /* beacon — не критичний */ }
    }
    var btn = document.getElementById('printBtn');
    if (btn) btn.addEventListener('click', function () { hit('button'); });
    window.addEventListener('beforeprint', function () { hit('beforeprint'); });

    // Мобільний вигляд: аркуш масштабується по ширині екрана (§11.3).
    var sheet = document.getElementById('sheet');
    var wrap = document.getElementById('sheetWrap');
    function fit() {
      var k = Math.min(1, (document.documentElement.clientWidth - 32) / sheet.offsetWidth);
      sheet.style.transform = 'scale(' + k + ')';
      wrap.style.height = sheet.offsetHeight * k + 'px';
    }
    window.addEventListener('resize', fit);
    fit();
  })();
</script>
</body>
</html>
`;
}
