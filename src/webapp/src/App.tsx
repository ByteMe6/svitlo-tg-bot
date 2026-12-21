// Головний компонент мінізастосунка «Розклад» (ТЗ §11.1): стан даних
// (/api/me + графіки сьогодні/завтра), вкладки, чіпи черг, оновлення годинника,
// тема з Telegram. Оновлення графіка — кожні 60 с (API кешує 20 с).

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type MeResponse,
  type QueueId,
  type ScheduleResponse,
  type TimeRange,
} from './api';
import { getDict, type Lang } from './i18n';
import { initTelegram, onThemeChanged, telegramLang, hapticSelection } from './tg';
import { applyTheme } from './theme';
import { kyivMinuteOfDay, kyivDateStr } from './time';
import Dial from './components/Dial';
import IntervalList from './components/IntervalList';
import QueueChips, { ALL_QUEUES } from './components/QueueChips';
import DayTabs from './components/DayTabs';
import SubscriptionRow from './components/SubscriptionRow';
import AllQueues from './components/AllQueues';
import TomorrowEmpty from './components/TomorrowEmpty';
import Addresses from './components/Addresses';
import Footer from './components/Footer';

// Етап 9: «Карта» — важчий бандл (Leaflet+MapLibre), тому lazy + окремий чанк.
const MapView = lazy(() => import('./components/MapView'));

const LANG_KEY = 'svitlo-lang';
/** Інтервал фонового оновлення графіка, мс (API-кеш 20 с, не частішаємо). */
const SCHEDULE_REFRESH_MS = 60_000;
/** Інтервал оновлення «хвилини доби», мс. */
const CLOCK_REFRESH_MS = 30_000;

type Day = 'today' | 'tomorrow';
type Mode = 'mine' | 'all';

