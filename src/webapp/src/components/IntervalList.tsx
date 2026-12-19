// Список інтервалів відключень (ТЗ §11.1): `15:00 – 20:00` … праворуч
// `через 2 год 27 хв` / `минуло` / `зараз, ще …`. Порожній стан — зелена
// галочка + «Відключень за графіком … немає» (§14.3: це не помилка).
// Заголовок — дрібний сірий ПІДпис НАД карткою (як в оригінальному боті).

import type { TimeRange } from '../api';
import type { Dict } from '../i18n';
import { hhmmToMin, fmtDuration } from '../time';

type Props = {
  queue: string;
  day: 'today' | 'tomorrow';
  ranges: TimeRange[];
  cancelledRanges?: TimeRange[];
  nowMin: number;
  d: Dict;
};

export default function IntervalList({ queue, day, ranges, cancelledRanges = [], nowMin, d }: Props) {
  const title = day === 'today' ? d.queueToday(queue) : d.queueTomorrow(queue);
  // Об'єднуємо звичайні та скасовані інтервали в хронологічному порядку.
  const items = [
    ...ranges.map((r) => ({ ...r, cancelled: false })),
    ...cancelledRanges.map((r) => ({ ...r, cancelled: true })),
  ].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  return (
    <section className="intervals-section">
      <h2 className="section-title">{title}</h2>
      <div className="card intervals-card">
        {items.length === 0 ? (
          <div className="empty-state">
            <span className="check" aria-hidden>✅</span>
            <span>{d.noOutages(day === 'today' ? d.dayToday : d.dayTomorrow)}</span>
          </div>
        ) : (
          <ul className="intervals">
            {items.map((r, i) => {
              const s = hhmmToMin(r.start);
              const e = hhmmToMin(r.end);
              let label: string;
              let cls = 'interval';
              if (r.cancelled) {
                label = d.cancelled;
                cls = 'interval cancelled';
              } else {
                if (e <= nowMin) label = d.past;
                else if (s <= nowMin) label = d.nowStill(fmtDuration(e - nowMin, d));
                else label = d.inPrefix(fmtDuration(s - nowMin, d));
                if (s <= nowMin && nowMin < e) cls = 'interval active';
              }
              return (
                <li key={`${r.start}-${r.end}-${r.cancelled ? 'c' : 'r'}-${i}`} className={cls}>
                  <span className="interval-range">
                    {r.start} – {r.end}
                  </span>
                  <span className="interval-label">{label}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
