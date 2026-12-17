// Live-смоук етапу 2: реальні джерела → ланцюг → перший валідний графік.
import { dateKyiv } from '../src/core/time.js';
import { pollOnce } from '../src/core/chain.js';
import { buildSources } from '../src/sources/index.js';

const sources = buildSources(process.env.SOURCES ?? '');
const today = dateKyiv();
const result = await pollOnce(sources, { timeoutMs: 15_000, today });

if (!result) {
  console.error('СМОУК ПРОВАЛЕНО: усі джерела недоступні');
  process.exit(1);
}

console.log(`Переможець: ${result.source}, сьогодні ${today}`);
for (const s of result.schedules) {
  const queues = Object.keys(s.ranges).sort();
  const total = queues.reduce((n, q) => n + (s.ranges[q as keyof typeof s.ranges]?.length ?? 0), 0);
  console.log(
    `  ${s.date}: черг=${queues.length}, інтервалів=${total}, updatedAt=${s.updatedAt ?? '—'}`,
  );
  const q52 = s.ranges['5.2'];
  if (q52) console.log(`    5.2: ${q52.map((r) => `${r.start}–${r.end}`).join(', ')}`);
}
