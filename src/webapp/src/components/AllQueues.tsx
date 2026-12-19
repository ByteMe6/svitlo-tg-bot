// «Усі черги, сьогодні» (ТЗ §11.1): 12 смужок 24 год — жовте = світло,
// темне = відключення (як на циферблаті), біла лінія поточного часу.
// Клік по рядку — вибір черги (оновлює циферблат і список). Візуал як в
// оригіналі: дрібний сірий заголовок НАД карткою, лише код черги ліворуч,
// під смужками вісь 00/06/12/18/24.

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

const AXIS = ['00', '06', '12', '18', '24'];

export default function AllQueues({ sched, selected, onSelect, nowMin, d }: Props) {
  return (
    <section className="allqueues-section">
      <h2 className="section-title">{d.allQueuesTitle}</h2>
      <div className="card allqueues-card">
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
                <span className="strip-name">{q}</span>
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
              </button>
            );
          })}
          <div className="strip-axis" aria-hidden>
            {AXIS.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
