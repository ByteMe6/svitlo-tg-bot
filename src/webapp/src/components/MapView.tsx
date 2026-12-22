// Екран «Карта» — київська модель «за адресами» (задача 4.7, рішення
// замовника №3 задача 4): заміна ЗОЕ-мапи етапу 9 з 20 тис. маркерів.
//
// Потік: пошук вулиці (debounce 300 мс → /api/map/streets) → вибір вулиці →
// /api/map/houses (будинки + група + інтервали на сьогодні) → картка будинку
// зі статусом «зараз» і таймлайном доби. «▶ Програти день» лишено: анімує
// маркер часу по таймлайну обраного будинку.
//
// Тайлова мапа (Leaflet/MapLibre) прибрана: у київському режимі в нас немає
// координат будинків ДТЕК, а вимога — саме пошукова модель без масового
// рендеру. Лениво завантажується як і раніше (окремий чанк).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  BOT_USERNAME_FALLBACK,
  type MapHouseItem,
  type MapStreet,
  type TimeRange,
} from '../api';
import { getDict, type Lang } from '../i18n';
import { hapticSelection, hapticNotify, webApp } from '../tg';
import { hhmmToMin, minToHhmm, kyivMinuteOfDay } from '../time';

/** Швидкість програвання: крок 5 хв кожні 150 мс (як у ЗОЕ-мапи). */
const PLAY_TICK_MS = 150;
const PLAY_STEP = 5;
/** Debounce пошуку вулиць, мс (рішення №3: оптимізації). */
const SEARCH_DEBOUNCE_MS = 300;

/** Поділ запиту на вулицю та номер будинку: «Хрещатик 22», «Хрещатик, 22а». */
function splitHouseQuery(q: string): { street: string; house: string } {
  // Номер може містити кириличну літеру («22а») — будь-які не-розділювачі.
  const m = /^(.*?)[\s,]+(\d[^\s,;]*)$/.exec(q.trim());
  return { street: (m?.[1] ?? q).trim(), house: (m?.[2] ?? '').trim() };
}

/** Чи інтервал відключення містить хвилину ('24:00' → 1440). */
function outageAt(ranges: TimeRange[], minute: number): boolean {
  for (const r of ranges) {
    if (minute >= hhmmToMin(r.start) && minute < hhmmToMin(r.end)) return true;
  }
  return false;
}

/** Кінець поточного інтервалу відключення ('HH:MM') або null. */
function currentOutageEnd(ranges: TimeRange[], minute: number): string | null {
  for (const r of ranges) {
    if (minute >= hhmmToMin(r.start) && minute < hhmmToMin(r.end)) return r.end;
  }
  return null;
}

/** Наступний інтервал відключення після хвилини (для «🟢 світло є, далі…»). */
function nextOutage(ranges: TimeRange[], minute: number): TimeRange | null {
  for (const r of ranges) {
    if (hhmmToMin(r.start) > minute) return r;
  }
  return null;
}

type Props = { lang: Lang; botUsername: string | null };