export default function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === 'ru' || saved === 'uk' ? saved : 'uk';
  });
  const [day, setDay] = useState<Day>('today');
  const [mode, setMode] = useState<Mode>('mine');
  const [queue, setQueue] = useState<QueueId | null>(null);
  const [todaySched, setTodaySched] = useState<ScheduleResponse | null>(null);
  const [tomorrowSched, setTomorrowSched] = useState<ScheduleResponse | null>(null);
  const [nowMin, setNowMin] = useState(() => kyivMinuteOfDay());
  const [error, setError] = useState<string | null>(null);
  const [, setThemeTick] = useState(0);
  const langRef = useRef(lang);
  langRef.current = lang;

  const d = useMemo(() => getDict(lang), [lang]);

  // --- ініціалізація Telegram + тема ---------------------------------------
  useEffect(() => {
    initTelegram();
    applyTheme();
    return onThemeChanged(() => {
      applyTheme();
      setThemeTick((t) => t + 1); // перерахунок кольорів дуг тощо
    });
  }, []);

  // --- мова: localStorage → initData → /api/me -------------------------------
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(LANG_KEY, l);
    setLangState(l);
  }, []);

  // --- завантаження /api/me ---------------------------------------------------
  const loadMe = useCallback(async (): Promise<void> => {
    const m = await api.me();
    setMe(m);
    // Мова: збережена → Telegram → ботова.
    const saved = localStorage.getItem(LANG_KEY);
    if (!saved) {
      const tgLang = telegramLang();
      const next: Lang = tgLang ?? m.lang ?? (langRef.current === 'ru' ? 'ru' : 'uk');
      setLangState(next);
    }
    setQueue((cur) => {
      if (cur) return cur;
      return m.queues[0] ?? ALL_QUEUES[0] ?? '1.1';
    });
  }, []);

  // --- графіки (сьогодні + завтра) ---------------------------------------------
  const loadSchedules = useCallback(async (): Promise<void> => {
    const [today, tomorrow] = await Promise.all([api.schedule('today'), api.schedule('tomorrow')]);
    setTodaySched(today);
    setTomorrowSched(tomorrow);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await loadMe();
        await loadSchedules();
        if (alive) setError(null);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof ApiError && e.status === 401 ? d.openInTelegram : d.loadError);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Годинник + фонове оновлення графіка.
  useEffect(() => {
    const clock = window.setInterval(() => setNowMin(kyivMinuteOfDay()), CLOCK_REFRESH_MS);
    const sched = window.setInterval(() => {
      void loadSchedules().catch(() => undefined);
    }, SCHEDULE_REFRESH_MS);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(sched);
    };
  }, [loadSchedules]);

  // --- дії ----------------------------------------------------------------------
  const onSelectQueue = useCallback((q: QueueId) => {
    hapticSelection();
    setQueue(q);
  }, []);

  const onMode = useCallback((m: Mode) => {
    hapticSelection();
    setMode(m);
    setQueue((cur) => {
      if (m === 'all') return cur ?? ALL_QUEUES[0] ?? '1.1';
      return cur; // у режимі «мої» лишаємо вибір, якщо черга своя
    });
  }, []);

  const onMutatedMe = useCallback(() => {
    void loadMe().catch(() => undefined);
  }, [loadMe]);

  const retry = useCallback(() => {
    setError(null);
    void (async () => {
      try {
        await loadMe();
        await loadSchedules();
      } catch {
        setError(d.loadError);
      }
    })();
  }, [loadMe, loadSchedules, d.loadError]);

  // --- похідні значення ----------------------------------------------------------
  const myQueues: QueueId[] = me?.queues ?? [];
  const sched = day === 'today' ? todaySched : tomorrowSched;
  const ranges: TimeRange[] = queue && sched ? (sched.queues[queue] ?? []) : [];
  const cancelledRanges: TimeRange[] = queue && sched ? (sched.cancelled?.[queue] ?? []) : [];
  const todayHadOutage = useMemo(
    () =>
      todaySched !== null &&
      Object.values(todaySched.queues).some((rs) => (rs?.length ?? 0) > 0),
    [todaySched],
  );
  const subscribed = queue !== null && (me?.settings.queues.includes(queue) ?? false);

  // Етап 9: окремий екран «Карта» (?screen=map або #map) — без основного
  // інтерфейсу, власний завантажений чанк і власні стани.
  const isMapScreen =
    new URLSearchParams(window.location.search).get('screen') === 'map' ||
    window.location.hash === '#map';
  if (isMapScreen) {
    return (
      <Suspense fallback={<div className="app loading-screen">{d.loading}</div>}>
        <MapView lang={lang} botUsername={me?.botUsername ?? null} />
      </Suspense>
    );
  }

  if (!me && !error) {
    return <div className="app loading-screen">{d.loading}</div>;
  }

  return (
    <div className="page">
      <header className="app-header">{d.appName}</header>
      <div className="app">
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="btn small" onClick={retry}>
            {d.retry}
          </button>
        </div>
      )}

      <QueueChips
        mode={mode}
        onMode={onMode}
        myQueues={myQueues}
        selected={queue}
        onSelect={onSelectQueue}
        d={d}
      />

      <DayTabs
        day={day}
        onDay={(dd) => {
          hapticSelection();
          setDay(dd);
        }}
        todayDate={todaySched?.date ?? kyivDateStr()}
        tomorrowDate={tomorrowSched?.date ?? null}
        d={d}
      />

      {sched && sched.date && queue ? (
        <>
          <Dial
            ranges={ranges}
            cancelledRanges={cancelledRanges}
            nowMin={nowMin}
            d={d}
            animateKey={`${day}:${queue}`}
          />
          <div className="updated-line">
            {sched.stale
              ? d.staleBanner(sched.updatedAt ?? '—')
              : sched.updatedAt
                ? d.updatedZoe(sched.updatedAt)
                : ''}
          </div>
          <IntervalList queue={queue} day={day} ranges={ranges} cancelledRanges={cancelledRanges} nowMin={nowMin} d={d} />
          {day === 'today' && (
            <SubscriptionRow
              queue={queue}
              subscribed={subscribed}
              onChanged={(queues) => {
                setMe((prev) => {
                  if (!prev) return prev;
                  const addrQ = prev.addresses
                    .map((a) => a.queue)
                    .filter((q): q is QueueId => q !== null);
                  return {
                    ...prev,
                    settings: { ...prev.settings, queues },
                    queues: Array.from(new Set([...queues, ...addrQ])),
                  };
                });
              }}
              d={d}
            />
          )}
        </>
      ) : day === 'tomorrow' ? (
        <TomorrowEmpty todayHadOutage={todayHadOutage} d={d} />
      ) : null}

      <Addresses
        addresses={me?.addresses ?? []}
        botUsername={me?.botUsername ?? null}
        onMutated={onMutatedMe}
        onError={(msg) => setError(msg)}
        d={d}
      />

      {mode === 'all' && day === 'today' && todaySched && todaySched.date && (
        <AllQueues
          sched={todaySched}
          selected={queue}
          onSelect={onSelectQueue}
          nowMin={nowMin}
          d={d}
        />
      )}

      <Footer
        lang={lang}
        onLang={setLang}
        supportUrl={me?.supportUrl ?? null}
        d={d}
      />
      </div>
    </div>
  );
}
