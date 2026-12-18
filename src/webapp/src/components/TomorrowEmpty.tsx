// «Завтра» без графіка (ТЗ §11.1, §14.3): три абзаци точного тексту.
// Гістограму частоті відключень додамо на етапі /api/stats (зараз
// показуємо лише текстову частину).

import type { Dict } from '../i18n';

type Props = {
  /** Чи були сьогодні відключення (базується на графіку сьогодні). */
  todayHadOutage: boolean;
  d: Dict;
};

export default function TomorrowEmpty({ todayHadOutage, d }: Props) {
  return (
    <section className="card tomorrow-empty">
      <p>{d.tomorrowNoneHead}</p>
      <p>{todayHadOutage ? d.tomorrowNoneOutage : d.tomorrowNoneLight}</p>
    </section>
  );
}