export default function MapView({ lang, botUsername }: Props) {
  const d = useMemo(() => getDict(lang), [lang]);

  const [query, setQuery] = useState('');
  const [streets, setStreets] = useState<MapStreet[]>([]);
  const [streetsLoading, setStreetsLoading] = useState(false);
  const [streetsError, setStreetsError] = useState(false);

  const [street, setStreet] = useState<MapStreet | null>(null);
  const [houses, setHouses] = useState<MapHouseItem[]>([]);
  const [housesLoading, setHousesLoading] = useState(false);
  const [housesError, setHousesError] = useState(false);

  const [houseId, setHouseId] = useState<number | null>(null);
  const [viewMin, setViewMin] = useState<number | null>(null); // null = «зараз»
  const [playing, setPlaying] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');

  const seqRef = useRef(0); // захист від гонок debounce-запитів

  // --- пошук вулиць: debounce 300 мс → /api/map/streets -----------------------

  useEffect(() => {
    if (street) return; // вулиця обрана — підказки не потрібні
    const q = splitHouseQuery(query).street;
    if (q.length < 2) {
      setStreets([]);
      setStreetsError(false);
      setStreetsLoading(false);
      return;
    }
    setStreetsLoading(true);
    const t = window.setTimeout(() => {
      const seq = ++seqRef.current;
      api
        .mapStreets(q)
        .then((r) => {
          if (seq !== seqRef.current) return;
          setStreets(r.streets);
          setStreetsError(false);
        })
        .catch(() => {
          if (seq !== seqRef.current) return;
          setStreets([]);
          setStreetsError(true);
        })
        .finally(() => {
          if (seq === seqRef.current) setStreetsLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [query, street]);

  // --- завантаження будинків обраної вулиці -----------------------------------

  const loadHouses = useCallback(async (s: MapStreet, housePart: string): Promise<void> => {
    const seq = ++seqRef.current;
    setHousesLoading(true);
    setHousesError(false);
    try {
      const r = await api.mapHouses(s.id, housePart);
      if (seq !== seqRef.current) return;
      setHouses(r.houses);
    } catch (e) {
      if (seq !== seqRef.current) return;
      setHouses([]);
      setHousesError(true);
    } finally {
      if (seq === seqRef.current) setHousesLoading(false);
    }
  }, []);

  const pickStreet = useCallback(
    (s: MapStreet) => {
      hapticSelection();
      setStreet(s);
      setStreets([]);
      setHouseId(null);
      setViewMin(null);
      setPlaying(false);
      void loadHouses(s, splitHouseQuery(query).house);
    },
    [loadHouses, query],
  );

  const clearStreet = useCallback(() => {
    setStreet(null);
    setHouses([]);
    setHouseId(null);
    setQuery('');
    setViewMin(null);
    setPlaying(false);
  }, []);

  // --- програвання дня: рухомо «хвилину» по таймлайну ---------------------------

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setViewMin((cur) => {
        const base = cur ?? 0;
        return base + PLAY_STEP > 1440 ? 0 : base + PLAY_STEP;
      });
    }, PLAY_TICK_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  // --- похідні ------------------------------------------------------------------

  const selected = useMemo(
    () => houses.find((h) => h.id === houseId) ?? null,
    [houses, houseId],
  );
  const nowMin = kyivMinuteOfDay();
  const minute = viewMin ?? nowMin;

  const openWhy = useCallback((): void => {
    const user = botUsername ?? BOT_USERNAME_FALLBACK;
    const url = `https://t.me/${user}?start=why`;
    const tg = webApp();
    const openLink = (tg as { openTelegramLink?: (u: string) => void } | null)?.openTelegramLink;
    if (tg && openLink) openLink.call(tg, url);
    else window.open(url, '_blank', 'noopener');
  }, [botUsername]);

  // Скид стану збереження при зміні будинку.
  useEffect(() => {
    setSaveState('idle');
  }, [houseId]);

  const saveSelected = useCallback(async (): Promise<void> => {
    if (!street || !selected || saveState === 'busy') return;
    setSaveState('busy');
    try {
      await api.saveAddress({ street: street.name, house: selected.house, queue: selected.group });
      setSaveState('done');
      hapticNotify('success');
    } catch {
      setSaveState('error');
      hapticNotify('error');
    }
  }, [street, selected, saveState]);

  /** Статус-рядок будинку для хвилини (рішення №3: 🔴/🟢 + «графік: інтервали»). */
  const statusOf = useCallback(
    (h: MapHouseItem, min: number): { cls: 'out' | 'power'; text: string; hint: string } => {
      const end = currentOutageEnd(h.ranges, min);
      if (end !== null) {
        return { cls: 'out', text: `🔴 ${d.mapOutUntil(end)}`, hint: '' };
      }
      if (h.ranges.length > 0) {
        const next = nextOutage(h.ranges, min);
        return {
          cls: 'power',
          text: `🟢 ${d.lightIs}`,
          hint: next ? d.mapNextOutage(next.start, next.end) : d.mapIntervals,
        };
      }
      return { cls: 'power', text: `🟢 ${d.lightIs}`, hint: d.lightAllDay };
    },
    [d],
  );

  const back = useCallback((): void => {
    const url = new URL(window.location.href);
    url.searchParams.delete('screen');
    window.location.href = url.toString();
  }, []);

  // --- рендер --------------------------------------------------------------------

  const selStatus = selected ? statusOf(selected, minute) : null;

  return (
    <div className="map-screen map-kyiv">
      <div className="map-top">
        <button type="button" className="btn small map-back" onClick={back}>
          {d.mapBack}
        </button>
        <div className="map-search">
          <input
            type="search"
            value={query}
            placeholder={d.mapAddrSearch}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={d.mapAddrSearch}
          />
          {!street && streets.length > 0 && (
            <ul className="map-suggest">
              {streets.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => pickStreet(s)}>
                    {s.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!street && query.trim().length >= 2 && !streetsLoading && streets.length === 0 && (
            <div className="map-suggest empty">{streetsError ? d.mapDirError : d.mapNoStreets}</div>
          )}
        </div>
      </div>

      <div className="kyiv-body">
        {!street && query.trim().length < 2 && <div className="chips-hint">{d.mapAddrHint}</div>}

        {street && (
          <>
            <div className="chips-hint map-street-sel">
              <strong>{street.name}</strong>
              <button type="button" className="btn small" onClick={clearStreet} aria-label="✕">
                ✕
              </button>
            </div>

            {housesLoading && <div className="chips-hint">{d.loading}</div>}
            {!housesLoading && housesError && (
              <div className="error-banner" role="alert">
                <span>{d.mapDirError}</span>
                <button type="button" className="btn small" onClick={() => void loadHouses(street, splitHouseQuery(query).house)}>
                  {d.retry}
                </button>
              </div>
            )}
            {!housesLoading && !housesError && houses.length === 0 && (
              <div className="chips-hint">{d.mapNoHouses}</div>
            )}

            {/* Список будинків: група + статус «зараз» */}
            {houses.length > 0 && (
              <ul className="kyiv-houses">
                {houses.map((h) => {
                  const st = statusOf(h, nowMin);
                  return (
                    <li key={h.id}>
                      <button
                        type="button"
                        className={`kyiv-house${h.id === houseId ? ' active' : ''}`}
                        onClick={() => {
                          hapticSelection();
                          setHouseId(h.id);
                          setViewMin(null);
                          setPlaying(false);
                        }}
                      >
                        <span className="kyiv-house-name">
                          {street.name}, {h.house}
                        </span>
                        <span className="chip map-queue-chip">{d.mapGroup(h.group)}</span>
                        <span className={`map-status ${st.cls}`}>{st.text}</span>
                        {st.hint && <span className="kyiv-house-hint">{st.hint}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Картка обраного будинку: статус + таймлайн доби */}
            {selected && selStatus && (
              <div className="map-house-card" role="dialog" aria-label={selected.house}>
                <div className="map-house-head">
                  <strong>
                    {street.name}, {selected.house}
                  </strong>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => setHouseId(null)}
                    aria-label="✕"
                  >
                    ✕
                  </button>
                </div>
                <div className="map-house-row">
                  <span>{d.mapGroup(selected.group)}</span>
                  <span className={`map-status ${selStatus.cls}`}>{selStatus.text}</span>
                </div>
                {selStatus.hint && <div className="kyiv-house-hint">{selStatus.hint}</div>}

                {/* Таймлайн доби: інтервали відключень + маркер часу */}
                <div className="kyiv-timeline-wrap">
                  <div className="kyiv-timeline-title">{d.mapTimeline}</div>
                  <div className="kyiv-timeline" aria-label={d.mapTimeline}>
                    {selected.ranges.map((r, i) => {
                      const s = hhmmToMin(r.start);
                      const e = hhmmToMin(r.end);
                      return (
                        <i
                          key={i}
                          className="seg out"
                          style={{
                            left: `${(s / 1440) * 100}%`,
                            width: `${((e - s) / 1440) * 100}%`,
                          }}
                        />
                      );
                    })}
                    <i
                      className="seg now"
                      style={{ left: `${(Math.min(1440, Math.max(0, minute)) / 1440) * 100}%` }}
                    />
                  </div>
                  <div className="kyiv-timeline-scale" aria-hidden="true">
                    <span>00</span>
                    <span>06</span>
                    <span>12</span>
                    <span>18</span>
                    <span>24</span>
                  </div>
                  <div className="map-slider-label">{minToHhmm(minute)}</div>
                </div>

                <div className="map-house-hours">
                  {selected.ranges.length === 0 ? (
                    <span>{d.lightAllDay}</span>
                  ) : (
                    selected.ranges.map((r, i) => (
                      <span key={i}>{d.fromTo(r.start, r.end)}</span>
                    ))
                  )}
                </div>
                <div className="map-play-row">
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      hapticSelection();
                      setPlaying((p) => !p);
                      if (!playing && viewMin === null) setViewMin(0);
                    }}
                  >
                    {playing ? d.stopDay : d.playDay}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      hapticSelection();
                      setPlaying(false);
                      setViewMin(null);
                    }}
                  >
                    {d.nowBtn}
                  </button>
                </div>
                <div className="map-house-btns">
                  <button
                    type="button"
                    className="btn small"
                    disabled={saveState === 'busy'}
                    onClick={() => void saveSelected()}
                  >
                    {saveState === 'done' ? d.mapSaved : saveState === 'error' ? d.saveError : d.mapSaveAddr}
                  </button>
                  <button type="button" className="btn small" onClick={openWhy}>
                    {d.whyNoLight}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <p className="map-footer-note">{d.dataSource}</p>
        <p className="map-footer-note">{d.disclaimer}</p>
      </div>
    </div>
  );
}
