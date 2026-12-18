// Циферблат доби (ТЗ §11.1): коло 24 год; жовті дуги — є світло (#F6C945),
// темні — відключення (#1F1F1F темна / #FFFFFF світла тема, §11.4);
// позначки 00/06/12/18/24; біла точка поточного часу; плавне обертання
// 300 мс при відкритті. Центр: статус + проміжок + зворотний відлік.

import { useEffect, useMemo, useState } from 'react';
import type { TimeRange } from '../api';
import type { Dict } from '../i18n';
import { hhmmToMin, minToHhmm, fmtDuration } from '../time';

const R = 100; // радіус дуг (у одиницях viewBox)
const STROKE = 16; // товщина кільця
const SIZE = 260; // viewBox SIZE×SIZE, центр у (0,0)

/** Кут (град) для хвилин доби; 0° = верх (00:00), за годинниковою. */
function degOf(min: number): number {
  return (min / 1440) * 360;
}

/** Дуга кільця від a0 до a1 (град) як SVG path; sweep=1 (за годинниковою). */
function arcPath(r: number, a0: number, a1: number): string {
  const span = a1 - a0;
  if (span >= 359.999) {
    // Повне коло — path дугою не малюється, повертаємо два півкола.
    const top = `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r}`;
    const bottom = `A ${r} ${r} 0 1 1 0 ${-r}`;
    return `${top} ${bottom}`;
  }
  const rad = (a: number): [number, number] => {
    const t = ((a - 90) * Math.PI) / 180;
    return [r * Math.cos(t), r * Math.sin(t)];
  };
  const [x0, y0] = rad(a0);
  const [x1, y1] = rad(a1);
  const large = span > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export type DialState = {
  /** Чи є світло зараз. */
  hasPower: boolean;
  /** Поточний інтервал відключення (якщо зараз без світла). */
  current: TimeRange | null;
  /** Наступне відключення після зараз (хв), null — до кінця доби відключень немає. */
  nextOutageMin: number | null;
};

/** Стан циферблата для моменту `nowMin` за переліком відключень. */
export function dialState(ranges: TimeRange[], nowMin: number): DialState {
  let current: TimeRange | null = null;
  let nextOutageMin: number | null = null;
  for (const r of ranges) {
    const s = hhmmToMin(r.start);
    const e = hhmmToMin(r.end);
    if (s <= nowMin && nowMin < e) current = r;
    else if (s > nowMin && (nextOutageMin === null || s < nextOutageMin)) nextOutageMin = s;
  }
  return { hasPower: current === null, current, nextOutageMin };
}

type Props = {
  ranges: TimeRange[];
  nowMin: number;
  d: Dict;
  /** Анімація обертання стрілки при відкритті/зміні вкладки (300 мс). */
  animateKey?: string;
};

export default function Dial({ ranges, nowMin, d, animateKey }: Props) {
  const st = useMemo(() => dialState(ranges, nowMin), [ranges, nowMin]);

  // Плавне обертання до поточного часу при відкритті (300 мс, ТЗ §11.1):
  // спочатку 0°, потім цільовий кут — CSS-transition на <g>.
  const [angle, setAngle] = useState(0);
  useEffect(() => {
    setAngle(0);
    const id = requestAnimationFrame(() => setAngle(degOf(nowMin)));
    return () => cancelAnimationFrame(id);
  }, [nowMin, animateKey]);

  const target = degOf(nowMin);
  const outageArcs = useMemo(
    () =>
      ranges.map((r, i) => ({
        key: i,
        path: arcPath(R, degOf(hhmmToMin(r.start)), degOf(hhmmToMin(r.end))),
      })),
    [ranges],
  );

  // Центр: три рядки тексту.
  let line2 = '';
  let line3 = '';
  if (st.hasPower) {
    if (st.nextOutageMin !== null) {
      line2 = d.until(minToHhmm(st.nextOutageMin));
      line3 = d.outageIn(fmtDuration(st.nextOutageMin - nowMin, d));
    } else {
      line2 = d.lightAllDay;
      line3 = '';
    }
  } else if (st.current) {
    line2 = d.fromTo(st.current.start, st.current.end);
    line3 = d.lightIn(fmtDuration(hhmmToMin(st.current.end) - nowMin, d));
  }

  const marks = [
    { min: 0, label: '00' },
    { min: 360, label: '06' },
    { min: 720, label: '12' },
    { min: 1080, label: '18' },
    { min: 1440, label: '24' },
  ];

  return (
    <div className="dial-wrap">
      <svg
        viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
        className="dial"
        role="img"
        aria-label={st.hasPower ? d.lightIs : d.noLight}
      >
        {/* Жовта база — «світло» (фіксована палітра §11.4) */}
        <circle r={R} fill="none" stroke="var(--light-arc)" strokeWidth={STROKE} />
        {/* Дуги відключень — темні (§11.4: #1F1F1F / #FFFFFF) */}
        {outageArcs.map((a) => (
          <path key={a.key} d={a.path} fill="none" stroke="var(--outage)" strokeWidth={STROKE} />
        ))}
        {/* Тонка обводка, щоб білі дуги у світлій темі були видимі */}
        <circle r={R + STROKE / 2} fill="none" stroke="var(--sep)" strokeWidth={1} />
        <circle r={R - STROKE / 2} fill="none" stroke="var(--sep)" strokeWidth={1} />
        {/* Позначки 00/06/12/18/24 */}
        {marks.map((m) => {
          const a = ((degOf(m.min) - 90) * Math.PI) / 180;
          const rr = R + STROKE / 2 + 12;
          return (
            <text
              key={m.label}
              x={rr * Math.cos(a)}
              y={rr * Math.sin(a)}
              textAnchor="middle"
              dominantBaseline="central"
              className="dial-mark"
            >
              {m.label}
            </text>
          );
        })}
        {/* Поточний час: біла точка + хвіст; обертання 300 мс */}
        <g
          style={{
            transform: `rotate(${angle}deg)`,
            transition: 'transform 300ms ease-out',
          }}
        >
          <line x1={0} y1={-(R - STROKE / 2 - 2)} x2={0} y2={-(R + STROKE / 2 - 4)} stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={0} cy={-R} r={5} fill="#ffffff" stroke="rgba(0,0,0,0.35)" strokeWidth={1} />
        </g>
      </svg>
      <div className="dial-center">
        <div className={`dial-status ${st.hasPower ? 'ok' : 'off'}`}>
          {st.hasPower ? d.lightIs : d.noLight}
        </div>
        {line2 && <div className="dial-line2">{line2}</div>}
        {line3 && <div className="dial-line3">{line3}</div>}
      </div>
    </div>
  );
}
