// Список інтервалів відключень (ТЗ §11.1): `15:00 – 20:00` … праворуч
// `через 2 год 27 хв` / `минуло` / `зараз, ще …`. Порожній стан — зелена
// галочка + «Відключень за графіком … немає» (§14.3: це не помилка).

import type { TimeRange } from '../api';
import type { Dict } from '../i18n';
import { hhmmToMin, fmtDuration } from '../time';

type Props = {
  queue: string;
  day: 'today' | 'tomorrow';
  ranges: TimeRange[];
  nowMin: number;
  d: Dict;
};

export default function IntervalList({ queue, day, ranges, nowMin, d }: Props) {
  const title = day === 'today' ? d.queueToday(queue) : d.queueTomorrow(queue);
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      {ranges.length === 0 ? (
        <div className="empty-state">
          <span className="check" aria-hidden>✅</span>
          <span>{d.noOutages(day === 'today' ? d.dayToday : d.dayTomorrow)}</span>
        </div>
      ) : (
        <ul className="intervals">
          {ranges.map((r, i) => {
            const s = hhmmToMin(r.start);
            const e = hhmmToMin(r.end);
            let label: string;
            if (e <= nowMin) label = d.past;
            else if (s <= nowMin) label = d.nowStill(fmtDuration(e - nowMin, d));
            else label = d.inPrefix(fmtDuration(s - nowMin, d));
            const active = s <= nowMin && nowMin < e;
            return (
              <li key={`${r.start}-${r.end}-${i}`} className={active ? 'interval active' : 'interval'}>
                <span className="interval-range">
                  {r.start} – {r.end}
                </span>
                <span className="interval-label">{label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
