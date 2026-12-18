// Футер (ТЗ §11.1): «💛 Підтримати проєкт», джерело даних, дисклеймер
// §17.3 («не пов'язані із ЗОЕ») і перемикач UA · RU.

import type { Dict, Lang } from '../i18n';
import { hapticSelection } from '../tg';

type Props = {
  lang: Lang;
  onLang: (l: Lang) => void;
  supportUrl: string | null;
  d: Dict;
};

export default function Footer({ lang, onLang, supportUrl, d }: Props) {
  return (
    <footer className="footer">
      {supportUrl && (
        <a
          className="btn support"
          href={supportUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {d.support}
        </a>
      )}
      <div className="footer-note">{d.dataSource}</div>
      <div className="footer-note dim">{d.disclaimer}</div>
      <div className="lang-toggle" role="group" aria-label="UA · RU">
        <button
          type="button"
          className={lang === 'uk' ? 'lang active' : 'lang'}
          aria-pressed={lang === 'uk'}
          onClick={() => {
            hapticSelection();
            onLang('uk');
          }}
        >
          UA
        </button>
        <span className="lang-dot">·</span>
        <button
          type="button"
          className={lang === 'ru' ? 'lang active' : 'lang'}
          aria-pressed={lang === 'ru'}
          onClick={() => {
            hapticSelection();
            onLang('ru');
          }}
        >
          RU
        </button>
      </div>
    </footer>
  );
}
