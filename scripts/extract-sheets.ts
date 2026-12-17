// Витягнути маппінг: посилання на Google Sheets → текст анкорa/заголовок поруч.
import { readFileSync } from 'node:fs';
import * as cheerio from 'cheerio';

const html = readFileSync(
  '/home/samedy/.local/share/opencode/tool-output/tool_274dce916001RJ9buVFKNd6UlX',
  'utf-8',
);
const $ = cheerio.load(html);

$('a[href*="docs.google.com/spreadsheets"]').each((_i, el) => {
  const $a = $(el);
  const href = $a.attr('href') ?? '';
  const id = /\/d\/([A-Za-z0-9_-]+)/.exec(href)?.[1] ?? '?';
  const anchor = $a.text().trim().replace(/\s+/g, ' ');
  // йдемо вгору по DOM і беремо перший нетривіальний текст (заголовок/анкор)
  let prev = '';
  let cur: string | null = $a.parent()[0];
  while (cur && !prev) {
    const t = $(cur).text().trim().replace(/\s+/g, ' ');
    if (t && t.length < 200 && t !== anchor) prev = t;
    cur = cur.parent?.length ? cur.parent[0] : null;
  }
  console.log(`${id} | anchor="${anchor.slice(0, 80)}" | ctx="${prev.slice(0, 80)}"`);
});
