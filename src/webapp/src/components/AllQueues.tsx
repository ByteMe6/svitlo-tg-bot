// «Усі черги, сьогодні» (ТЗ §11.1): 12 смужок 24 год — жовте = світло,
// темне = відключення (як на циферблаті), біла лінія поточного часу.
// Клік по рядку — вибір черги (оновлює циферблат і список).

import type { QueueId, ScheduleResponse, TimeRange } from '../api';
import type { Dict } from '../i18n';
import { hhmmToMin } from '../time';
import { ALL_QUEUES } from './QueueChips';

type Props = {
  sched: ScheduleResponse;
  selected: QueueId | null;
  onSelect: (q: QueueId) => void;
  nowMin: number;
  d: Dict;
};

export default function AllQueues({ sched, selected, onSelect, nowMin, d }: Props) {
  return (
    <section className="card">
      <h2 className="card-title">{d.allQueuesTitle}</h2>
      <div className="strips">
        {ALL_QUEUES.map((q) => {
          const ranges: TimeRange[] = sched.queues[q] ?? [];
          return (
            <button
              key={q}
              type="button"
              className={q === selected ? 'strip-row active' : 'strip-row'}
              onClick={() => onSelect(q)}
            >
              <span className="strip-name">Черга {q}</span>
              <span className="strip-track" aria-hidden>
                <span className="strip-light" />
                {ranges.map((r, i) => {
                  const left = (hhmmToMin(r.start) / 1440) * 100;
                  const width = ((hhmmToMin(r.end) - hhmmToMin(r.start)) / 1440) * 100;
                  return (
                    <span
                      key={i}
                      className="strip-dark"
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  );
                })}
                <span className="strip-now" style={{ left: `${(nowMin / 1440) * 100}%` }} />
              </span>
              <span className="strip-ranges">
                {ranges.length === 0
                  ? d.allLight
                  : ranges.map((r) => `${r.start}–${r.end}`).join(', ')}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
