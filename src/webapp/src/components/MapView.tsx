// Екран «Карта» — київська інтерактивна мапа (Leaflet + OpenFreeMap):
// офлайн-снімок адрес (тайли ~0.05°), що роздаються статичними компактними
// файлами з довгим кешем. Жодних звернень до ДТЕК/Nominatim при перегляді:
// клієнт бере лише /api/map/meta, /api/map/schedule (60 груп) і тайли
// видимої області. Статус 🔴/🟢 рахується локально з графіка груп, тож
// «▶ Програти день» взагалі не робить запитів.
// Лениво завантажується окремим чанком.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import maplibreGL from '@maplibre/maplibre-gl-leaflet';
import {
  api,
  BOT_USERNAME_FALLBACK,
  type TimeRange,
} from '../api';
import { getDict, type Lang } from '../i18n';
import { hapticSelection, hapticNotify, webApp } from '../tg';
import { hhmmToMin, minToHhmm, kyivMinuteOfDay } from '../time';
import { visibleMapPoints } from './visible-map-points';
import { clusterMapPoints, groupStatus, type PowerStatus } from './map-clusters';

/** Швидкість програвання: крок 5 хв кожні 150 мс. */
const PLAY_TICK_MS = 150;
const PLAY_STEP = 5;
/** Debounce пошуку, мс. */
const SEARCH_DEBOUNCE_MS = 250;
/** Центр Києва за замовчуванням (Хрещатик). */
const KYIV_CENTER: [number, number] = [50.4501, 30.5234];
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
/** Максимум маркерів на полотні (решта відсікається, щоб не гальмував WebView). */
const MAX_MARKERS = 12000;
const CLUSTER_MAX_ZOOM = 13;
const CLUSTER_CELL_SIZE = 48;
const CLUSTER_ICON_SIZE = 36;

type Meta = {
  version: string;
  total: number;
  resolved: number;
  grid: { cellLat: number; cellLng: number; minTx: number; maxTx: number; minTy: number; maxTy: number };
  groups: string[];
};

type TilePayload = {
  tx: number;
  ty: number;
  streets: string[];
  groups: string[];
  houses: [number, string, number, number, number][];
};

type MapPoint = {
  id: string;
  street: string;
  house: string;
  lat: number;
  lng: number;
  group: string; // '' — група невідома
};

type ScheduleData = {
  date: string | null;
  updatedAt: string | null;
  minute: number;
  ranges: Partial<Record<string, TimeRange[]>>;
};

type SearchItem = {
  street: string;
  house: string;
  lat: number;
  lng: number;
  groupKey: string;
};

