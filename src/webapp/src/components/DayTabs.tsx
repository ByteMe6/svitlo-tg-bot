// Вкладки днів (ТЗ §11.1): «Сьогодні 14 грудня» / «Завтра 15 грудня»
// або «Завтра графіка ще немає» (§14.3 — відсутність графіка не помилка).

import type { Dict } from '../i18n';
import { dayLabel } from '../time';

type Props = {
  day: 'today' | 'tomorrow';
  onDay: (d: 'today' | 'tomorrow') => void;
  todayDate: string | null; // 'YYYY-MM-DD'
  tomorrowDate: string | null;
  d: Dict;
};

export default function DayTabs({ day, onDay, todayDate, tomorrowDate, d }: Props) {
  return (
    <div className="day-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={day === 'today'}
        className={day === 'today' ? 'day-tab active' : 'day-tab'}
        onClick={() => onDay('today')}
      >
        {d.today}
        {todayDate && <span className="day-date"> {dayLabel(todayDate, d)}</span>}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={day === 'tomorrow'}
        className={day === 'tomorrow' ? 'day-tab active' : 'day-tab'}
        onClick={() => onDay('tomorrow')}
      >
        {tomorrowDate ? (
          <>
            {d.tomorrow}
            <span className="day-date"> {dayLabel(tomorrowDate, d)}</span>
          </>
        ) : (
          d.tomorrowNoSchedule
        )}
      </button>
    </div>
  );
}
