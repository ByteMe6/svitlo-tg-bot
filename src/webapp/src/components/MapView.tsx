// Екран «Карта» (ТЗ §11.2): Leaflet + тайли OpenFreeMap (MapLibre GL як шар),
// чіпи черг, таймлайн дня («Програти день»), картка будинку, лічильники.
//
// Відхилення від ТЗ (документовано в HANDOFF.md):
//  - 🟠 «частково», 🟣 аварії та 🔵 ремонти не рахуються — джерела масових
//    подій ЗОЕ немає; легенда показує лише ті кольори, що рендеряться;
//  - чекбокс «будинки поза списками ЗОЕ» відкладено (таблиця osm_building
//    уже є в міграції 4, заповнюється окремим скриптом).

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import maplibreGL from '@maplibre/maplibre-gl-leaflet';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  BOT_USERNAME_FALLBACK,
  type MapDataResponse,
  type MapHouse,
  type QueueId,
  type ScheduleResponse,
  type TimeRange,
} from '../api';
import { getDict, type Lang } from '../i18n';
import { isLightTheme, hapticSelection, hapticNotify, webApp, onThemeChanged } from '../tg';
import { hhmmToMin, minToHhmm, kyivMinuteOfDay } from '../time';
import { ALL_QUEUES } from './QueueChips';

// --- палітри (фіксовані, як --light-arc у §11.4) ----------------------------------------------

/** Статусні кольори маркерів: 🔴 немає світла / 🟡 є світло. */
const COLOR_OUT = '#e53935';
const COLOR_POWER = '#FFC23D';

/** 12 кольорів черг для шару «🎨 Черги» — розрізнені відтінки. */
const QUEUE_COLORS: Record<QueueId, string> = {
  '1.1': '#d81b60',
  '1.2': '#8e24aa',
  '2.1': '#5e35b1',
  '2.2': '#3949ab',
  '3.1': '#1e88e5',
  '3.2': '#039be5',
  '4.1': '#00acc1',
  '4.2': '#00897b',
  '5.1': '#43a047',
  '5.2': '#c0ca33',
  '6.1': '#fdd835',
  '6.2': '#fb8c00',
};

/** Центр/zoom Запоріжжя (ТЗ §11.2: стартовий zoom ~11). */
const CENTER: [number, number] = [47.838, 35.139];
const ZOOM = 11;

/** Слайдер часу: 0…1410 хв, крок 5 (ТЗ §11.2). */
const SLIDER_MIN = 0;
const SLIDER_MAX = 1410;
const SLIDER_STEP = 5;
/** Швидкість програвання: крок каждые 150 мс. */
const PLAY_TICK_MS = 150;

/** Стан черги для хвилини: true — відключення (інтервал містить хвилину). */
function outageAt(ranges: TimeRange[], minute: number): boolean {
  for (const r of ranges) {
    const s = hhmmToMin(r.start);
    const e = hhmmToMin(r.end); // '24:00' → 1440 (§14.4)
    if (minute >= s && minute < e) return true;
  }
  return false;
}

/** 12 прапорців «відключена» для хвилини за інтервалами черг. */
function outageFlags(ranges: Partial<Record<QueueId, TimeRange[]>>, minute: number): boolean[] {
  return ALL_QUEUES.map((q) => outageAt(ranges[q] ?? [], minute));
}

/**
 * URL стилю за темою (§11.2 «dark/light за темою»): якщо сервер віддав
 * темний стиль OpenFreeMap — у світлій темі міняємо на positron; власний
 * URL (не OpenFreeMap) лишаємо як є.
 */