/** Leaflet не повинен отримувати NaN, Infinity або координати поза допустимим діапазоном. */
function hasValidCoordinates(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function currentOutageEnd(ranges: TimeRange[], minute: number): string | null {
  for (const r of ranges) {
    if (minute >= hhmmToMin(r.start) && minute < hhmmToMin(r.end)) return r.end;
  }
  return null;
}

function nextOutage(ranges: TimeRange[], minute: number): TimeRange | null {
  for (const r of ranges) {
    if (hhmmToMin(r.start) > minute) return r;
  }
  return null;
}

type Props = { lang: Lang; botUsername: string | null };

export default function MapView({ lang, botUsername }: Props) {
  const d = useMemo(() => getDict(lang), [lang]);

  const [meta, setMeta] = useState<Meta | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [points, setPoints] = useState<Map<string, MapPoint>>(() => new Map());
  const [pointsVersion, setPointsVersion] = useState(0);
  const [viewportVersion, setViewportVersion] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [loadingTiles, setLoadingTiles] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [selected, setSelected] = useState<MapPoint | null>(null);
  const [viewMin, setViewMin] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [nowMin, setNowMin] = useState(() => kyivMinuteOfDay());

  const seqRef = useRef(0);
  const metaRef = useRef<Meta | null>(null);
  const pointsRef = useRef<Map<string, MapPoint>>(new Map());
  const tilesLoadedRef = useRef<Set<string>>(new Set());
  const tilesInFlightRef = useRef<Set<string>>(new Set());

  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const rendererRef = useRef<L.Canvas | null>(null);
  const renderedRef = useRef<Array<
    | { kind: 'point'; marker: L.CircleMarker; point: MapPoint; selected: boolean; color: string }
    | { kind: 'cluster'; marker: L.Marker; points: MapPoint[]; styleKey: string }
  >>([]);

  // --- Leaflet: ініціалізація один раз ----------------------------------------
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    maplibregl.setWorkerUrl(workerUrl);
    const map = L.map(mapEl.current, {
      center: KYIV_CENTER,
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });
    const ml = maplibreGL({ style: STYLE_URL, interactive: false });
    ml.addTo(map);
    L.control.zoom({ position: 'topright' }).addTo(map);
    const renderer = L.canvas({ padding: 0.5 });
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;
    rendererRef.current = renderer;

    const invalidate = () => map.invalidateSize({ animate: false });
    const t = window.setTimeout(invalidate, 150);
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => invalidate()) : null;
    ro?.observe(mapEl.current);
    window.addEventListener('resize', invalidate);
    window.addEventListener('orientationchange', invalidate);
    window.visualViewport?.addEventListener('resize', invalidate);
    window.visualViewport?.addEventListener('scroll', invalidate);
    return () => {
      window.clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('orientationchange', invalidate);
      window.visualViewport?.removeEventListener('resize', invalidate);
      window.visualViewport?.removeEventListener('scroll', invalidate);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  // Щохвилини оновлюємо «зараз», якщо не програємо день вручну.
  useEffect(() => {
    if (viewMin !== null) return;
    const id = window.setInterval(() => setNowMin(kyivMinuteOfDay()), 30_000);
    return () => window.clearInterval(id);
  }, [viewMin]);

  // --- мета + графік ----------------------------------------------------------
  const loadSchedule = useCallback(async (): Promise<void> => {
    try {
      const r = await fetch('/api/map/schedule', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setSchedule((await r.json()) as ScheduleData);
    } catch {
      setSchedule(null);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch('/api/map/meta');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const m = (await r.json()) as Meta;
        if (!alive) return;
        metaRef.current = m;
        setMeta(m);
        await loadSchedule();
      } catch {
        if (alive) setLoadError(true);
      }
    })();
    const schedId = window.setInterval(() => void loadSchedule(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(schedId);
    };
  }, [loadSchedule]);

  // --- завантаження тайлів під поточний вид -----------------------------------
  const loadVisibleTiles = useCallback(async (): Promise<void> => {
    const map = mapRef.current;
    const m = metaRef.current;
    if (!map || !m) return;
    const b = map.getBounds();
    const g = m.grid;
    const txMin = Math.max(g.minTx, Math.floor((b.getWest() - 30.0) / g.cellLng));
    const txMax = Math.min(g.maxTx, Math.floor((b.getEast() - 30.0) / g.cellLng));
    const tyMin = Math.max(g.minTy, Math.floor((b.getSouth() - 50.0) / g.cellLat));
    const tyMax = Math.min(g.maxTy, Math.floor((b.getNorth() - 50.0) / g.cellLat));
    const center = map.getCenter();
    const cTx = Math.floor((center.lng - 30.0) / g.cellLng);
    const cTy = Math.floor((center.lat - 50.0) / g.cellLat);
    const wanted: { tx: number; ty: number; dist: number }[] = [];
    for (let ty = tyMin; ty <= tyMax; ty++) {
      for (let tx = txMin; tx <= txMax; tx++) {
        wanted.push({ tx, ty, dist: Math.abs(tx - cTx) + Math.abs(ty - cTy) });
      }
    }
    wanted.sort((a, b2) => a.dist - b2.dist);
    const lack = wanted.filter(({ tx, ty }) => !tilesLoadedRef.current.has(`${tx}:${ty}`));
    if (lack.length === 0) return;

    setLoadingTiles(true);
    const metaVersion = m.version;
    const CONC = 6;
    let idx = 0;
    let pendingPoints = false;
    let lastUpdate = Date.now();
    async function worker(): Promise<void> {
      for (;;) {
        const i = idx++;
        if (i >= lack.length) return;
        const { tx, ty } = lack[i]!;
        const key = `${tx}:${ty}`;
        if (tilesInFlightRef.current.has(key)) continue;
        tilesInFlightRef.current.add(key);
        try {
          const r = await fetch(`/api/map/tile/${tx}/${ty}?v=${encodeURIComponent(metaVersion)}`);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const tile = (await r.json()) as TilePayload;
          for (const h of tile.houses) {
            const street = tile.streets[h[0]] ?? '';
            const group = h[4] >= 0 ? (tile.groups[h[4]] ?? '') : '';
            const id = `${street}|${h[1]}|${h[2]}|${h[3]}`;
            if (pointsRef.current.has(id)) continue;
            const p: MapPoint = {
              id,
              street,
              house: h[1],
              lat: h[2],
              lng: h[3],
              group,
            };
            pointsRef.current.set(id, p);
            pendingPoints = true;
          }
          tilesLoadedRef.current.add(key);
          if (pendingPoints && Date.now() - lastUpdate >= 500) {
            pendingPoints = false;
            lastUpdate = Date.now();
            setPointsVersion((v) => v + 1);
          }
        } catch {
          /* тайл спробуємо ще раз при наступному русі карти */
        } finally {
          tilesInFlightRef.current.delete(key);
        }
      }
    }
    await Promise.all(Array.from({ length: CONC }, () => worker()));
    if (pendingPoints) setPointsVersion((v) => v + 1);
    setLoadingTiles(false);
  }, []);

  useEffect(() => {
    if (!meta || !mapRef.current) return;
    const map = mapRef.current;
    const onMove = () => {
      setViewportVersion((v) => v + 1);
      void loadVisibleTiles();
    };
    map.on('moveend', onMove);
    map.on('zoomend', onMove);
    void loadVisibleTiles();
    return () => {
      map.off('moveend', onMove);
      map.off('zoomend', onMove);
    };
  }, [meta, loadVisibleTiles]);

  // pointsVersion → оновлюємо React-стан points (для рендера маркерів і лічильників)
  useEffect(() => {
    if (pointsVersion === 0) return;
    setPoints(new Map(pointsRef.current));
  }, [pointsVersion]);

  // --- програвання дня --------------------------------------------------------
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

  const minute = viewMin ?? nowMin;
  const mapMinute = minute;

  // --- пошук (локальний снімок, без ДТЕК) -------------------------------------
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      const seq = ++seqRef.current;
      fetch(`/api/map/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('search'))))
        .then((j: { items?: SearchItem[] }) => {
          if (seq !== seqRef.current) return;
          // Показуємо й адреси без відомої групи (людина шукає свій будинок);
          // відсікаємо лише биті координати.
          setResults((j.items ?? []).filter((it) => hasValidCoordinates(it.lat, it.lng)));
        })
        .catch(() => {
          if (seq === seqRef.current) setResults([]);
        })
        .finally(() => {
          if (seq === seqRef.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [query]);

  const pickResult = useCallback((it: SearchItem) => {
    if (!hasValidCoordinates(it.lat, it.lng)) return;
    hapticSelection();
    const p: MapPoint = {
      id: `${it.street}|${it.house}|${it.lat}|${it.lng}`,
      street: it.street,
      house: it.house,
      lat: it.lat,
      lng: it.lng,
      group: it.groupKey,
    };
    pointsRef.current.set(p.id, p);
    setPoints(new Map(pointsRef.current));
    setSelected(p);
    setViewMin(null);
    setPlaying(false);
    setQuery('');
    setResults([]);
    const map = mapRef.current;
    if (map) {
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16), { animate: false });
    }
  }, []);

  // --- статус будинку ----------------------------------------------------------
  const rangesOf = useCallback(
    (group: string): TimeRange[] => {
      if (!group) return [];
      return schedule?.ranges[group] ?? [];
    },
    [schedule],
  );

  const statusOf = useCallback(
    (group: string, min: number): { cls: 'out' | 'power' | 'unknown'; text: string; hint: string } => {
      if (groupStatus(group, schedule?.date ? schedule.ranges : null, min) === 'unknown') {
        return { cls: 'unknown', text: `⚪ ${d.mapStatusUnknown}`, hint: '' };
      }
      const ranges = rangesOf(group);
      const end = currentOutageEnd(ranges, min);
      if (end !== null) {
        return { cls: 'out', text: `🔴 ${d.mapOutUntil(end)}`, hint: '' };
      }
      if (ranges.length > 0) {
        const next = nextOutage(ranges, min);
        return {
          cls: 'power',
          text: `🟢 ${d.lightIs}`,
          hint: next ? d.mapNextOutage(next.start, next.end) : d.mapIntervals,
        };
      }
      return { cls: 'power', text: `🟢 ${d.lightIs}`, hint: d.lightAllDay };
    },
    [d, rangesOf, schedule],
  );

  const openWhy = useCallback((): void => {
    const user = botUsername ?? BOT_USERNAME_FALLBACK;
    const url = `https://t.me/${user}?start=why`;
    const tg = webApp();
    const openLink = (tg as { openTelegramLink?: (u: string) => void } | null)?.openTelegramLink;
    if (tg && openLink) openLink.call(tg, url);
    else window.open(url, '_blank', 'noopener');
  }, [botUsername]);

  useEffect(() => {
    setSaveState('idle');
  }, [selected?.id]);

  const saveSelected = useCallback(async (): Promise<void> => {
    if (!selected || saveState === 'busy') return;
    setSaveState('busy');
    try {
      await api.saveAddress({
        street: selected.street,
        house: selected.house,
        queue: selected.group || undefined,
      });
      setSaveState('done');
      hapticNotify('success');
    } catch {
      setSaveState('error');
      hapticNotify('error');
    }
  }, [selected, saveState]);

  const back = useCallback((): void => {
    const url = new URL(window.location.href);
    url.searchParams.delete('screen');
    window.location.href = url.toString();
  }, []);

  // Групи перебудовуються при русі карти, кольори оновлюються окремо.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    const renderer = rendererRef.current;
    if (!map || !layer || !renderer) return;
    layer.clearLayers();
    renderedRef.current = [];
    if (points.size === 0) return;
    const zoom = map.getZoom();
    const radius = zoom >= 16 ? 7 : zoom >= 14 ? 5.5 : zoom >= 12 ? 4 : 3;
    const bounds = map.getBounds().pad(0.1);
    const addPoint = (p: MapPoint) => {
      const isSel = selected?.id === p.id;
      const marker = L.circleMarker([p.lat, p.lng], {
        renderer,
        radius: isSel ? radius + 4 : radius,
        color: isSel ? '#ffd166' : '#94a3b8',
        weight: isSel ? 3 : 1,
        fillColor: '#94a3b8',
        fillOpacity: 0.9,
      });
      marker.on('click', () => {
        hapticSelection();
        setSelected(p);
        setViewMin(null);
        setPlaying(false);
      });
      marker.addTo(layer);
      renderedRef.current.push({ kind: 'point', marker, point: p, selected: isSel, color: '' });
    };
    if (zoom <= CLUSTER_MAX_ZOOM) {
      const clusters = clusterMapPoints(
        points.values(),
        (lat, lng) => bounds.contains([lat, lng]),
        (lat, lng) => map.project([lat, lng], zoom),
        CLUSTER_CELL_SIZE,
      );
      for (const cluster of clusters) {
        if (cluster.points.length === 1) {
          addPoint(cluster.points[0]!);
          continue;
        }
        const marker = L.marker([cluster.lat, cluster.lng], {
          icon: L.divIcon({ className: 'map-cluster-icon', html: '', iconSize: [CLUSTER_ICON_SIZE, CLUSTER_ICON_SIZE] }),
        });
        marker.on('click', () => {
          hapticSelection();
          map.setView([cluster.lat, cluster.lng], Math.min(map.getMaxZoom(), zoom + 2));
        });
        marker.addTo(layer);
        renderedRef.current.push({ kind: 'cluster', marker, points: cluster.points, styleKey: '' });
      }
    } else {
      const visible = visibleMapPoints(points.values(), (lat, lng) => bounds.contains([lat, lng]), selected?.id, MAX_MARKERS);
      for (const p of visible) addPoint(p);
    }
  }, [points, selected, viewportVersion]);

  useEffect(() => {
    const ranges = schedule?.date ? schedule.ranges : null;
    const colors = { power: '#22c55e', out: '#ef4444', unknown: '#94a3b8' };
    const statuses = new Map<string, PowerStatus>();
    const statusFor = (group: string): PowerStatus => {
      let status = statuses.get(group);
      if (!status) {
        status = groupStatus(group, ranges, mapMinute);
        statuses.set(group, status);
      }
      return status;
    };
    for (const item of renderedRef.current) {
      if (item.kind === 'point') {
        const color = colors[statusFor(item.point.group)];
        if (color !== item.color) {
          item.marker.setStyle({ color: item.selected ? '#ffd166' : color, fillColor: color });
          item.color = color;
        }
      } else {
        const counts = { power: 0, out: 0, unknown: 0 };
        for (const point of item.points) counts[statusFor(point.group)]++;
        const styleKey = `${counts.power}:${counts.out}:${counts.unknown}`;
        if (styleKey === item.styleKey) continue;
        const total = item.points.length;
        const green = counts.power / total * 100;
        const red = (counts.power + counts.out) / total * 100;
        const label = total < 1000 ? String(total) : `${(total / 1000).toFixed(1).replace(/\.0$/, '')}k`;
        const html = `<span class="map-cluster" style="background:conic-gradient(#52c78a 0 ${green}%,#f17478 ${green}% ${red}%,#84909d ${red}% 100%)"><b>${label}</b></span>`;
        item.marker.setIcon(L.divIcon({ className: 'map-cluster-icon', html, iconSize: [CLUSTER_ICON_SIZE, CLUSTER_ICON_SIZE], iconAnchor: [CLUSTER_ICON_SIZE / 2, CLUSTER_ICON_SIZE / 2] }));
        item.marker.bindTooltip(`${d.mapLegendOn}: ${counts.power} · ${d.mapLegendOff}: ${counts.out} · ${d.mapLegendUnknown}: ${counts.unknown}`);
        item.styleKey = styleKey;
      }
    }
  }, [points, selected, viewportVersion, schedule, mapMinute, d]);

  const selectedStatus = selected ? statusOf(selected.group, minute) : null;
  const selectedRanges = selected?.group ? rangesOf(selected.group) : [];

  return (
    <div className="map-screen map-kyiv map-live">
      <div ref={mapEl} className="map-canvas" aria-label="Карта Києва" />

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
          {results.length > 0 && (
            <ul className="map-suggest">
              {results.map((it, i) => (
                <li key={`${it.street}|${it.house}|${i}`}>
                  <button type="button" onClick={() => pickResult(it)}>
                    {it.street}, {it.house}
                    {it.groupKey ? ` · ${d.mapGroup(it.groupKey)}` : ` · ${d.mapQueueUnknown}`}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length >= 2 && !searching && results.length === 0 && (
            <div className="map-suggest empty">{d.mapNoStreets}</div>
          )}
        </div>
      </div>

      <div className="map-legend" aria-hidden="true">
        <span className="legend-on">{d.mapLegendOn}</span>
        <span className="legend-off">{d.mapLegendOff}</span>
        <span className="legend-unknown">{d.mapLegendUnknown}</span>
      </div>

      <div className="kyiv-body kyiv-sheet">
        {loadError && (
          <div className="error-banner" role="alert">
            <span>{d.mapLoadError}</span>
            <button type="button" className="btn small" onClick={() => window.location.reload()}>
              {d.retry}
            </button>
          </div>
        )}
        {query.trim().length < 2 && !selected && (
          <div className="chips-hint">
            {loadingTiles ? d.loading : `${d.mapAddrHint} · ${d.mapHousesCount(String(points.size))}`}
          </div>
        )}

        {selected && selectedStatus && (
          <div className="map-house-card" role="dialog" aria-label={selected.house}>
            <div className="map-house-head">
              <strong>
                {selected.street}, {selected.house}
              </strong>
              <button
                type="button"
                className="btn small"
                onClick={() => setSelected(null)}
                aria-label="✕"
              >
                ✕
              </button>
            </div>
            <div className="map-house-row">
              <span>{selected.group ? d.mapGroup(selected.group) : d.mapQueueUnknown}</span>
              <span className={`map-status ${selectedStatus.cls}`}>{selectedStatus.text}</span>
            </div>
            {selectedStatus.hint && <div className="kyiv-house-hint">{selectedStatus.hint}</div>}

            {selected.group && selectedStatus.cls !== 'unknown' && (
              <>
                <div className="kyiv-timeline-wrap">
                  <div className="kyiv-timeline-title">{d.mapTimeline}</div>
                  <div className="kyiv-timeline" aria-label={d.mapTimeline}>
                    {selectedRanges.map((r, i) => {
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
                  {selectedRanges.length === 0 ? (
                    <span>{d.lightAllDay}</span>
                  ) : (
                    selectedRanges.map((r, i) => (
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
              </>
            )}
            <div className="map-house-btns">
              <button
                type="button"
                className="btn small"
                disabled={saveState === 'busy'}
                onClick={() => void saveSelected()}
              >
                {saveState === 'done'
                  ? d.mapSaved
                  : saveState === 'error'
                    ? d.saveError
                    : d.mapSaveAddr}
              </button>
              <button type="button" className="btn small" onClick={openWhy}>
                {d.whyNoLight}
              </button>
            </div>
          </div>
        )}

        <p className="map-footer-note">{d.dataSource}</p>
        <p className="map-footer-note">{d.disclaimer}</p>
      </div>
    </div>
  );
}
