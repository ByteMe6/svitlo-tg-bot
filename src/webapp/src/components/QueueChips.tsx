// Горизонтальні чіпи черг (ТЗ §11.1): спочатку «мої» черги, далі перемикач
// режимів «Лише мої» / «Усі черги». У режимі «Усі черги» — усі 12 чіпів
// 1.1…6.2. Візуал як в оригіналі: активний чіп — світла пігулка з темним
// текстом, перемикач — акцентний текст без рамки.

import type { QueueId } from '../api';
import type { Dict } from '../i18n';

export const ALL_QUEUES: QueueId[] = [
  '1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
];

type Props = {
  mode: 'mine' | 'all';
  onMode: (m: 'mine' | 'all') => void;
  myQueues: QueueId[];
  selected: QueueId | null;
  onSelect: (q: QueueId) => void;
  d: Dict;
};

export default function QueueChips({ mode, onMode, myQueues, selected, onSelect, d }: Props) {
  const list = mode === 'all' ? ALL_QUEUES : myQueues;
  return (
    <div className="chips-row" role="tablist" aria-label={d.allQueues}>
      {list.map((q) => (
        <button
          key={q}
          type="button"
          className={q === selected ? 'chip active' : 'chip'}
          aria-pressed={q === selected}
          onClick={() => onSelect(q)}
        >
          {q}
        </button>
      ))}
      {mode === 'mine' && myQueues.length === 0 && (
        <span className="chips-hint">{d.noMineHint}</span>
      )}
      <button
        type="button"
        className="chip-link"
        aria-pressed={mode === 'all'}
        onClick={() => onMode(mode === 'mine' ? 'all' : 'mine')}
      >
        {mode === 'mine' ? d.allQueues : d.onlyMine}
      </button>
    </div>
  );
}