function styleForTheme(url: string | null, light: boolean): string | null {
  if (!url) return null;
  if (!light) return url;
  return url.replace(/\/styles\/[^/?#]+\/?$/, '/styles/positron');
}

type Props = { lang: Lang; botUsername: string | null };

export default function MapView({ lang, botUsername }: Props) {
  const d = useMemo(() => getDict(lang), [lang]);

  const [data, setData] = useState<MapDataResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tomorrow, setTomorrow] = useState<ScheduleResponse | null>(null);

  const [selectedQueue, setSelectedQueue] = useState<QueueId | 'all'>('all');
  const [layer, setLayer] = useState<'lights' | 'queues'>('lights');
  const [day, setDay] = useState<'today' | 'tomorrow'>('today');
  const [minute, setMinute] = useState<number | null>(null); // null = «зараз»
  const [playing, setPlaying] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [query, setQuery] = useState('');
  const [streetSel, setStreetSel] = useState<number | null>(null);
  const [houseSel, setHouseSel] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');

  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const mlRef = useRef<ReturnType<typeof maplibreGL> | null>(null);
  const markersRef = useRef<Map<number, L.CircleMarker>>(new Map());
  const colorRef = useRef<(string | null)[]>([]);
  const geoMarkerRef = useRef<L.CircleMarker | null>(null);

  // --- завантаження даних -------------------------------------------------------------------

  const load = useCallback(async (): Promise<void> => {
    setLoadError(null);
    try {
      const [m, tm] = await Promise.all([api.mapData(), api.schedule('tomorrow').catch(() => null)]);
      setData(m);
      setTomorrow(tm);
      colorRef.current = new Array(m.houses.length).fill(null);
    } catch (e) {
      setLoadError(e instanceof ApiError && e.status === 401 ? d.openInTelegram : d.mapLoadError);
    }
  }, [d.mapLoadError, d.openInTelegram]);

  useEffect(() => {
    void load();
  }, [load]);

  // --- створення мапи (після перших даних: потрібен стиль) -----------------------------------

  const styleUrl = styleForTheme(data?.mapStyleUrl ?? null, isLightTheme());
  const hasStyle = styleUrl !== null;

  // Мапа створюється один раз (щойно зʼявився стиль); при зміні теми — лише
  // setStyle нижче, бо перестворення вбило б усі маркери.
  useEffect(() => {
    if (!mapEl.current || !hasStyle || mapRef.current) return;
    // Worker MapLibre — окремим ассетом (Vite ?url), інакше new URL(...) у
    // збірнику вкаже на неіснуючий файл.
    maplibregl.setWorkerUrl(workerUrl);
    const map = L.map(mapEl.current, {
      center: CENTER,
      zoom: ZOOM,
      renderer: L.canvas({ padding: 0.4 }),
      attributionControl: false,
    });
    const ml = maplibreGL({
      style: styleUrl ?? '',
      interactive: false, // клієнту достатньо подій Leaflet-шару
    });
    ml.addTo(map);
    mapRef.current = map;
    mlRef.current = ml;
    return () => {
      for (const m of markersRef.current.values()) map.removeLayer(m);
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
      mlRef.current = null;
    };
  }, [hasStyle]);

  // Тема змінилась → перемикати стиль tile-шара (§11.2 dark/light).
  useEffect(() => {
    return onThemeChanged(() => {
      const ml = mlRef.current;
      const next = styleForTheme(data?.mapStyleUrl ?? null, isLightTheme());
      if (ml && next) ml.getMaplibreMap().setStyle(next);
    });
  }, [data?.mapStyleUrl]);

  // --- «зараз»: хвилина доби (серверна з /map/data, інакше локальна) --------------------------

  const nowMin = minute ?? data?.minute ?? kyivMinuteOfDay();

  // Інтервали обраного дня: сьогодні — із /map/data, завтра — з /api/schedule.
  const ranges = day === 'today' ? (data?.queues ?? {}) : (tomorrow?.queues ?? {});
  const tomorrowEmpty = day === 'tomorrow' && tomorrow !== null && !tomorrow.date;

  // Програвання дня: крок 5 хв, петля на межі слайдера.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setMinute((cur) => {
        const base = cur ?? SLIDER_MIN;
        return base + SLIDER_STEP > SLIDER_MAX ? SLIDER_MIN : base + SLIDER_STEP;
      });
    }, PLAY_TICK_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  // --- маркери: диф-рендер (~20 тис. CircleMarker на canvas-рендері) ---------------------------

  const houses: MapHouse[] = data?.houses ?? [];

  useEffect(() => {
    const map = mapRef.current;
    if (!map || houses.length === 0) return;
    const flags = outageFlags(ranges, nowMin);
    const streets = data?.streets ?? [];
    const markers = markersRef.current;
    const colors = colorRef.current;

    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      if (!h) continue;
      const [sIdx, , lat, lng, qIdx] = h;
      const visible =
        (selectedQueue === 'all' || ALL_QUEUES[qIdx] === selectedQueue) &&
        (streetSel === null || sIdx === streetSel);
      const color =
        layer === 'queues'
          ? (QUEUE_COLORS[ALL_QUEUES[qIdx] ?? '1.1'] ?? COLOR_POWER)
          : flags[qIdx]
            ? COLOR_OUT
            : COLOR_POWER;

      const existing = markers.get(i);
      if (!visible) {
        if (existing) {
          map.removeLayer(existing);
          markers.delete(i);
          colors[i] = null;
        }
        continue;
      }
      if (!existing) {
        const mk = L.circleMarker([lat, lng], {
          radius: layer === 'queues' ? 3 : 3.5,
          weight: 0.8,
          color,
          fillColor: color,
          fillOpacity: 0.85,
        });
        mk.on('click', () => {
          hapticSelection();
          setHouseSel(i);
          setSheetOpen(true);
        });
        mk.addTo(map);
        markers.set(i, mk);
        colors[i] = color;
      } else if (colors[i] !== color) {
        // Змінюється лише колір (рух слайдера) — setStyle замість перестворення.
        existing.setStyle({ color, fillColor: color });
        colors[i] = color;
      }
    }
  }, [houses, data?.streets, ranges, nowMin, selectedQueue, streetSel, layer]);

  // --- похідні: лічильники, вимкнені черги, пошук ----------------------------------------------

  const countsByQueue = useMemo(() => {
    const m = new Map<QueueId, number>();
    for (const h of houses) {
      const q = ALL_QUEUES[h[4]];
      if (q) m.set(q, (m.get(q) ?? 0) + 1);
    }
    return m;
  }, [houses]);

  const { outCount, powerCount, outQueues } = useMemo(() => {
    const flags = outageFlags(ranges, nowMin);
    let out = 0;
    let power = 0;
    const outQ: QueueId[] = [];
    ALL_QUEUES.forEach((q, i) => {
      const n = countsByQueue.get(q) ?? 0;
      if (n === 0) return;
      if (flags[i]) {
        out += n;
        outQ.push(q);
      } else {
        power += n;
      }
    });
    return { outCount: out, powerCount: power, outQueues: outQ };
  }, [ranges, nowMin, countsByQueue]);

  const searchMatches = useMemo(() => {
    const streets = data?.streets ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const res: number[] = [];
    streets.forEach((s, i) => {
      if (res.length < 10 && s.toLowerCase().includes(q)) res.push(i);
    });
    return res;
  }, [query, data?.streets]);

  // --- дії --------------------------------------------------------------------------------------------

  const pickStreet = useCallback(
    (idx: number): void => {
      hapticSelection();
      setStreetSel(idx);
      setQuery('');
      const map = mapRef.current;
      if (!map) return;
      const pts: [number, number][] = [];
      for (const h of houses) if (h[0] === idx) pts.push([h[2], h[3]]);
      if (pts.length > 0) {
        map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 16 });
      }
    },
    [houses],
  );

  const clearStreet = useCallback((): void => {
    setStreetSel(null);
    mapRef.current?.setView(CENTER, ZOOM);
  }, []);

  const geolocate = useCallback((): void => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const map = mapRef.current;
        if (!map) return;
        const at: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        if (geoMarkerRef.current) map.removeLayer(geoMarkerRef.current);
        geoMarkerRef.current = L.circleMarker(at, {
          radius: 6,
          color: '#2aabee',
          fillColor: '#2aabee',
          fillOpacity: 0.9,
        }).addTo(map);
        map.setView(at, 14);
      },
      () => undefined, // відмова у дозволі — мовчу (ТЗ: «якщо дозволено»)
      { timeout: 8000 },
    );
  }, []);

  const selected = houseSel !== null ? houses[houseSel] : null;
  const selectedQueueId: QueueId | null = selected ? (ALL_QUEUES[selected[4]] ?? null) : null;
  const selectedStreet = selected && data ? (data.streets[selected[0]] ?? '') : '';
  const selectedOut = selectedQueueId ? outageAt(ranges[selectedQueueId] ?? [], nowMin) : false;

  // Скид стану збереження при зміні вибору будинку.
  useEffect(() => {
    setSaveState('idle');
  }, [houseSel]);

  const saveSelected = useCallback(async (): Promise<void> => {
    if (!selectedQueueId || saveState === 'busy') return;
    setSaveState('busy');
    try {
      await api.saveAddress({ street: selectedStreet, house: selected?.[1] ?? '' });
      setSaveState('done');
      hapticNotify('success');
    } catch {
      setSaveState('error');
      hapticNotify('error');
    }
  }, [selectedQueueId, selectedStreet, selected, saveState]);

  const whyLink = useCallback((): string => {
    const user = botUsername ?? BOT_USERNAME_FALLBACK;
    return `https://t.me/${user}?start=why`;
  }, [botUsername]);

  const openWhy = useCallback((): void => {
    const tg = webApp();
    const url = whyLink();
    const openLink = (tg as { openTelegramLink?: (u: string) => void } | null)?.openTelegramLink;
    if (tg && openLink) {
      openLink.call(tg, url);
      return;
    }
    window.open(url, '_blank', 'noopener');
  }, [whyLink]);

  // --- рендер ---------------------------------------------------------------------------------

  if (loadError) {
    return (
      <div className="app loading-screen">
        <p>{loadError}</p>
        <button type="button" className="btn small" onClick={() => void load()}>
          {d.retry}
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="app loading-screen">{d.loading}</div>;
  }

  const updatedLine = data.stale
    ? d.staleBanner(data.updatedAt ?? '—')
    : d.mapToday(minToHhmm(nowMin), data.updatedAt ?? '');

  return (
    <div className={`map-screen${fullscreen ? ' map-fullscreen' : ''}`}>
      <div className="map-canvas" ref={mapEl} />

      {/* Верхня панель: назад + пошук */}
      <div className="map-top">
        <button
          type="button"
          className="btn small map-back"
          onClick={() => {
            const url = new URL(window.location.href);
            url.searchParams.delete('screen');
            window.location.href = url.toString();
          }}
        >
          {d.mapBack}
        </button>
        <div className="map-search">
          <input
            type="search"
            value={query}
            placeholder={d.mapSearchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={d.mapSearchPlaceholder}
          />
          {searchMatches.length > 0 && (
            <ul className="map-suggest">
              {searchMatches.map((i) => (
                <li key={i}>
                  <button type="button" onClick={() => pickStreet(i)}>
                    {data.streets[i]}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() !== '' && searchMatches.length === 0 && (
            <div className="map-suggest empty">{d.mapNoResults}</div>
          )}
        </div>
      </div>

      {/* Кнопки мапи: весь екран + геолокація */}
      <div className="map-actions">
        <button
          type="button"
          className="btn small"
          title={d.mapFullscreen}
          aria-label={d.mapFullscreen}
          onClick={() => {
            hapticSelection();
            setFullscreen((f) => !f);
          }}
        >
          {fullscreen ? '🗺' : '⛶'}
        </button>
        <button
          type="button"
          className="btn small"
          title={d.mapGeolocate}
          aria-label={d.mapGeolocate}
          onClick={geolocate}
        >
          📍
        </button>
      </div>

      {/* Чіпи черг */}
      <div className="map-chips chips-row" role="tablist" aria-label={d.allQueues}>
        <button
          type="button"
          className={`chip${selectedQueue === 'all' ? ' active' : ''}`}
          onClick={() => {
            hapticSelection();
            setSelectedQueue('all');
          }}
        >
          {d.allQueues}
        </button>
        {ALL_QUEUES.map((q) => (
          <button
            key={q}
            type="button"
            className={`chip map-queue-chip${selectedQueue === q ? ' active' : ''}`}
            style={selectedQueue === q ? { background: QUEUE_COLORS[q], borderColor: QUEUE_COLORS[q] } : undefined}
            onClick={() => {
              hapticSelection();
              setSelectedQueue(q);
            }}
          >
            {q}
          </button>
        ))}
      </div>
      {selectedQueue === '2.1' && <div className="chips-hint">{d.queue21Hint}</div>}
      {streetSel !== null && (
        <div className="chips-hint map-street-sel">
          {data.streets[streetSel]}
          <button type="button" className="btn small" onClick={clearStreet}>
            ✕
          </button>
        </div>
      )}

      {/* Картка будинку */}
      {selected && selectedQueueId && (
        <div className="map-house-card" role="dialog" aria-label={selectedStreet}>
          <div className="map-house-head">
            <strong>
              {selectedStreet}, {selected[1]}
            </strong>
            <button type="button" className="btn small" onClick={() => setHouseSel(null)} aria-label="✕">
              ✕
            </button>
          </div>
          <div className="map-house-row">
            <span>{d.queueSuffix(selectedQueueId)}</span>
            <span className={selectedOut ? 'map-status out' : 'map-status power'}>
              {selectedOut ? d.noLight : d.lightIs}
            </span>
          </div>
          <div className="map-house-hours">
            {(ranges[selectedQueueId] ?? []).length === 0 ? (
              <span>{d.lightAllDay}</span>
            ) : (
              (ranges[selectedQueueId] ?? []).map((r, i) => (
                <span key={i}>{d.fromTo(r.start, r.end)}</span>
              ))
            )}
          </div>
          <div className="map-house-btns">
            <button type="button" className="btn small" disabled={saveState === 'busy'} onClick={() => void saveSelected()}>
              {saveState === 'done' ? d.mapSaved : saveState === 'error' ? d.saveError : d.mapSaveAddr}
            </button>
            <button type="button" className="btn small" onClick={openWhy}>
              {d.whyNoLight}
            </button>
          </div>
        </div>
      )}

      {/* Нижня панель (bottom sheet) */}
      <div className={`map-sheet${sheetOpen ? '' : ' collapsed'}`}>
        <button
          type="button"
          className="map-sheet-handle"
          onClick={() => setSheetOpen((o) => !o)}
          aria-expanded={sheetOpen}
          aria-label={d.mapTitle}
        >
          {sheetOpen ? '▾' : '▴'}
        </button>
        <div className="map-sheet-body">
          <h2 className="map-sheet-title">{d.mapTitle}</h2>
          <div className="updated-line">{data.date ? updatedLine : d.mapNoSchedule}</div>
          <div className="map-counters">
            <span>🔴 {outCount.toLocaleString(lang === 'ru' ? 'ru-RU' : 'uk-UA')}</span>
            <span>🟡 {powerCount.toLocaleString(lang === 'ru' ? 'ru-RU' : 'uk-UA')}</span>
          </div>
          {outQueues.length > 0 && <div className="map-out-queues">{d.outQueues(outQueues.join(', '))}</div>}

          {/* Легенда: лише ті стани, що рендеряться (відхилення ТЗ — див. шапку) */}
          <div className="map-legend">
            <span>
              <i className="dot power" /> {d.legendPower}
            </span>
            <span>
              <i className="dot out" /> {d.legendOut}
            </span>
          </div>

          {/* Керування часом */}
          <div className="map-time">
            <div className="day-tabs">
              <button
                type="button"
                className={`day-tab${day === 'today' ? ' active' : ''}`}
                onClick={() => {
                  hapticSelection();
                  setDay('today');
                }}
              >
                {d.today}
              </button>
              <button
                type="button"
                className={`day-tab${day === 'tomorrow' ? ' active' : ''}`}
                disabled={!tomorrow?.date}
                onClick={() => {
                  hapticSelection();
                  setDay('tomorrow');
                }}
              >
                {d.tomorrow}
              </button>
            </div>
            <div className="map-slider-row">
              <input
                type="range"
                min={SLIDER_MIN}
                max={SLIDER_MAX}
                step={SLIDER_STEP}
                value={nowMin > SLIDER_MAX ? SLIDER_MAX : nowMin}
                onChange={(e) => {
                  setPlaying(false);
                  setMinute(Number(e.target.value));
                }}
                aria-label="Час"
              />
              <span className="map-slider-label">{minToHhmm(nowMin)}</span>
            </div>
            <div className="map-play-row">
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  hapticSelection();
                  setPlaying((p) => !p);
                  if (!playing && minute === null) setMinute(SLIDER_MIN);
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
                  setMinute(null);
                }}
              >
                {d.nowBtn}
              </button>
            </div>
          </div>

          {/* Шар: 💡 Світло / 🎨 Черги */}
          <div className="map-layers">
            <button
              type="button"
              className={`chip${layer === 'lights' ? ' active' : ''}`}
              onClick={() => {
                hapticSelection();
                setLayer('lights');
              }}
            >
              {d.layerLights}
            </button>
            <button
              type="button"
              className={`chip${layer === 'queues' ? ' active' : ''}`}
              onClick={() => {
                hapticSelection();
                setLayer('queues');
              }}
            >
              {d.layerQueues}
            </button>
          </div>

          <div className="map-geo-note">{d.mapGeocoded(data.geocoded, data.housesTotal)}</div>
          <p className="map-footer-note">{d.mapFooter}</p>
        </div>
      </div>
    </div>
  );
}